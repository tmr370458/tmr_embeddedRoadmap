---
title: "第 7 章 数据中心网络"
description: "上一章把矩阵、层和专家分给不同的卡，并按通信代价选择实例规模。现在模型和总卡数都不变，只把一"
type: index
stage: 3
level: 3
tags: [AI Infra, 知识库, 深入理解 AI Infra, 第7章]
chapter: 7
---

# 第 7 章 数据中心网络

> 本章共 7 节，覆盖原书第 7 章正文、图示和练习。

<div class="book-chapter-label">本章目录</div>

<div class="book-section-grid"><a class="entry-card" href="./s01"><span class="entry-num">01</span><span class="entry-title">7.1 从超节点走向集群</span></a><a class="entry-card" href="./s02"><span class="entry-num">02</span><span class="entry-title">7.2 跨节点流量与物理路径</span></a><a class="entry-card" href="./s03"><span class="entry-num">03</span><span class="entry-title">7.3 远程访问的路径与并发</span></a><a class="entry-card" href="./s04"><span class="entry-num">04</span><span class="entry-title">7.4 数据交接、顺序与状态管理</span></a><a class="entry-card" href="./s05"><span class="entry-num">05</span><span class="entry-title">7.5 共享网络中的拥塞与可靠性</span></a><a class="entry-card" href="./s06"><span class="entry-num">06</span><span class="entry-title">7.6 从通信改进到任务完成</span></a><a class="entry-card" href="./s07"><span class="entry-num">07</span><span class="entry-title">本章小结</span></a></div>

上一章把矩阵、层和专家分给不同的卡，并按通信代价选择实例规模。现在模型和总卡数都不变，只把一部分卡移到另一个超节点：原来的切分还合适吗？原本走节点内高速互联的部分和，可能要改走InfiniBand 或RoCE；同一次同步因此占用不同的带宽、队列和故障域。要重新算的是切分的放置和执行代价，不是重新学一套并行概念。

模型分到多台服务器之后，训练要继续推进，第一项共同工作就是汇合各副本的梯度。多个数据并行副本处理不同样本后，要汇合梯度，再按同一批样本更新参数。先在超节点内合并各副本的梯度，再跨节点交换，与第5 章先在局部累加部分和、减少外部搬移的做法相同。局部合并本身也需要时间，只有节省的远端传输和等待多于这些时间，这样安排才划算。通用数据中心网络承载大量相互独立的数据流，拥塞带来的延迟分摊在各条流上；同步归约却要所有卡等待同一批数据，每一轮何时结束取决于最慢的那次传输（第7.2.1 节）。

本章沿着数据离开一台服务器的路径，研究分到多台服务器上的卡如何共同完成工作。全章围绕两台服务器、每台八张卡展开：先决定梯度如何跨服务器归约，再讨论如何连续提交和处理通信请求，随后说明数据何时可读、缓冲区何时可复用，以及如何处理共享网络中的拥塞，最后把这套分析推广到固定1024 卡的训练任务，比较不同超节点大小下的通信分层、吞吐与恢复成本。本章还会比较低并发推理中的小数据量传输，说明同一个网络在不同负载下应当优先优化什么。

全章使用三种分析模型。<strong>流量与资源模型</strong>计算数据经过各条链路和接口时需要的时间，找出瓶颈；<strong>并发与</strong><strong>吞吐模型</strong>解释充分利用带宽需要同时处理多少请求；<strong>依赖与关键路径模型</strong>用来判断哪些操作可以同时执行，以及缩短哪项操作能够减少总耗时。书中的几个设计案例来自笔者参与的工作：KV-Direct 让可编程网卡直接处理键值存储请求；1Pipe 用网络提供全局操作顺序，简化分布式程序的协作；UB 提供统一的设备互联。笔者参与这些研究和设计时，一直在思考三个问题：如何减少数据搬移，如何在等待一次操作时执行其他工作，如何在简化编程的同时不让系统停摆。

本章用GB/s 表示十进制带宽，用KiB、MiB、GiB 表示二进制容量，1 GiB = 230 bytes。
