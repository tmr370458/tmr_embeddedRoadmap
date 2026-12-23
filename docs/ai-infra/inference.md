---
title: 推理引擎与服务
description: "从模型加载、图优化、KV Cache、continuous batching、量化到线上指标，理解大模型推理服务的延迟、吞吐和显存权衡。"
type: knowledge
stage: 3
level: 3
tags: [推理, 服务, KV Cache, 量化, vLLM, TensorRT, ONNX Runtime]
platform: NVIDIA GPU / Linux 推理服务
software: ONNX Runtime、TensorRT、vLLM、Triton Inference Server、Nsight Systems
refs: ONNX Runtime 文档、TensorRT 文档、vLLM 文档、PagedAttention 论文
verified: 2026-12
status: 理论说明
limits: 引擎版本与模型结构会改变可用配置；示例命令需按具体版本核对，未在当前 GPU 集群实测
---
# 推理引擎与服务

## 要解决的问题

训练解决“把模型学出来”，推理解决“让模型在真实请求下稳定、快速、省显存地运行”。同一模型在不同 batch、序列长度、量化策略和服务框架下，延迟和吞吐可能相差数倍。优化前要先明确目标：是要最低单请求延迟，还是最高并发吞吐，还是严格满足 P99 延迟上限。

## 一次推理请求经过什么

```mermaid
flowchart LR
    Req[请求] --> Token[Tokenizer]
    Token --> Sched[调度与批处理]
    Sched --> Prefill[Prefill]
    Prefill --> Decode[Decode]
    Decode --> Sample[采样]
    Sample --> DeToken[Detokenize]
    DeToken --> Resp[响应]
    Prefill -.KV Cache.-> Decode
```

典型组件：

- **Tokenizer / Detokenizer**：文本与 token 互转，不能忽略其 CPU 开销。
- **调度器**：决定哪些请求组成一个 batch，何时抢占、何时释放 KV Cache。
- **模型执行器**：调用算子、执行图优化、管理显存。
- **KV Cache**：保存历史 token 的 K/V，避免 decode 阶段重复计算。
- **采样器**：temperature、top-p、top-k、stop token 等。
- **服务层**：排队、限流、健康检查、指标、日志、鉴权与多模型路由。

## 延迟指标不能混在一起

大模型在线服务通常分别看：

| 指标 | 含义 | 为什么重要 |
| --- | --- | --- |
| TTFT | Time To First Token，从请求到首 token | 受 Prefill、排队和冷启动影响 |
| TPOT / ITL | 后续每个 token 的间隔 | 受 Decode 阶段带宽、batch 和调度影响 |
| 端到端延迟 | 请求开始到完整响应 | 与输出长度强相关，单独报会误导 |
| 吞吐 | tokens/s 或 requests/s | 与服务目标 batching 紧密相关 |
| P95 / P99 | 长尾延迟 | 平均值会掩盖排队和抖动 |
| 显存峰值 | 权重 + KV Cache + 临时缓冲 | 直接决定最大并发和 batch |

## KV Cache

自回归生成中，第 `t` 个 token 要读取之前的 K/V。KV Cache 用显存换计算，大小粗略为：

```text
KV bytes ≈ 2 × layers × kv_heads × head_dim × seq_len × batch × dtype_bytes
```

其中系数 `2` 对应 K 和 V。采用 GQA/MQA 时，`kv_heads` 小于查询头数，KV Cache 会明显缩小。序列变长或 batch 增大时，KV Cache 往往比模型权重更早耗尽显存。

连续批处理（continuous batching）把不同请求在 token 级别动态拼批，提高 GPU 利用率；PagedAttention 把 KV Cache 切成块并按需分配，减少碎片与预留浪费。理解这类机制时，要同时看：

- 调度器如何估算剩余 token 数和显存；
- 请求结束后 KV 块是否及时回收；
- prefill 与 decode 混批时是否互相拖慢；
- 长请求是否占满队列形成 head-of-line blocking。

## 图优化与算子融合

推理引擎常见的图优化：

| 优化 | 作用 | 风险 |
| --- | --- | --- |
| 常量折叠 | 预计算不变表达式 | 图重写后需验证等价性 |
| 算子融合 | 减少 kernel 与显存读写 | 某些融合对小 shape 反而不划算 |
| 布局变换 | 匹配硬件偏好 | 输入输出布局要一致 |
| 内存复用 | 复用激活缓冲区 | 并发流或异步执行时要小心生命周期 |
| 动态 shape | 适应不同 batch/序列 | 重编译或分桶策略可能引入抖动 |
| 量化 | 降低权重/激活带宽 | 精度与校准成本 |

## 量化与精度

| 方案 | 典型收益 | 注意点 |
| --- | --- | --- |
| FP16 / BF16 | 权重和计算带宽减半 | 检查硬件支持与数值范围 |
| INT8 | 降低显存带宽、利用整数单元 | 校准数据分布，观察逐层误差 |
| INT4 / GPTQ / AWQ | 权重显著压缩 | 依赖 kernel 支持，长上下文可能退化 |
| KV Cache 量化 | 降低长上下文显存 | 精度损失和反量化开销 |
| 量化感知训练 QAT | 训练阶段适应低精度 | 成本高，通常用于对精度要求高的场景 |

评估量化不是只看“平均分掉了多少”，而是看目标任务分布、长输入、边界样本和 P99 延迟。先建立 FP16/BF16 基线，再逐项替换并复测。

## 推理引擎选型

| 引擎 | 强项 | 适用场景 |
| --- | --- | --- |
| ONNX Runtime | 跨平台、执行提供器多、图优化成熟 | 通用模型、边缘与服务器 |
| TensorRT | NVIDIA GPU 上的算子融合和低精度优化 | 固定 GPU、追求低延迟 |
| vLLM | 大模型高吞吐、KV Cache 管理与 continuous batching | 在线大语言模型服务 |
| Triton Inference Server | 多模型、多框架、动态批处理与模型仓库 | 生产级统一推理平台 |
| PyTorch 原生 | 改动最灵活、适合原型 | 研究验证与自定义模型 |

选型前先明确模型结构、动态 shape 范围、可用 GPU、精度要求和是否需要多模型路由。不要只按 benchmark 榜单决定。

## 常用命令与验证

以下命令需要按引擎版本与模型结构核对参数，仅作为入门示例：

```bash
# 查看 GPU 与显存占用
nvidia-smi
nvidia-smi dmon -s pucm

# TensorRT 构建并运行一个 ONNX 模型
trtexec --onnx=model.onnx --saveEngine=model.plan --fp16

# vLLM 启动 OpenAI 兼容服务（以实际版本 help 为准）
vllm serve model-name --max-model-len 8192 --gpu-memory-utilization 0.85

# 发送一个最小请求
curl http://localhost:8000/v1/completions \
  -H "Content-Type: application/json" \
  -d '{"model":"model-name","prompt":"hello","max_tokens":16}'

# 对推理进程做时间线和 CPU/GPU 分析
nsys profile -o infer_trace --force-overwrite true python serve.py
nsys stats infer_trace.nsys-rep
```

框架层可以用 `torch.profiler` 区分模型执行、Tokenizer、采样、显存分配和 CPU 等待；系统层用 `nsys` 看 kernel 与拷贝；单 kernel 用 `ncu`。

## 线上服务稳定性

推理服务不是“模型跑起来就结束”。必须处理：

- **排队与背压**：队列长度、超时、请求取消和过载保护。
- **显存碎片与容量**：预留显存、KV 块回收、最大 batch 与最大上下文限制。
- **健康检查与重启**：模型加载失败、GPU 掉卡、OOM 后如何恢复。
- **指标与追踪**：请求数、排队时间、TTFT、TPOT、tokens/s、显存、GPU 利用率、错误码。
- **灰度与版本**：模型权重、tokenizer、量化版本必须一起版本化。
- **多模型与隔离**：不同模型抢占 GPU、显存配额和优先级。

## 基准测试方法

1. **固定环境**：GPU 型号、驱动、CUDA、引擎版本、模型权重和量化方案全部记录。
2. **定义负载**：并发数、输入长度分布、输出长度分布、请求到达模式。
3. **预热**：丢弃前几十个请求，避免首次编译和显存分配影响结果。
4. **区分指标**：同时报告吞吐、TTFT、TPOT、端到端 P50/P95/P99 和 GPU 利用率。
5. **压到容量边界**：逐步增加并发，找到吞吐平台和尾部延迟陡增点。
6. **验证正确性**：抽样比对输出或 logprob，确认优化未造成退化。

## 常见故障

| 现象 | 常见原因 | 排查方向 |
| --- | --- | --- |
| 请求开始就 OOM | KV Cache 预留过大、max context 过大 | 看显存组成，降低上下文或 batch |
| 吞吐高但 P99 很差 | 长请求阻塞短请求、调度不公平 | 看排队时间与输出长度分布，分队列或抢占 |
| GPU 利用率低 | CPU 预处理/采样瓶颈或 batch 太小 | `nsys` 看 CPU 与 GPU 空洞，增大批处理 |
| 量化后精度下降 | 校准数据不匹配或某些层不适合低精度 | 逐层比较误差，回退敏感层 |
| 长上下文运行慢 | KV Cache 读写与注意力带宽 | 查 Attention 实现、KV 量化与分页策略 |
| 压测后显存不释放 | KV 块、图缓存或请求对象泄漏 | 看显存时间线并做长跑回归 |
| 多模型互相拖慢 | 抢占同一 GPU、显存配额无隔离 | 限制并发、分卡或做优先级调度 |

## 练习与验收

1. 用 ONNX Runtime 或 TensorRT 跑通一个分类模型，记录延迟和显存。
2. 对比不同 batch 下的吞吐、P95 延迟和 GPU 利用率，画出拐点。
3. 估算一个 7B 模型在指定上下文长度下的 KV Cache 占用。
4. 跑一次大模型服务，记录 TTFT、TPOT、tokens/s 和 GPU 显存。
5. 做一次量化前后对照：精度、显存、吞吐和 P99 延迟四项都记录。

**验收标准**：能用同一组负载复现实验结果，并解释吞吐与延迟之间的权衡，而不是只给一个最高数字。

## 学习资料

| 资料 | 用途 |
| --- | --- |
| [ONNX Runtime 文档](https://onnxruntime.ai/docs/) | 图优化、执行提供器与部署 |
| [TensorRT 文档](https://docs.nvidia.com/deeplearning/tensorrt/) | NVIDIA GPU 推理引擎与优化 |
| [vLLM 文档](https://docs.vllm.ai/) | continuous batching、KV Cache 与服务 |
| [Triton Inference Server](https://github.com/triton-inference-server/server) | 多模型生产部署 |
| [FlashAttention](https://github.com/Dao-AILab/flash-attention) | 注意力实现与长上下文优化 |
| [Nsight Systems 文档](https://docs.nvidia.com/nsight-systems/) | 推理时间线与 GPU 空洞分析 |

## 关联章节

- [GPU 架构与 CUDA](./gpu)：理解推理底层的执行模型
- [算子开发与优化](./operators)：图优化与融合的基础
- [分布式训练与通信](./training)：多卡并行和模型切分
- [性能分析](../roadmap/profiling)：跨平台的测量方法
- [调试工具速查与学习资料](../roadmap/toolbox)：命令与资料索引
