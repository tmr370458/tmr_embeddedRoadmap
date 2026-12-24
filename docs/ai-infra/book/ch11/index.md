---
title: "第 11 章 资源调度与运行环境"
description: "代码修复服务收到用户提交的问题后，先让模型生成修改，再让工具改文件、执行测试，把测试结果交回模"
type: index
stage: 3
level: 3
tags: [AI Infra, 知识库, 深入理解 AI Infra, 第11章]
chapter: 11
---

# 第 11 章 资源调度与运行环境

> 本章共 7 节，覆盖原书第 11 章正文、图示和练习。

<div class="book-chapter-label">本章目录</div>

<div class="book-section-grid"><a class="entry-card" href="./s01"><span class="entry-num">01</span><span class="entry-title">11.1 根据任务执行过程计算资源需求</span></a><a class="entry-card" href="./s02"><span class="entry-num">02</span><span class="entry-title">11.2 运行环境的创建、保留与释放</span></a><a class="entry-card" href="./s03"><span class="entry-num">03</span><span class="entry-title">11.3 共享资源池的分配与调度</span></a><a class="entry-card" href="./s04"><span class="entry-num">04</span><span class="entry-title">11.4 模型服务的选择与调用成本</span></a><a class="entry-card" href="./s05"><span class="entry-num">05</span><span class="entry-title">11.5 完整任务的恢复、成本计算与扩容</span></a><a class="entry-card" href="./s06"><span class="entry-num">06</span><span class="entry-title">练习与实验</span></a><a class="entry-card" href="./s07"><span class="entry-num">07</span><span class="entry-title">本章小结</span></a></div>

代码修复服务收到用户提交的问题后，先让模型生成修改，再让工具改文件、执行测试，把测试结果交回模型，继续下一轮，直到得到通过测试的补丁。这项需要交付最终结果的工作称为<strong>任务</strong>；一次模型请求或一次工具执行只是其中的一个步骤。

<strong>控制器</strong>保存任务记录并决定下一步调用什么，<strong>执行器</strong>实际运行工具，<strong>运行环境</strong>承载工具所需的文件、进程和内存。模型调用使用推理服务，工具执行使用CPU，环境中的进程和缓存占用内存。沿着每次调用、返回和等待的过程，可以分别算出这些资源何时被占用、占用多久。

前两章讨论了推理和训练服务的构建。本章研究如何把模型服务、工具环境和共享资源组织成任务运行系统，从一道平台设计题出发，逐步讨论何时创建和释放环境、如何安排任务、如何选择模型，以及如何从失败中恢复。

Agent 与RL 的工具同样在容器和虚拟机中执行，但承载它们的平台不能照搬通用云平台的设计，原因有三。其一，云平台的请求来自大量相互独立的租户，统计复用可以削平峰谷；一个RL 作业却会同时申请上万个沙箱。其二，通用容器按各自的节奏运行；沙箱大部分时间在等待模型生成，节奏由GPU 一侧决定，平台首先要避免昂贵的加速器空等。其三，沙箱中的程序由正在训练的模型生成，训练会促使模型寻找环境中的漏洞，隔离设计必须考虑这类行为。这三点依次在第11.3.2、11.1.2 和11.2.1 节展开。

<strong>贯穿设计题：代码修复平台的资源容量、完成期限与任务成本。</strong>本章将围绕以下条件展开讨论。任务均匀到达，每0.1 秒一项；每项执行三轮，每轮先调用模型，再运行工具。工具使用一个CPU 核，执行1 秒，包含读取文件、执行测试、保存结果和清理工作状态。工作目录与工具结果存放在持久存储中，工具进程可以在轮间重建。

<figure class="book-table" id="table-p458-531"><img src="/ai-infra-book/table-row-458-0531.png" alt="表格 p458-531" loading="lazy"></figure>

<figure class="book-table" id="table-p458-532"><img src="/ai-infra-book/table-row-458-0532.png" alt="表格 p458-532" loading="lazy"></figure>

每个token 的时间取自本书对这一部署的服务估算，已计入分摊到每个token 的输入处理与上下文重建。

m5d.metal 是Firecracker（亚马逊开源的轻量虚拟机监控器）论文评测microVM 时使用的主机，1 vCPU、2 GiB 是E2B（面向工具执行的环境平台）计价页列出的沙箱规格之一。

先考察一种简单的方案：任务开始时，从预先准备好的环境池中分配一个环境，直到任务结束才释放；清理工作状态后，该环境可以交给下一项任务。后文依次考虑环境创建开销、请求突发、模型选择和失败恢复，在同一组任务条件下比较各方案的资源需求。1
