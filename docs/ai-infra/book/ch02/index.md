---
title: "第 2 章 模型架构"
description: "第1 章从存储容量、运算量和数据读取量三个方面分析了一次模型执行，并借助硬件的关键数字估算时间"
type: index
stage: 3
level: 3
tags: [AI Infra, 知识库, 深入理解 AI Infra, 第2章]
chapter: 2
---

# 第 2 章 模型架构

> 本章共 10 节，覆盖原书第 2 章正文、图示和练习。

<div class="book-chapter-label">本章目录</div>

<div class="book-section-grid"><a class="entry-card" href="./s01"><span class="entry-num">01</span><span class="entry-title">2.1 计算图与前向执行</span></a><a class="entry-card" href="./s02"><span class="entry-num">02</span><span class="entry-title">2.2 自回归生成的资源消耗计算</span></a><a class="entry-card" href="./s03"><span class="entry-num">03</span><span class="entry-title">2.3 上下文状态表示与访问机制</span></a><a class="entry-card" href="./s04"><span class="entry-num">04</span><span class="entry-title">2.4 条件计算与专家权重复用</span></a><a class="entry-card" href="./s05"><span class="entry-num">05</span><span class="entry-title">2.5 网络形状与计算组织</span></a><a class="entry-card" href="./s06"><span class="entry-num">06</span><span class="entry-title">2.6 整个模型的资源需求与比较</span></a><a class="entry-card" href="./s07"><span class="entry-num">07</span><span class="entry-title">谬误与陷阱</span></a><a class="entry-card" href="./s08"><span class="entry-num">08</span><span class="entry-title">本章练习与复现</span></a><a class="entry-card" href="./s09"><span class="entry-num">09</span><span class="entry-title">模型矩阵查阅表</span></a><a class="entry-card" href="./s10"><span class="entry-num">10</span><span class="entry-title">本章小结</span></a></div>

第1 章从存储容量、运算量和数据读取量三个方面分析了一次模型执行，并借助硬件的关键数字估算时间下界。这样的估算可以迅速排除一些方案，却还留下一个问题：所代入的计算量和数据量从哪里来？“一个8B模型”（参数量后缀B 表示十亿，8B 即约80 亿个参数）只说明参数数量的大致范围，没有说明每个token 使用哪些参数、上下文保存在什么地方，也没有说明不同工作之间的先后关系。

本章从一个token 的数值表示开始，逐步分析它经过网络各层后，如何得到下一个token 的分数，再计算这一过程所需的存储容量𝑀、运算量𝐹和读写量𝑅。计算图用节点表示运算，用边表示运算之间传递的数据。

先认识图中的运算和数据，才能知道资源预算中的每个数字来自哪里。

这张计算图也提供了优化实现所需的信息。哪些权重在不同请求间保持不变，哪些状态后续生成会反复用到，哪些结果只供紧接着的运算使用，都可以从模型结构中找到。后续章节设计存储、编译和调度时，将利用数据用途上的这些差异，决定哪些数据可以共享、哪些需要长期保存、哪些只需暂存。

本章选择五个典型模型：DeepSeek V4.1 Flash、Qwen3-8B、Qwen3.6-35B-A3B（名称中的35B 指总参数约350 亿，A3B 指每个token 实际激活的参数约30 亿；下文简称Qwen3.6）、DeepSeek V4-Flash 与Kimi K3。

2026 年9 月发布的V4.1 Flash 用CED 架构分开输入处理与生成，并结合跨层KV 共享、分层索引与Engram（按n-gram，即连续n 个token 组成的片段，查表取得附加表示的模块），为理解模型架构如何改变系统需求提供了新的案例。

推导从Qwen3-8B 开始：它约含81.9 亿参数，通过36 层网络处理文本。理解这一稠密模型的执行过程后，再逐步改变上下文的保存方式、每个token 使用的参数集合和层间连接，最后把五个模型放在相同输入条件下比较。

开始推导前，先约定本章的计数口径。统计运算量时，一次乘法加一次加法计为2 FLOPs。存储量采用GB和GiB：1 GB = 109 bytes，1 GiB = 230 bytes。BF16 每个元素占2 字节，因此将张量的元素数乘以2，就得到它的存储大小。
