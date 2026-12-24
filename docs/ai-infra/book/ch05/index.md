---
title: "第 5 章 算子与运行时"
description: "同一份输入，刚用于一个输出，接着又要用于旁边的输出：若仍留在计算单元附近，下一次就可以直接使"
type: index
stage: 3
level: 3
tags: [AI Infra, 知识库, 深入理解 AI Infra, 第5章]
chapter: 5
---

# 第 5 章 算子与运行时

> 本章共 10 节，覆盖原书第 5 章正文、图示和练习。

<div class="book-chapter-label">本章目录</div>

<div class="book-section-grid"><a class="entry-card" href="./s01"><span class="entry-num">01</span><span class="entry-title">5.1 加速器执行过程中的提交、搬移与同步</span></a><a class="entry-card" href="./s02"><span class="entry-num">02</span><span class="entry-title">5.2 单个算子的分块、布局与实际访存</span></a><a class="entry-card" href="./s03"><span class="entry-num">03</span><span class="entry-title">5.3 相邻算子的融合、缓冲与流水执行</span></a><a class="entry-card" href="./s04"><span class="entry-num">04</span><span class="entry-title">5.4 编译器：表达、变换与选择</span></a><a class="entry-card" href="./s05"><span class="entry-num">05</span><span class="entry-title">5.5 运行时：提交、重放与动态形状</span></a><a class="entry-card" href="./s06"><span class="entry-num">06</span><span class="entry-title">5.6 从局部优化到完整请求</span></a><a class="entry-card" href="./s07"><span class="entry-num">07</span><span class="entry-title">常见误区</span></a><a class="entry-card" href="./s08"><span class="entry-num">08</span><span class="entry-title">习题与配套实验</span></a><a class="entry-card" href="./s09"><span class="entry-num">09</span><span class="entry-title">历史与进一步阅读</span></a><a class="entry-card" href="./s10"><span class="entry-num">10</span><span class="entry-title">本章小结</span></a></div>

同一份输入，刚用于一个输出，接着又要用于旁边的输出：若仍留在计算单元附近，下一次就可以直接使用；若已经换走，就要重新搬来。矩阵乘法的程序需要安排这些使用次序，并给输入和部分和留下合适的空间。

仅仅改变一次处理多少输出、先算哪一块，就会改变重复搬移的次数，以及能够同时执行的任务数。

本章的矩阵乘算例需要约103 GFLOPs 的运算，输入、权重和输出总共占128 MiB，一种分块实现的读写量却达到约3 GiB。扩大输出块可以让输入多用几次，把读写量减半，但每个块的局部存储需求也从24 KiB 增至80 KiB。有了这些数字，就能判断减少搬移节省的时间，能否抵消同时执行的块数变少带来的损失。

第4 章介绍了加速器的计算能力、存储容量和数据传输带宽。本章讨论程序如何利用这些资源。算子实现不仅决定执行多少乘加，也决定每份数据在哪里保存、何时搬入、能复用多少次、何时释放，以及相邻算子能否直接交接。以一段FFN 为例，先说明主机如何发起计算、加速器如何完成任务，再分析矩阵乘的循环与分块，以及相邻算子如何共享中间结果。随后讨论编译器和运行时如何实现这些优化，最后计算这些优化能让完整请求节省多少时间。

本章主要使用Qwen3-8B 的FFN 作为算例：隐藏宽度𝐻= 4096，FFN 中间宽度𝐹= 12288。先同时处理𝑀= 1024 个token，将各token 的4096 维特征向量排成输入矩阵X，计算一支投影𝐶= 𝑋𝑊；X、W 和C使用BF16，每个元素占2 bytes，矩阵乘使用FP32 累加。M 表示一次调用处理的token 数，每个token 对应输入矩阵的一行。这些token 可以来自prefill 的一段输入，也可以来自同一批中的多个请求；单请求逐token decode 时，M 为1。1本章围绕三个问题展开：哪些工作在重复执行，哪些数据能够复用，哪些计算或等待决定了总时间。回答这些问题时，程序在加速器上的执行单位是kernel。分析读写量、缓冲容量和kernel 数，可以了解程序做了多少工作；再结合这些工作的执行顺序，才能计算程序需要多长时间。

<figure class="book-table" id="table-p172-192"><img src="/ai-infra-book/table-row-172-0192.png" alt="表格 p172-192" loading="lazy"></figure>

CPU 通常依靠硬件缓存自动发现局部性；加速器kernel 则经常显式选择tile、缓冲槽和循环顺序。二者解决的是同一类问题，但责任边界不同：缓存由硬件动态决定保留内容，片上缓冲由程序决定放什么、放多久以及由谁使用。本章既分析算子内部的tile 搬移和中间结果，也分析主机提交、设备复制和同步事件；前者决定数据复用，后者决定控制路径和结果何时可用。
