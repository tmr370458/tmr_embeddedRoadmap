---
title: GPU 架构与 CUDA
description: "从 SM、warp、线程块和显存层级讲起，写出可验证的 CUDA kernel，并掌握 nsys、ncu、compute-sanitizer 与 cuda-gdb 的定位方法。"
type: knowledge
stage: 3
level: 3
tags: [GPU, CUDA, 显存, Occupancy, Nsight]
platform: NVIDIA GPU（计算能力 7.0 及以上示例）
software: CUDA 12.x、nvcc、Nsight Systems、Nsight Compute、compute-sanitizer、cuda-gdb
refs: CUDA C++ Programming Guide、CUDA C++ Best Practices Guide、Nsight 文档
verified: 2026-12
status: 理论说明
limits: 没有当前环境的 GPU 实测数据；不同架构的 SM 数量、warp 调度和缓存配置需查对应架构手册
---
# GPU 架构与 CUDA

## 要解决的问题

GPU 不是“更快的 CPU”。它用大量线程和较高的显存带宽换取吞吐，但单线程延迟高、分支效率低、同步代价明显。学 GPU 的目标不是会写一个 `add` kernel，而是能回答：**这个 kernel 为什么快、为什么慢、瓶颈在哪、下一个优化是否值得做。**

## 先理解执行模型

| 概念 | 含义 | 工程上要关注什么 |
| --- | --- | --- |
| Host / Device | CPU 与 GPU 分别执行代码 | 数据拷贝、同步和异步语义 |
| Kernel | GPU 上执行的函数 | grid/block 规模、寄存器使用、启动开销 |
| Thread | 最小执行单元 | 每线程处理的数据量和索引 |
| Warp | 通常 32 个线程一组 | 分支发散、访存合并、warp 归约 |
| Block | 多个 warp 组成，在同一个 SM 上执行 | 共享内存、块内同步和资源上限 |
| Grid | 所有 block 的集合 | 总工作量、尾效应和 occupancy |
| SM | 流式多处理器 | 寄存器、共享内存、warp 槽位与调度 |

一个 block 的线程共享 `__shared__` 内存并可通过 `__syncthreads()` 同步；不同 block 之间默认不能安全地共享普通全局内存状态，不能依赖 block 的执行顺序。

```mermaid
flowchart LR
    G[Grid] --> B1[Block 0]
    G --> B2[Block 1]
    G --> B3[Block N]
    B1 --> W1[Warp 0]
    B1 --> W2[Warp 1]
    W1 --> T[Threads]
```

## 显存层级

| 内存 | 位置 | 特点 | 常见问题 |
| --- | --- | --- | --- |
| Register | 每线程私有 | 最快，数量有限 | 寄存器过多导致 occupancy 下降 |
| Shared Memory | block 内共享 | 需显式管理，可能产生 bank conflict | 尺寸超限、缺少同步 |
| Global Memory | 设备显存 | 容量大、带宽高、延迟高 | 非合并访存、重复读写 |
| Constant / Texture | 设备端只读缓存 | 适合广播与特定访问模式 | 误以为能替代所有全局读取 |
| Local Memory | 每线程栈/溢出区 | 可能落到显存 | 大数组、动态索引、寄存器溢出 |

性能分析里要同时看**有效带宽**和**有效算力**，不能只看运行时间。一个 kernel 读了 `2N` 个 float、写了 `N` 个 float，有效带宽约为 `3N × 4 / 时间`；如果远低于 GPU 理论带宽，先查访存合并和缓存复用。

## 最小 CUDA 工程

```cpp
#include <cuda_runtime.h>
#include <cstdio>

__global__ void add_kernel(const float* a, const float* b, float* c, int n)
{
    int idx = blockIdx.x * blockDim.x + threadIdx.x;
    if (idx < n) {
        c[idx] = a[idx] + b[idx];
    }
}

int main()
{
    const int n = 1 << 20;
    const size_t bytes = n * sizeof(float);
    float *h = nullptr, *d = nullptr;

    cudaMallocHost(&h, bytes);
    cudaMalloc(&d, bytes);

    for (int i = 0; i < n; ++i) h[i] = static_cast<float>(i);

    cudaMemcpy(d, h, bytes, cudaMemcpyHostToDevice);
    int block = 256;
    int grid = (n + block - 1) / block;
    add_kernel<<<grid, block>>>(d, d, d, n);

    cudaError_t err = cudaGetLastError();
    if (err != cudaSuccess) {
        std::fprintf(stderr, "kernel launch failed: %s\n", cudaGetErrorString(err));
        return 1;
    }
    err = cudaDeviceSynchronize();
    if (err != cudaSuccess) {
        std::fprintf(stderr, "kernel execution failed: %s\n", cudaGetErrorString(err));
        return 1;
    }

    cudaMemcpy(h, d, bytes, cudaMemcpyDeviceToHost);
    cudaFree(d);
    cudaFreeHost(h);
    return 0;
}
```

编译并运行：

```bash
nvcc -O2 -arch=sm_80 add.cu -o add
./add
```

注意三个容易忽略的点：

1. **kernel 启动是异步的**，`cudaGetLastError()` 只能捕获启动阶段错误，执行错误要在同步后再查。
2. 真实验中应分别使用三个设备缓冲区，示例为了缩短代码复用了 `d`，不要直接照搬为业务实现。
3. 使用 `cudaMallocHost` 的锁页内存能提高拷贝吞吐，但会占用主机内存，不能无限使用。

## 常见性能问题

### 访存合并

同一 warp 访问连续的全局内存通常会被合并成少事务；如果每个线程跨大步长访问，有效带宽会骤降。先保证相邻 `threadIdx.x` 访问相邻地址，再考虑向量化读取和缓存复用。

### 共享内存 tiling

矩阵乘中，直接读取会反复访问全局内存。把 tile 搬到 shared memory，所有线程复用同一块数据，可以显著降低全局访存。tiling 必须配合块内同步，且 tile 尺寸要同时考虑 shared memory 和寄存器上限。

### Occupancy 不是越高越好

Occupancy 衡量 SM 上活跃 warp 的比例。寄存器、shared memory 和 block 大小都会限制它。有些 kernel 用更多寄存器缓存数据反而更快；不能只看 occupancy 数字，还要看 stall 原因和实测吞吐。

### 分支发散

同一 warp 内线程走不同分支会串行执行两条路径。数据相关的 `if` 尽量改成无分支表达式、谓词计算或按数据分区处理，并用 Nsight Compute 的 branch efficiency 验证。

## 同步、流与异步

```cpp
cudaStream_t s;
cudaStreamCreate(&s);

// 异步拷贝与 kernel 必须使用同一个流，才能保证顺序
cudaMemcpyAsync(dst, src, bytes, cudaMemcpyHostToDevice, s);
kernel<<<grid, block, 0, s>>>(dst, n);
cudaStreamSynchronize(s);

cudaStreamDestroy(s);
```

多流可以让拷贝和计算重叠，但要注意：

- 默认流与显式流之间可能有隐式同步，版本行为需查 CUDA 文档。
- `cudaMemcpy` 和同步 API 会阻塞，测性能时不能把它与 kernel 时间混在一起。
- 用 Nsight Systems 看时间线，确认拷贝、kernel 和 CPU 等待是否真正重叠。

## GPU 工具常用命令

```bash
# 设备状态与持续监控
nvidia-smi
nvidia-smi dmon -s pucm
nvcc --version

# 时间线与 kernel 调度
nsys profile -o report --force-overwrite true ./add
nsys stats report.nsys-rep

# 单 kernel 详细指标
ncu --set full -o kernel_report --force-overwrite true ./add
ncu -i kernel_report.ncu-rep --page details

# 正确性检查
compute-sanitizer --tool memcheck ./add
compute-sanitizer --tool racecheck ./add
compute-sanitizer --tool initcheck ./add
compute-sanitizer --tool synccheck ./add

# GPU 调试
cuda-gdb --args ./add
```

旧工具 `nvprof` 和 `cuda-memcheck` 在较新 CUDA 中已被 Nsight 与 compute-sanitizer 取代，新项目不要以它们为起点。

## 性能定位流程

1. **正确性**：先跑 `compute-sanitizer`，再用 CPU 参考实现比对误差。
2. **总体时间线**：用 `nsys` 看 kernel 占了多少时间，是否被拷贝或同步拖住。
3. **单 kernel 指标**：用 `ncu` 看 SM 利用率、显存吞吐、occupancy、warp stall。
4. **改变一个变量**：调整 block 大小、tile、寄存器、向量化或同步，再测同一组数据。
5. **记录版本与指标**：GPU 型号、CUDA 版本、编译选项、输入规模和 P50/P95 时间一起保存。

## 最小验证与练习

1. 写向量加、矩阵乘和归约三个 kernel，与 CPU 参考实现比对。
2. 记录不同 block 大小下的时间，用 `ncu` 解释 occupancy 和吞吐变化。
3. 故意写一个越界访问，用 `compute-sanitizer` 定位到 kernel 和行号。
4. 用 `nsys` 观察一次异步拷贝与计算的重叠，说明哪些时间被隐藏。
5. 用 `cuda-gdb` 在 kernel 中断点并查看 `threadIdx`、`blockIdx`。

**验收标准**：能拿出一张包含输入规模、GPU 型号、理论带宽、实测带宽、kernel 时间和瓶颈指标的记录表。

## 常见坑

| 现象 | 常见原因 | 处理 |
| --- | --- | --- |
| 结果偶尔错 | kernel 未同步就读回 host | 在拷贝前同步或使用同一流 |
| 带宽远低于理论值 | 非合并访存、重复读取 | 按 warp 连续布局，增加 shared tiling |
| occupancy 很低 | 寄存器或 shared memory 超限 | 用 `ncu` 查资源占用，调整 block 和寄存器 |
| 修改代码后变慢 | 寄存器溢出到 local memory | 查 `ncu` 的 local memory 指标 |
| kernel 启动报错但同步无错 | 启动配置非法 | 每次 launch 都检查 `cudaGetLastError()` |
| 多流后结果不稳定 | 缺少事件/流依赖 | 用 `cudaEventRecord` 或统一流顺序 |

## 学习资料

| 资料 | 类型 | 建议读法 |
| --- | --- | --- |
| [CUDA C++ Programming Guide](https://docs.nvidia.com/cuda/cuda-programming-guide/index.html) | 官方手册 | 先读执行模型、内存、同步，再查 API |
| [CUDA C++ Best Practices Guide](https://docs.nvidia.com/cuda/cuda-c-best-practices-guide/) | 官方手册 | 每做一个优化前对照检查表 |
| [Nsight Compute 文档](https://docs.nvidia.com/nsight-compute/) | 官方手册 | 学会读取 Speed of Light、Memory、Occupancy 页面 |
| [Nsight Systems 文档](https://docs.nvidia.com/nsight-systems/) | 官方手册 | 看时间线和异步调度 |
| [CUDA Samples](https://github.com/NVIDIA/cuda-samples) | 示例代码 | 对照矩阵乘、归约和流示例 |

## 关联章节

- [算子开发与优化](./operators)：把 kernel 方法用到真实算子
- [AI Infra 总览](./)：整体能力地图
- [调试工具速查与学习资料](../roadmap/toolbox)：跨平台工具命令
- [性能分析](../roadmap/profiling)：CPU 侧测量方法
