---
title: 算子开发与优化
description: "以 GEMM、卷积、归约、Softmax、LayerNorm 和 Attention 为主线，掌握 roofline、tiling、融合、数值稳定性与算子验证方法。"
type: knowledge
stage: 3
level: 3
tags: [算子, GEMM, 卷积, Softmax, Attention, Triton, CUDA]
platform: NVIDIA GPU / CUDA 与 Triton
software: CUDA 12.x、PyTorch 2.x、Triton、Nsight Compute
refs: CUDA Best Practices、CUTLASS、Triton 文档、FlashAttention 论文与 PyTorch 文档
verified: 2026-12
status: 理论说明
limits: 性能数字与架构强相关；示例以原理说明为主，未在当前 GPU 环境逐一实测
---
# 算子开发与优化

## 要解决的问题

模型由大量张量算子组成：元素级运算、矩阵乘、卷积、归约、归一化、注意力。算子优化的目标不是“把代码写得更像 C”，而是让硬件在**计算、访存、同步和并行度**之间达到更好的平衡。

一个算子快不快，先要看它属于哪一类：

| 类型 | 典型算子 | 主要矛盾 | 优化方向 |
| --- | --- | --- | --- |
| 逐元素 | Add、Mul、GELU、Cast | 全局内存带宽 | 向量化、融合、减少读写次数 |
| 归约 | Sum、Max、Softmax、LayerNorm | 跨线程归约与同步 | warp shuffle、分块、单次或在线算法 |
| 矩阵乘 | GEMM、Linear | 计算与数据复用 | tiling、shared memory、Tensor Core |
| 卷积 | Conv2D、Depthwise Conv | 数据重排与复用 | NHWC、implicit GEMM、Winograd |
| 注意力 | Scaled Dot-Product Attention | 大矩阵与中间显存 | tiling、online softmax、融合 |
| 量化 | FP16/BF16/INT8/FP8 | 数值精度与吞吐 | 校准、scale、packing、反量化融合 |

## 分析工具：先算再改

### 算术强度与 roofline

算术强度定义为浮点运算量除以访问字节数：

```text
算术强度 = FLOPs / Bytes
理论最短时间 = max(FLOPs / 峰值算力, Bytes / 峰值带宽)
```

如果一个算子每读 4 字节只做 1 次加法，它几乎一定受显存带宽限制；矩阵乘通过数据复用把算术强度抬高，才可能进入计算受限区。优化前先估算算术强度和理论下限，能避免把时间浪费在不可能带来收益的方向上。

### 三种计时

1. **框架层时间**：`torch.profiler` 看算子调用、CPU 与 GPU 时间线。
2. **kernel 时间**：Nsight Systems 看 kernel 持续时间与拷贝/同步。
3. **kernel 指标**：Nsight Compute 看 SM 吞吐、显存吞吐、occupancy、warp stall。

```bash
nsys profile -o op_trace --force-overwrite true python bench.py
nsys stats op_trace.nsys-rep

ncu --set full --kernel-name regex:gemm -o gemm_report \
  --force-overwrite true python bench.py
ncu -i gemm_report.ncu-rep --page details
```

## GEMM：几乎所有算子的起点

矩阵乘 `C = A × B` 的核心是数据复用。朴素实现每个线程直接读全局内存，重复访问多；分块后把 A、B 的 tile 放进 shared memory，多个线程复用同一块数据。

```cpp
// 简化示意：一个 block 负责一个 32x32 的 C tile
__global__ void gemm_tile(const float* A, const float* B, float* C,
                          int M, int N, int K)
{
    __shared__ float tileA[32][32];
    __shared__ float tileB[32][32];

    int row = blockIdx.y * 32 + threadIdx.y;
    int col = blockIdx.x * 32 + threadIdx.x;
    float acc = 0.0f;

    for (int k0 = 0; k0 < K; k0 += 32) {
        tileA[threadIdx.y][threadIdx.x] =
            (row < M && k0 + threadIdx.x < K) ? A[row * K + k0 + threadIdx.x] : 0.0f;
        tileB[threadIdx.y][threadIdx.x] =
            (k0 + threadIdx.y < K && col < N) ? B[(k0 + threadIdx.y) * N + col] : 0.0f;
        __syncthreads();

        for (int k = 0; k < 32; ++k) {
            acc += tileA[threadIdx.y][k] * tileB[k][threadIdx.x];
        }
        __syncthreads();
    }

    if (row < M && col < N) C[row * N + col] = acc;
}
```

这段代码只用于解释 tiling，不是高性能实现：没有寄存器分块、向量化、边界优化和 Tensor Core 调度。真实项目中优先使用 cuBLAS、CUTLASS 或框架算子库，再在确有必要时手写特化 kernel。

## 卷积：先理解数据布局

卷积优化的第一件事往往不是算法，而是布局。`NCHW` 与 `NHWC` 在内存连续性、通道并行和硬件单元适配上差异很大；移动端和 GPU 推理常采用 `NHWC`。

三种常见实现思路：

- **直接卷积**：按输出元素计算感受野，适合小卷积核或特殊结构。
- **im2col + GEMM**：把输入展开成矩阵再乘，复用矩阵乘优化，但会放大中间显存。
- **implicit GEMM**：在读取时隐式完成展开，避免显式物化 im2col。
- **Winograd / FFT**：减少乘法的算法，适合特定卷积核和精度要求。

优化顺序通常是：确认布局和边界 → 合并通道访问 → 使用库或 implicit GEMM → 再看融合（如 Conv + Bias + ReLU）。

## 归约与归一化

### Warp 归约

一个 block 内先做 warp 级归约，再通过 shared memory 汇总各 warp 的结果，可以减少全局同步和读写：

```cpp
__device__ float warp_reduce_sum(float value)
{
    for (int offset = 16; offset > 0; offset >>= 1) {
        value += __shfl_down_sync(0xffffffff, value, offset);
    }
    return value;
}
```

### Softmax 与 LayerNorm

Softmax 需要先求最大值再求指数和，直接写 `exp(x) / sum(exp(x))` 很容易溢出。稳定实现：

```text
m = max(x)
s = sum(exp(x - m))
y = exp(x - m) / s
```

LayerNorm 则要对每个样本的最后一维或指定维度求均值和方差，再做归一化与缩放平移。核心优化点：

- 尽可能一次遍历完成统计量，减少对全局内存的读写。
- 对大规模张量按行分块，每行一个 block 或一个 warp 组处理。
- 用 `rsqrt`、合并访存和向量化提高吞吐。
- 与前后算子融合，避免把中间张量写回显存。

## Attention 与融合

标准注意力计算：

```text
S = Q × K^T
P = softmax(S / sqrt(d))
O = P × V
```

朴素实现会显式保存 `S` 和 `P`，序列长度增大时显存和读写急剧上升。FlashAttention 类方法通过分块和 online softmax，把 `Q、K、V` 的 tile 留在片上，在不完整写出注意力矩阵的情况下累积结果。理解它的关键不是背论文公式，而是三个问题：

1. 为什么需要 online softmax 的缩放因子？
2. 哪些中间量必须落显存，哪些可以留在 shared memory/寄存器？
3. 分块后多了多少重复计算，换来了多少显存访问下降？

FlashAttention 在真实项目中通常直接使用成熟库，自己实现时要重点验证数值误差和 mask 边界。

## Triton：更快的算子实验

Triton 用 Python 描述 block 级并行，适合做算子原型和自定义融合。下面是一个逐元素加法示意：

```python
import triton
import triton.language as tl

@triton.jit
def add_kernel(x_ptr, y_ptr, out_ptr, n_elements, BLOCK_SIZE: tl.constexpr):
    pid = tl.program_id(0)
    offsets = pid * BLOCK_SIZE + tl.arange(0, BLOCK_SIZE)
    mask = offsets < n_elements
    x = tl.load(x_ptr + offsets, mask=mask)
    y = tl.load(y_ptr + offsets, mask=mask)
    tl.store(out_ptr + offsets, x + y, mask=mask)
```

记得根据 `n_elements` 计算 grid，并处理非整 block 的尾部 mask。Triton 能减少样板代码，但 shared memory、线程映射和寄存器压力仍会影响性能，最终仍要通过 Nsight Compute 和实际数据验证。

## 算子验证流程

### 1. 正确性

同时比较三类情况：随机值、边界值（0、极大值、极小值、NaN/Inf 策略）和特殊 shape（非对齐、小尺寸、大尺寸、空张量）。浮点比较不要要求完全相等，使用合理的绝对误差和相对误差：

```python
torch.testing.assert_close(out, ref, rtol=1e-3, atol=1e-4)
```

### 2. 数值稳定性

Softmax、LayerNorm、归约和 Attention 必须用大幅值输入测试溢出；INT8/FP16 还要看饱和与舍入。先在 CPU 或高精度参考实现上确定容差，再比较 GPU 结果。

### 3. 性能与可复现

使用固定输入、预热和重复次数，记录 GPU 型号、驱动、CUDA 版本、输入 shape、dtype、layout 和 batch size。至少报告平均延迟与 P95，而不是只报一次最快结果。

### 4. 性能指标

```bash
# 框架层算子耗时
python -c "import torch; print(torch.cuda.get_device_name(0))"

# kernel 级指标
ncu --set full --kernel-name regex:softmax -o softmax_report python bench.py
ncu -i softmax_report.ncu-rep --page details

# 越界与竞态
compute-sanitizer --tool memcheck python bench.py
compute-sanitizer --tool racecheck python bench.py
```

## 常见坑

| 现象 | 根因 | 处理 |
| --- | --- | --- |
| 结果与 PyTorch 差一点 | 浮点累积顺序不同 | 设合理容差，改用高精度或稳定算法 |
| 大数输入输出 NaN | Softmax 溢出 | 先减最大值再取指数 |
| 小 shape 很慢 | kernel 启动与同步开销占比高 | 对小 shape 使用特化或融合 |
| 大矩阵变慢 | 寄存器溢出或 occupancy 下降 | 调 tile、block、寄存器与库选择 |
| 同一算子时快时慢 | 频率、热节流、显存压力或后台任务 | 固定环境并重复测量 |
| 优化后精度下降 | 量化/低精度策略不合适 | 逐层校准，比较误差分布而不是只看平均值 |

## 学习资料

| 资料 | 用途 |
| --- | --- |
| [CUTLASS](https://github.com/NVIDIA/cutlass) | 高性能 GEMM 与卷积实现参考 |
| [Triton 文档](https://triton-lang.org/main/index.html) | block 级 GPU 编程与 kernel 示例 |
| [FlashAttention](https://github.com/Dao-AILab/flash-attention) | Attention 分块与融合的真实实现 |
| [CUDA C++ Best Practices Guide](https://docs.nvidia.com/cuda/cuda-c-best-practices-guide/) | 访存、同步与 occupancy 检查表 |
| [PyTorch Custom Ops](https://pytorch.org/tutorials/advanced/cpp_extension.html) | 把算子接入框架并做基准 |

## 练习与验收

1. 用 CUDA 和 Triton 各实现一个逐元素加法，比较开发成本与性能。
2. 手写一个带 shared memory tiling 的 GEMM，和 cuBLAS 比较并解释差距。
3. 实现稳定版 Softmax，用大幅值输入测试不溢出。
4. 从 PyTorch 参考实现出发，优化 LayerNorm 的访存与归约。
5. 对一个 Attention 实现做 `nsys` 时间线分析，指出最耗时的 kernel 和显存读写。

**验收标准**：每个算子都能给出参考实现、容差、边界测试、性能数据和至少一条基于 Nsight/实测的解释。

## 关联章节

- [GPU 架构与 CUDA](./gpu)：先补齐执行模型和显存层级
- [分布式训练与通信](./training)：从单卡算子走向多卡
- [推理引擎与服务](./inference)：算子优化如何变成端到端延迟
- [调试工具速查与学习资料](../roadmap/toolbox)：ncu、nsys 与 sanitizer 命令
