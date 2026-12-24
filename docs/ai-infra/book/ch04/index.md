---
title: "第 4 章 加速器架构"
description: "一段计算用时100 μs，其中矩阵乘法占60 μs，其余工作占40 μs。把矩阵单元的速度提高一倍，总时间降"
type: index
stage: 3
level: 3
tags: [AI Infra, 知识库, 深入理解 AI Infra, 第4章]
chapter: 4
---

# 第 4 章 加速器架构

> 本章共 9 节，覆盖原书第 4 章正文、图示和练习。

<div class="book-chapter-label">本章目录</div>

<div class="book-section-grid"><a class="entry-card" href="./s01"><span class="entry-num">01</span><span class="entry-title">4.1 从模型计算认识加速器</span></a><a class="entry-card" href="./s02"><span class="entry-num">02</span><span class="entry-title">4.2 计算单元</span></a><a class="entry-card" href="./s03"><span class="entry-num">03</span><span class="entry-title">4.3 存储层次</span></a><a class="entry-card" href="./s04"><span class="entry-num">04</span><span class="entry-title">4.4 数据搬移</span></a><a class="entry-card" href="./s05"><span class="entry-num">05</span><span class="entry-title">4.5 多芯片封装与互联</span></a><a class="entry-card" href="./s06"><span class="entry-num">06</span><span class="entry-title">4.6 模型需求如何推动架构演进</span></a><a class="entry-card" href="./s07"><span class="entry-num">07</span><span class="entry-title">4.7 专用架构</span></a><a class="entry-card" href="./s08"><span class="entry-num">08</span><span class="entry-title">4.8 根据架构分析性能、选择加速器</span></a><a class="entry-card" href="./s09"><span class="entry-num">09</span><span class="entry-title">本章小结</span></a></div>

一段计算用时100 μs，其中矩阵乘法占60 μs，其余工作占40 μs。把矩阵单元的速度提高一倍，总时间降为70 μs，加速比约为1.4。若矩阵乘法只占10 μs，同样的改动只能把总时间降到95 μs。增加的计算能力相同，收益却相差悬殊。通用处理器把芯片面积分配给各类指令；神经网络的执行时间主要花在矩阵运算上以后，这种分配就不再合算，专用矩阵单元应运而生。架构设计要解决的，正是在芯片面积、功耗和存储容量的限制下，选择能最大限度缩短执行时间的方案。

第2、3 章介绍了模型计算和不同阶段的负载。本章先用Qwen3-8B 的查询投影计算运算次数和访问量，再把分析扩展到注意力和前馈网络。矩阵乘法说明操作数如何复用，QK、Softmax、PV 则说明矩阵结果如何交给向量单元处理，再返回矩阵单元。由此可以看清，计算速度、片上存储和单元之间的交接为何需要一起设计。

本章采用同一套分析方法比较GPU、昇腾和Apple：先列出计算和数据依赖，再把工作分配给硬件单元，计算各级接口的流量，最后用执行时间线检查等待与重叠。架构取舍也沿这条线展开：把常见计算和数据路径交给专用硬件，可以减少指令和搬移开销；软件则需要安排分块、布局、缓冲和同步，使程序充分利用这些路径。第5 章进一步说明编译器和算子开发者如何完成这些安排。

处理器和存储器之间的关系，可以想象成一座大楼里的厕所。所有厕所都集中在一楼，容量集中却会带来距离和拥堵；每层都设置厕所，访问更近，却要占用更多面积和维护成本。计算机体系结构通过寄存器、缓存、片上缓冲、显存和互联，把高频数据放到更靠近计算单元的位置。CPU 主要依靠硬件缓存和乱序执行隐藏访问延迟；GPU 和AI 加速器则进一步使用共享内存、矩阵单元、搬移引擎和显式流水安排数据复用。

这条演进路线并没有取消存储与计算的分工，而是在缩短数据路径、增加局部复用，并把更多搬移决策交给硬件、编译器和运行时。Transformer 同时包含高复用的矩阵乘、低批量的矩阵—向量乘、增长中的KV 状态和动态的专家路由，因此计算单元、存储层次和互联必须共同设计。本章后面的每个部件，都要回答三个问题：数据离计算单元多远，能够复用多少次，下一步何时可以读取。
