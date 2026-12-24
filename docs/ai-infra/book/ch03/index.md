---
title: "第 3 章 推理与训练负载"
description: "假设某服务平均每秒收到四个请求，每个请求输入4,608 个token、输出1,152 个token。第2 章已经说明"
type: index
stage: 3
level: 3
tags: [AI Infra, 知识库, 深入理解 AI Infra, 第3章]
chapter: 3
---

# 第 3 章 推理与训练负载

> 本章共 9 节，覆盖原书第 3 章正文、图示和练习。

<div class="book-chapter-label">本章目录</div>

<div class="book-section-grid"><a class="entry-card" href="./s01"><span class="entry-num">01</span><span class="entry-title">3.1 从单次请求到持续到达的负载</span></a><a class="entry-card" href="./s02"><span class="entry-num">02</span><span class="entry-title">3.2 多轮交互与Agent 任务</span></a><a class="entry-card" href="./s03"><span class="entry-num">03</span><span class="entry-title">3.3 多模态与实时交互</span></a><a class="entry-card" href="./s04"><span class="entry-num">04</span><span class="entry-title">3.4 训练的计算与状态需求</span></a><a class="entry-card" href="./s05"><span class="entry-num">05</span><span class="entry-title">3.5 强化学习（RL）</span></a><a class="entry-card" href="./s06"><span class="entry-num">06</span><span class="entry-title">3.6 从负载需求到训练与服务预算</span></a><a class="entry-card" href="./s07"><span class="entry-num">07</span><span class="entry-title">谬误与陷阱</span></a><a class="entry-card" href="./s08"><span class="entry-num">08</span><span class="entry-title">代码任务轨迹</span></a><a class="entry-card" href="./s09"><span class="entry-num">09</span><span class="entry-title">本章小结</span></a></div>

假设某服务平均每秒收到四个请求，每个请求输入4,608 个token、输出1,152 个token。第2 章已经说明如何按输入和输出长度计算模型工作量。把平均工作量乘以每秒请求数，是否就能确定需要多少资源？

两种服务的平均请求率和平均输入、输出长度可以完全相同：一种始终均匀接收请求，另一种前一分钟集中处理长文档，后一分钟集中生成长回答。前者各阶段的资源需求较为稳定，后者则在不同时段分别需要更多输入处理能力或生成能力。到达顺序之外，任务内部的往返与等待同样影响负载。Agent 在模型与工具之间往返，等待工具结果时模型暂停生成，上下文状态却仍要保留，供后续调用使用。训练中的序列长度、有效标签（参与损失计算的token）和更新次数，也会影响运算量和状态需要驻留的时间。

第2 章给出了单次调用的容量、运算量和读取量。本章再加入三个问题：工作何时到达，哪些步骤必须等待，什么结果才算任务完成。由此依次建立排队、状态驻留时间、关键路径和成功任务成本的模型，再综合计算训练和长期服务的成本。
