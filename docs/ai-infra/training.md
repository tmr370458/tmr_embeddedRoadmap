---
title: 分布式训练与通信
description: "理解数据并行、张量并行、流水线并行、FSDP 与 ZeRO，分析显存账本、NCCL 通信、混合精度、检查点和吞吐指标。"
type: knowledge
stage: 3
level: 3
tags: [分布式训练, NCCL, 数据并行, 张量并行, FSDP, 显存]
platform: 多 GPU NVIDIA 节点（NCCL 通信）
software: PyTorch 2.x、NCCL、Nsight Systems、nccl-tests
refs: PyTorch Distributed 文档、NCCL 文档、Megatron-LM、DeepSpeed、ZeRO 论文
verified: 2026-12
status: 理论说明
limits: 多卡通信与拓扑强相关；命令与参数需按集群实际 GPU 数、网卡和框架版本调整
---
# 分布式训练与通信

## 要解决的问题

大模型训练同时受三类资源限制：**显存装不下、单卡算力不够、跨卡同步太慢**。分布式训练的本质不是简单多开几个进程，而是决定哪些计算分给不同 GPU、哪些状态需要复制、哪些状态需要切分，以及通信如何与计算重叠。

如果只看框架 API，很容易出现“卡在 NCCL 等待”“显存只降了一点”“扩到 8 卡吞吐反而下降”。这一页从显存和通信账本出发，把问题拆开。

## 并行策略地图

| 策略 | 切分什么 | 优点 | 代价与适用场景 |
| --- | --- | --- | --- |
| 数据并行 DDP | 数据 batch 分片，模型复制 | 实现简单、扩展直接 | 每卡仍要完整模型和优化器状态；适合模型能装下单卡 |
| 张量并行 TP | 单层矩阵按行/列切分 | 单层计算也能分到多卡 | 通信频繁、依赖高速互联；常见于节点内 |
| 流水线并行 PP | 按层切分成多个阶段 | 能跨节点扩展大模型 | 有流水线气泡，需要 micro-batch 和调度 |
| FSDP / ZeRO | 参数、梯度、优化器状态分片 | 大幅降低状态显存 | 需要 all-gather/reduce-scatter；受通信带宽限制 |
| 专家并行 EP | MoE 的专家分配到不同 GPU | 稀疏模型扩展 | 路由和负载不均会导致热点 |

工程上很少只用一种策略。大模型常见组合是“节点内 TP、节点间 PP、数据并行复制、必要时再叠 FSDP”。选择策略前先算清楚：模型参数、梯度、优化器状态和激活各占多少显存。

## 显存账本

以参数量为 `P` 的模型、混合精度训练为例，粗略估算：

| 组成 | 大致大小 | 说明 |
| --- | --- | --- |
| 参数 | `2P`（FP16/BF16） | 权重本体 |
| 梯度 | `2P` | 与参数同精度 |
| FP32 主权重 | `4P` | 混合精度通常保留 FP32 副本 |
| Adam 状态 | `8P` | 一阶和二阶动量各 `4P` |
| 激活 | 与 batch、序列长度、层数相关 | 往往比参数更早触发 OOM |
| 通信/临时缓冲 | 框架与算子决定 | 峰值时可能额外增加大量显存 |

仅参数、梯度、主权重和 Adam 状态就接近 `16P` 字节，再加激活和碎片，7B 模型不可能完整装进一张显存有限的卡。FSDP/ZeRO 的核心就是把其中的参数、梯度和优化器状态分片，避免每张卡都保存完整副本。

## 集合通信

分布式训练中高频出现的通信原语：

| 原语 | 结果 | 典型用途 |
| --- | --- | --- |
| Broadcast | 一份数据发给所有 rank | 初始化参数、广播配置 |
| All-Reduce | 所有 rank 求和，结果每 rank 都有 | DDP 梯度同步 |
| Reduce-Scatter | 归约后每 rank 只保留一片 | FSDP/ZeRO 梯度分片 |
| All-Gather | 每 rank 的片拼接后所有 rank 都有 | 收集参数或输出 |
| All-to-All | 任意到任意的数据交换 | MoE 路由、部分 TP 实现 |

通信时间粗略正比于“每 rank 发送量 / 有效带宽”。数据并行下每步同步梯度，模型越大越容易把互联打满；张量并行每层都要通信，必须依赖 NVLink/NVSwitch 或高速网络。**通信量与瓶颈位置由并行策略决定，不是工具能单独解决的。**

## 计算与通信重叠

训练 step 的时间线：

```text
前向计算 → 反向计算 → 梯度 All-Reduce / Reduce-Scatter → 优化器更新
            └──── 可与后续层通信重叠 ────┘
```

PyTorch 的 DDP 可在反向传播进行时触发梯度分桶通信；FSDP 的参数 all-gather 与计算调度更复杂。用 Nsight Systems 看时间线，确认通信是否与计算重叠，而不是只看总时间。

## 混合精度与稳定性

- **FP16**：吞吐高，但动态范围窄，需要 loss scaling 防止梯度下溢。
- **BF16**：动态范围接近 FP32，通常更适合大模型训练，精度依赖硬件支持。
- **FP8**：进一步压缩计算与通信，但需要缩放策略和框架支持。
- **梯度累积**：用较小 micro-batch 多次累加，模拟更大 batch，降低单步激活峰值。
- **激活检查点**：用计算换显存，重算反向所需激活，不能无脑用于所有层。

排查 NaN/Inf 时，先看 loss scaling、学习率、梯度裁剪和异常数据；把梯度范数、各层激活统计和 loss 曲线同时记录，才能区分数值不稳与数据问题。

## 常用命令与日志

```bash
# 启动多卡训练
torchrun --nproc_per_node=8 train.py --batch-size 32

# 打开 NCCL 初始化与集合通信日志
NCCL_DEBUG=INFO NCCL_DEBUG_SUBSYS=INIT,COLL \
  torchrun --nproc_per_node=8 train.py --batch-size 32

# 查看 GPU 互联拓扑
nvidia-smi topo -m

# 查看 GPU 利用率与显存
nvidia-smi dmon -s pucm

# 运行 NCCL 带宽测试（参数按机器调整）
./all_reduce_perf -b 8M -e 128M -f 2 -g 8

# 用时间线看计算、通信与空洞
nsys profile -o train_trace --force-overwrite true \
  torchrun --nproc_per_node=8 train.py --batch-size 32
nsys stats train_trace.nsys-rep
```

## 训练指标

至少记录下面几项，才能判断扩容是否有效：

| 指标 | 说明 |
| --- | --- |
| step time | 一次参数更新的时间 |
| tokens/s 或 samples/s | 真实吞吐 |
| MFU | 实际吞吐 / 理论峰值算力，需注明计算口径与精度 |
| 显存峰值 | 参数、激活、通信缓冲哪一部分在涨 |
| 通信占比 | all-reduce/all-gather 在时间线中的比例 |
| 梯度范数 | 是否突然爆炸或消失 |
| data wait 时间 | 数据加载是否成为瓶颈 |

## 常见问题

| 现象 | 可能原因 | 定位方式 |
| --- | --- | --- |
| 卡在 NCCL 等待直到超时 | rank 数不一致、某卡报错、网络/拓扑异常 | 看各 rank 日志、`NCCL_DEBUG=INFO`、`nvidia-smi topo -m` |
| 只有某一张卡慢 | straggler、热节流、局部带宽低 | 时间线对比各 rank，看时钟与温度 |
| 扩卡后吞吐不升反降 | 通信占比过高、batch 太小 | `nsys` 看通信与计算比，增大 batch 或换并行策略 |
| 训练中 OOM | 激活或通信缓冲峰值超限 | 减小 micro-batch、梯度累积、激活检查点、FSDP |
| loss 突然 NaN | 学习率、精度、异常样本或 loss scale | 记录梯度范数与数据索引，回退到稳定 checkpoint |
| checkpoint 恢复后指标变化 | 优化器状态/随机数/数据位置未恢复 | 检查保存内容与 sampler 状态 |

## 练习与验收

1. 在单机上用 `torchrun` 启动 2 卡 DDP，记录吞吐和 GPU 利用率。
2. 用 `nvidia-smi topo -m` 与 `nccl-tests` 测一次互联带宽。
3. 通过 `nsys` 时间线指出通信占比和计算空洞。
4. 对比 batch 大小与梯度累积对显存峰值和吞吐的影响。
5. 模拟一个 rank 明显变慢，观察同步等待和日志表现。

**验收标准**：能给出参数/梯度/优化器/激活的显存估算，并解释一次扩容实验为什么有效或无效。

## 学习资料

| 资料 | 用途 |
| --- | --- |
| [PyTorch Distributed Overview](https://pytorch.org/tutorials/beginner/dist_overview.html) | DDP、FSDP 与分布式 API 入口 |
| [NCCL 文档](https://docs.nvidia.com/deeplearning/nccl/) | 集合通信、拓扑与调试环境变量 |
| [nccl-tests](https://github.com/NVIDIA/nccl-tests) | 测实际互联带宽 |
| [Megatron-LM](https://github.com/NVIDIA/Megatron-LM) | 大模型 TP/PP/DP 实现参考 |
| [DeepSpeed](https://github.com/deepspeedai/DeepSpeed) | ZeRO 与训练优化实践 |
| [Nsight Systems 文档](https://docs.nvidia.com/nsight-systems/) | 观察通信与计算重叠 |

## 关联章节

- [GPU 架构与 CUDA](./gpu)：单卡执行模型
- [算子开发与优化](./operators)：通信前的计算优化
- [推理引擎与服务](./inference)：训练完成后的部署问题
- [性能分析](../roadmap/profiling)：通用的测量方法
