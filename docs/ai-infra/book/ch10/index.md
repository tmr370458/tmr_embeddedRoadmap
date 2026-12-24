---
title: "第 10 章 训练系统"
description: "一个模型能够在单张加速卡上生成文本，是否意味着它也能在这张卡上训练？"
type: index
stage: 3
level: 3
tags: [AI Infra, 知识库, 深入理解 AI Infra, 第10章]
chapter: 10
---

# 第 10 章 训练系统

> 本章共 9 节，覆盖原书第 10 章正文、图示和练习。

<div class="book-chapter-label">本章目录</div>

<div class="book-section-grid"><a class="entry-card" href="./s01"><span class="entry-num">01</span><span class="entry-title">10.1 根据训练任务估算容量与时间需求</span></a><a class="entry-card" href="./s02"><span class="entry-num">02</span><span class="entry-title">10.2 训练状态的分片、重计算与卸载</span></a><a class="entry-card" href="./s03"><span class="entry-num">03</span><span class="entry-title">10.3 训练步的流水调度与通信重叠</span></a><a class="entry-card" href="./s04"><span class="entry-num">04</span><span class="entry-title">10.4 数据输入、checkpoint 与故障恢复</span></a><a class="entry-card" href="./s05"><span class="entry-num">05</span><span class="entry-title">10.5 强化学习训练</span></a><a class="entry-card" href="./s06"><span class="entry-num">06</span><span class="entry-title">10.6 从系统方案到完成期限与硬件选择</span></a><a class="entry-card" href="./s07"><span class="entry-num">07</span><span class="entry-title">常见误区</span></a><a class="entry-card" href="./s08"><span class="entry-num">08</span><span class="entry-title">习题与实验</span></a><a class="entry-card" href="./s09"><span class="entry-num">09</span><span class="entry-title">本章小结</span></a></div>

一个模型能够在单张加速卡上生成文本，是否意味着它也能在这张卡上训练？

全参数训练会更新模型的全部可训练权重。Qwen3-8B 的BF16 权重约为16.4 GB，而用混合精度Adam做全参数训练时，系统除模型权重外，还需保存梯度、FP32 主权重，以及优化器跨步保留的梯度历史，合计约为131 GB。这些训练状态占用的空间约为BF16 权重的八倍。

反向传播求导时要读取前向阶段保留的激活；执行期间还需要参数收集和格式转换用的缓冲区。设计训练系统，首先要确定这些张量和缓冲区存放在哪里，以及需要保留多久。

把训练状态分到更多卡上，可以减轻单卡的显存压力，但计算往往要等其他卡传来的数据。把状态移到主机内存，可以腾出显存，却又增加了主机与GPU 之间的传输。训练持续数周时，等待输入、保存checkpoint 和故障后的重复计算也会影响完成时间。卡数达到上千张以后，故障就不再是偶发事件：按每卡约337 天故障一次计，1024 卡的作业平均约7.9 小时中断一次（第10.4.4 节）。理解这些取舍，需要把三个问题连起来：哪些张量和缓冲区需要同时占用显存，哪些操作决定训练步何时结束，故障后能够恢复到哪一步。

训练计算图明确了各类数据的产生和使用时机，为这些设计提供了依据。前向产生的激活在反向时使用，梯度在参数更新前汇集，优化器状态跨步保留。利用这些已知关系，运行时可以提前取回即将使用的参数、重新计算开销较小的激活，并让已就绪梯度的通信与后续反向计算重叠。模型求导、内存管理与加速器调度由此共同决定一步训练的执行方式。

本章围绕一项任务展开：使用Qwen3-8B 处理100B token，完成特定领域的继续训练，期限为30 天。先估算至少需要多少资源，再比较由32 张和48 张RTX 4090 组成的两套方案。比较从显存需求开始，逐步加入计算、通信、数据准备和故障恢复的耗时，最后确定哪套方案能够按期完成。为了讲清各项机制，文中穿插较小的张量和流水线算例。RL 部分则进一步分析生成、验证和学习如何组成反馈循环。

本章的容量数字采用两套单位：GB、TB 表示十进制容量，GiB、MiB 表示二进制容量。
