---
title: "第 9 章 分布式推理"
description: "第8 章讨论了如何用批处理、请求调度、缓存和推测解码，提高一组给定计算资源的推理效率。这些方法"
type: index
stage: 3
level: 3
tags: [AI Infra, 知识库, 深入理解 AI Infra, 第9章]
chapter: 9
---

# 第 9 章 分布式推理

> 本章共 9 节，覆盖原书第 9 章正文、图示和练习。

<div class="book-chapter-label">本章目录</div>

<div class="book-section-grid"><a class="entry-card" href="./s01"><span class="entry-num">01</span><span class="entry-title">9.1 计算与状态的分布方式</span></a><a class="entry-card" href="./s02"><span class="entry-num">02</span><span class="entry-title">9.2 Prefill–Decode 分离与资源配比</span></a><a class="entry-card" href="./s03"><span class="entry-num">03</span><span class="entry-title">9.3 Attention–FFN 分离与异构执行</span></a><a class="entry-card" href="./s04"><span class="entry-num">04</span><span class="entry-title">9.4 专家放置、复制与负载均衡</span></a><a class="entry-card" href="./s05"><span class="entry-num">05</span><span class="entry-title">9.5 KV 的分布、共享与请求路由</span></a><a class="entry-card" href="./s06"><span class="entry-num">06</span><span class="entry-title">9.6 服务启动、扩缩容与故障恢复</span></a><a class="entry-card" href="./s07"><span class="entry-num">07</span><span class="entry-title">9.7 部署方案的综合比较</span></a><a class="entry-card" href="./s08"><span class="entry-num">08</span><span class="entry-title">练习</span></a><a class="entry-card" href="./s09"><span class="entry-num">09</span><span class="entry-title">本章小结</span></a></div>

第8 章讨论了如何用批处理、请求调度、缓存和推测解码，提高一组给定计算资源的推理效率。这些方法既适用于单卡，也适用于多卡协同执行的实例。本章进一步研究计算与状态放在哪里：不同计算资源分别承担哪些阶段和算子，权重与KV 如何分布，执行位置之间如何传输数据、分配工作并处理故障。上下文变长以后，状态可能比权重还大：在第9.2.3 节的算例中，batch size 为32 时KV 共占43.5 GB，约为Qwen3-8B 权重的2.7 倍。因此，状态放在哪里、如何交接，与计算如何分工同样重要。

本章用<strong>P</strong> 表示prefill 阶段，用<strong>D</strong> 表示decode 阶段。<strong>PD 分离</strong>把这两个阶段交给不同资源。<strong>AF 分离</strong>把每层的注意力与前馈网络（包括专家网络）交给不同资源。

围绕计算与状态的放置，本章考察四种基本的组织方式。增加完整副本，可以让不同资源组分别处理请求。

将prefill 与decode 分开，可以为两个阶段分别配置计算资源；将注意力与专家计算分开，可以利用不同计算资源的计算和存储能力；共享KV 则让请求使用其他执行位置留下的状态。这些组织方式可能出现在一个推理实例内部，也可能连接多个独立调度的服务池。

本章的设计问题是：一台服务器装有四张A100 80GB SXM，另一台装有四张H20 SXM5 96GB，这八张卡如何处理每秒到达的3.5 个请求？每个请求输入8192 个token、输出1025 个token，属于带推理过程的请求：模型先生成较长的思考内容，再给出回答。模型采用Qwen3-8B，权重和KV 都使用每元素2 字节的BF16 格式。每张卡都能容纳完整模型，因此一张卡就是一个执行单元（worker）。两台服务器之间没有NVLink，只能经RDMA 网卡通信。后文依次决定计算如何分工、上下文在哪里交接、缓存何时值得保留，以及启动后的积压多久能够消退。第9.7 节将综合这些结果，为这组资源确定部署方案。作为对照，第9.2 节还会分析八张A100组成的同构集群。

贯穿第9.3、9.4 节的另一个算例采用Qwen3-235B-A22B，研究专家权重放在哪里。同样是512 次专家分派，分派结果不同时，可能需要读取许多专家的权重，也可能反复使用少数热点专家的权重。据此判断专家计算应放在CPU 还是GPU 上，再考察热点集中到一张卡后，为什么需要专家副本。两个算例采用相同的分析方法：先确定每个请求需要的工作和状态，再估算各类处理器完成这些工作、存储系统提供所需数据的速度。
