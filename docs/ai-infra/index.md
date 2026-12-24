---
title: AI Infra 补充讲义
description: "知识库之外的实战补充讲义：GPU 与 CUDA、算子优化、分布式训练、推理服务及配套调试工具。"
type: index
stage: 3
level: 3
tags: [AI Infra, GPU, CUDA, 算子, 推理, 训练]
platform: Linux 主机 + NVIDIA GPU（以 CUDA 生态为例）
software: CUDA 12.x、PyTorch 2.x、Triton、Nsight Systems / Compute
refs: NVIDIA CUDA 文档、PyTorch 文档、Triton 文档、ONNX Runtime 与 vLLM 文档
verified: 2026-12
status: 理论说明
limits: 章节以 NVIDIA CUDA 为主线；AMD ROCm、国产加速器和专用 NPU 的 API 与工具链需要另查厂商文档
---
# AI Infra 补充讲义

::: tip 主知识库
《深入理解 AI Infra：量化分析与系统设计》的 12 章正文、图示、公式与练习已整理为独立知识库，请优先进入 [知识库导览](./book/)。
:::

## 这个章节解决什么问题

AI Infra 是“让模型在硬件上高效运行”的工程层：向下要理解 GPU、显存和驱动，向上要支持训练框架与推理服务。它与嵌入式系统共享一套底层能力——C/C++、内存布局、并发、Linux、性能分析——但把问题从“一个 MCU 上的实时控制”扩展到了“大规模并行计算、算子融合和连续服务”。

如果你的背景是嵌入式，不需要从零换赛道。把已有能力映射过来：

| 原有能力 | 在 AI Infra 中的对应 |
| --- | --- |
| C 语言指针与内存 | 显存布局、对象生命周期、CUDA kernel 参数 |
| MCU 中断与 DMA | GPU 异步执行、流、事件同步、访存合并 |
| RTOS 任务调度 | warp 调度、occupancy、SM 资源分配 |
| Linux 性能分析 | `perf` 对应 `nsys` / `ncu`，`strace` 思路对应 runtime 调用链 |
| 逻辑分析仪与波形 | 时间线视图、kernel trace、指标计数 |
| 嵌入式资源约束 | 显存预算、算力利用率、延迟与吞吐权衡 |

## 能力地图

```mermaid
flowchart TD
    Base[C/C++ / Linux / 内存与并发] --> GPU[GPU 架构与 CUDA]
    GPU --> OP[算子实现与优化]
    OP --> Train[分布式训练]
    OP --> Infer[推理引擎与服务]
    Train --> Infra[AI Infra 平台与稳定性]
    Infer --> Infra
    Tools[nsys / ncu / sanitizer / profiler] -.贯穿.-> GPU
    Tools -.贯穿.-> OP
    Tools -.贯穿.-> Train
    Tools -.贯穿.-> Infer
```

## 四个学习模块

| 模块 | 核心问题 | 学完应能做什么 | 页面 |
| --- | --- | --- | --- |
| GPU 架构与 CUDA | 一个线程块怎样在 SM 上执行，为什么访存和同步决定性能 | 写出正确的向量加、矩阵乘和归约 kernel，并解释性能数据 | [GPU 架构与 CUDA](./gpu) |
| 算子开发与优化 | GEMM、卷积、Softmax、LayerNorm、Attention 怎样映射到硬件 | 用 roofline、tiling 和融合优化一个算子，并与参考实现比对 | [算子开发与优化](./operators) |
| 分布式训练 | 参数、梯度和数据怎样跨 GPU 同步 | 解释 DP/TP/PP/FSDP，读懂 NCCL 日志和通信瓶颈 | [分布式训练与通信](./training) |
| 推理与服务 | 模型怎样变成低延迟、高吞吐的在线服务 | 读懂 TTFT/TPOT/吞吐，设计批处理、KV Cache 和量化方案 | [推理引擎与服务](./inference) |

## 建议学习顺序

### 阶段 1 · GPU 基础

先写一个 CUDA 向量加，理解 host/device、global/shared memory、kernel launch 和错误检查；再用 `nsys` 看时间线、用 `ncu` 看一个 kernel。不要一开始就追大模型，先把一个 kernel 为什么快、为什么慢讲清楚。

**验收**：能独立测出一段 kernel 的有效带宽和算术强度，并解释它与理论值的差距。

### 阶段 2 · 算子优化

从 GEMM 开始，再学卷积、归约、Softmax、LayerNorm 和 Attention。掌握 tiling、合并访存、bank conflict、warp 归约、融合与数值误差。至少写出一个自定义 kernel，并与 PyTorch 或 cuBLAS 的结果对比。

**验收**：给定矩阵规模，能说明瓶颈是计算、显存带宽、同步还是 occupancy，并给出可复测优化。

### 阶段 3 · 分布式训练与推理

理解数据并行、张量并行、流水线并行和 FSDP 的切分方式；理解 KV Cache、continuous batching、PagedAttention、量化与 speculative decoding。再学习推理服务的指标、限流、故障恢复和多模型调度。

**验收**：能对一个开源模型做一次推理性能分析，画出延迟组成，并用 batch、量化和 KV Cache 配置解释吞吐变化。

## 调试与验证工具

AI Infra 的核心调试顺序是：**先保证正确，再看时间线，最后下钻单个 kernel**。

- `compute-sanitizer`：检查越界、竞态和未初始化读取。
- `cuda-gdb`：在 kernel 中断点、查看线程和寄存器。
- `nsys`：看 CPU/GPU 时间线、kernel 调度、拷贝与同步。
- `ncu`：看单个 kernel 的 SM 利用率、访存吞吐、occupancy 和 stall 原因。
- `torch.profiler`：理解框架层算子调用与显存分配。
- 系统排查工具：`nvidia-smi`、`nvidia-smi dmon`、`dmesg`、`lsof`、`ss`。

常用命令、学习资料与 MCU/Linux 调试工具速查见 [调试工具速查与学习资料](../roadmap/toolbox)。

## 前置知识检查

| 前置 | 最低要求 | 不达标时补哪里 |
| --- | --- | --- |
| C/C++ | 指针、结构体、数组、编译链接、RAII 基础 | [C 语言细节与陷阱](../roadmap/c-detail) |
| 计算机组成 | 缓存、总线、字节序、进制与浮点数 | [电路与数电](../roadmap/circuit) |
| 操作系统 | 进程、线程、同步、虚拟内存 | [Linux 系统编程](../roadmap/system-programming) |
| Linux 与工具 | 命令行、GCC、Make/CMake、GDB | [工程化能力](../roadmap/engineering) |
| 性能分析 | 能看懂调用栈、CPU 指标和测量方法 | [性能分析](../roadmap/profiling) |

没有 GPU 时，可以先读 [GPU 架构与 CUDA](./gpu) 的前半部分并在 CPU 上写等价实现；真正做性能实验需要 NVIDIA GPU 或云端 GPU 环境。不要在笔记里把“理论说明”写成“已实测”。

## 学习资料

| 资料 | 类型 | 用途 |
| --- | --- | --- |
| [CUDA C++ Programming Guide](https://docs.nvidia.com/cuda/cuda-programming-guide/index.html) | 官方手册 | 执行模型、内存层级、同步与 API |
| [CUDA C++ Best Practices Guide](https://docs.nvidia.com/cuda/cuda-c-best-practices-guide/) | 官方手册 | 性能优化的权威检查表 |
| [Nsight Compute 文档](https://docs.nvidia.com/nsight-compute/) | 官方文档 | 单 kernel 指标与瓶颈分析 |
| [Nsight Systems 文档](https://docs.nvidia.com/nsight-systems/) | 官方文档 | CPU/GPU 时间线与异步调度 |
| [Triton 文档](https://triton-lang.org/main/index.html) | 官方文档 | 用 Python DSL 编写 GPU kernel |
| [PyTorch Custom Ops](https://pytorch.org/tutorials/advanced/cpp_extension.html) | 官方教程 | 把自定义算子接入框架 |
| [ONNX Runtime 文档](https://onnxruntime.ai/docs/) | 官方文档 | 推理引擎与图优化 |
| [vLLM 文档](https://docs.vllm.ai/) | 官方文档 | 大模型推理、KV Cache 与 continuous batching |

## 与其他章节的关系

- 系统与 Linux 基础：[Linux 系统编程](../roadmap/system-programming)
- 工程与性能工具：[性能分析](../roadmap/profiling)、[调试工具速查](../roadmap/toolbox)
- 故障排查方法：[故障排查专题](../roadmap/troubleshooting)
- 若继续留在边缘侧：理解 [低功耗设计](../roadmap/low-power) 与 [系统架构与可测试性](../roadmap/architecture)
