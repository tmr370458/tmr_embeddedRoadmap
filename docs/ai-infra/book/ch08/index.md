---
title: "第 8 章 推理优化"
description: "同一个模型运行在同一台加速器上，单个用户每秒可能只收到几十个token，所有用户合计每秒却能收到上"
type: index
stage: 3
level: 3
tags: [AI Infra, 知识库, 深入理解 AI Infra, 第8章]
chapter: 8
---

# 第 8 章 推理优化

> 本章共 8 节，覆盖原书第 8 章正文、图示和练习。

<div class="book-chapter-label">本章目录</div>

<div class="book-section-grid"><a class="entry-card" href="./s01"><span class="entry-num">01</span><span class="entry-title">8.1 推理请求的执行过程与资源需求</span></a><a class="entry-card" href="./s02"><span class="entry-num">02</span><span class="entry-title">8.2 批处理与请求调度</span></a><a class="entry-card" href="./s03"><span class="entry-num">03</span><span class="entry-title">8.3 KV 缓存的分配、复用与释放</span></a><a class="entry-card" href="./s04"><span class="entry-num">04</span><span class="entry-title">8.4 压缩与卸载</span></a><a class="entry-card" href="./s05"><span class="entry-num">05</span><span class="entry-title">8.5 推测解码</span></a><a class="entry-card" href="./s06"><span class="entry-num">06</span><span class="entry-title">8.6 请求负载下的性能与配置选择</span></a><a class="entry-card" href="./s07"><span class="entry-num">07</span><span class="entry-title">历史与延伸阅读</span></a><a class="entry-card" href="./s08"><span class="entry-num">08</span><span class="entry-title">本章小结</span></a></div>

同一个模型运行在同一台加速器上，单个用户每秒可能只收到几十个token，所有用户合计每秒却能收到上千个token。decode 每读一遍权重只做很少的计算，速度受限于显存带宽而不是峰值算力；把多个请求合并计算、共用一次读取的权重，总吞吐就能成倍提高。与此同时，每条请求的上下文长度、排队时间和执行顺序又决定了用户何时能收到答案。本章讨论如何组织这些请求，在给定时间内返回更多正确答案。

推理实例可以使用一张卡，也可以由多张卡、多台服务器协同执行。第6、7 章已经说明模型计算如何切分，以及加速器如何通信。本章以给定加速器组合为基础，研究批处理、请求调度、内存管理、压缩、卸载和推测解码，比较不同运行配置的执行效率。第9 章再讨论计算和状态应分布在哪里，如何组织完整副本、阶段服务池和算子分工，并据此确定服务规模。

本章从具体的设计问题出发。示例中的Qwen3-8B 实例运行在一张RTX PRO 6000 Blackwell 工作站版显卡上：显存96 GB，带宽1792 GB/s，BF16 输入、FP32 累加的稠密峰值为503.8 TFLOP/s，功耗上限600 W。

1除了在Apple M2 Max 上运行的实验8-7，本章实验都在这张卡上完成。模型权重采用每元素2 字节的BF16浮点格式，约占15.3 GiB。KV 缓存保存上下文token 的键（K）和值（V），供后续注意力计算读取。与实验8-9 的设置相同，本实例分到32 GiB 显存，为KV 缓存及辅助缓冲区预留12 GiB，其余约4.7 GiB 用于激活、计算图重放（第5.5 节）的固定缓冲，以及其他执行工作区。

实例处理两类请求：短对话输入2048 个token，长上下文请求输入8192 个token，二者都输出256 个token。

长请求的前6144 个token 是相同的系统提示和工具定义。要求每条请求从到达到返回完整的正确答案，耗时不超过7 秒。一条短请求在这张卡上单独运行约需6.95 秒（第8.1.1 节），该时限只留出约0.05 秒的余量。后文将反复使用这组条件。

<figure class="book-table" id="table-p327-382"><img src="/ai-infra-book/table-row-327-0382.png" alt="表格 p327-382" loading="lazy"></figure>

首先计算实例能够同时保存多少条请求的KV 缓存，再计算增大batch 能为每个输出token 减少多少权重读取。随后引入分页、前缀共享、压缩、卸载和推测解码，分别分析各自节省了什么、增加了什么。章末将这些分析用于同一个问题：16 条长请求同时到达时，应选择哪种配置？
