---
title: "第 6 章 超节点"
description: "上一章把矩阵分成小块，让输入在计算单元附近多用几次。现在把其中一块交给另一张加速卡：这张卡需"
type: index
stage: 3
level: 3
tags: [AI Infra, 知识库, 深入理解 AI Infra, 第6章]
chapter: 6
---

# 第 6 章 超节点

> 本章共 8 节，覆盖原书第 6 章正文、图示和练习。

<div class="book-chapter-label">本章目录</div>

<div class="book-section-grid"><a class="entry-card" href="./s01"><span class="entry-num">01</span><span class="entry-title">6.1 从单卡到多卡</span></a><a class="entry-card" href="./s02"><span class="entry-num">02</span><span class="entry-title">6.2 六种并行方式</span></a><a class="entry-card" href="./s03"><span class="entry-num">03</span><span class="entry-title">6.3 组合并行与模型规模</span></a><a class="entry-card" href="./s04"><span class="entry-num">04</span><span class="entry-title">6.4 集合通信的实现与执行代价</span></a><a class="entry-card" href="./s05"><span class="entry-num">05</span><span class="entry-title">6.5 超节点的物理组织</span></a><a class="entry-card" href="./s06"><span class="entry-num">06</span><span class="entry-title">6.6 内存池</span></a><a class="entry-card" href="./s07"><span class="entry-num">07</span><span class="entry-title">6.7 从并行方案到超节点规模</span></a><a class="entry-card" href="./s08"><span class="entry-num">08</span><span class="entry-title">本章小结</span></a></div>

上一章把矩阵分成小块，让输入在计算单元附近多用几次。现在把其中一块交给另一张加速卡：这张卡需要哪些输入，算完得到的是完整输出还是部分和，结果又由谁接着使用？数学没有变，但原来经过共享内存的数据，现在可能要穿过加速器互联甚至机房网络。同一种分块方式，由此变成了多卡并行方案。

模型权重一旦超过单卡显存，一张卡运行一个模型的做法就行不通了：Qwen3-235B-A22B 的BF16 权重约470 GB，接近单张H100 显存的六倍。给定八张卡，可以让各卡分别处理请求，也可以合力加速一个请求；切分方式既要容纳模型，又要达到延迟与成本目标。本章从算子的维度与依赖出发，逐步推导各种并行方式产生的通信，最后用给定的模型、八卡硬件和会话期限筛选方案。读完本章，读者应当能够为自己的模型和硬件列出可选的方案，排除不可行的，再根据瓶颈和测量结果做出选择，而不只是记住几个并行方式的缩写。

上一章研究单个加速器内的计算、数据复用与任务执行。多卡并行面对的仍是同一组问题：沿哪些维度切分，每一块放在哪里，各块需要哪些输入、结果在哪里汇合，以及按什么顺序执行。本章把单卡算子的分块与调度扩展到多张卡：先把矩阵和状态分到多张卡，推导由此产生的通信，再把通信放到实际连接上，最后决定一个实例使用多少张卡、同时部署多少个实例。本章的硬件是常见的HGX H100 八卡服务器，贯穿推导的模型有两个：Qwen3-235B-A22B 的权重要占满整台服务器，用来说明容量、专家分工和MoE 通信；Qwen3-32B 的权重可以放入一张卡，长上下文的KV 却迫使模型跨卡，用来比较张量并行的卡数与实例数。其他模型和系统则用来说明结构变化对设计的影响。
