---
title: "第 1 章 初识AI Infra"
description: "前言介绍了本书的写作缘起、章节安排和阅读方法。本章起沿着模型的执行过程，认识支撑这一过程的系"
type: index
stage: 3
level: 3
tags: [AI Infra, 知识库, 深入理解 AI Infra, 第1章]
chapter: 1
---

# 第 1 章 初识AI Infra

> 本章共 7 节，覆盖原书第 1 章正文、图示和练习。

<div class="book-chapter-label">本章目录</div>

<div class="book-section-grid"><a class="entry-card" href="./s01"><span class="entry-num">01</span><span class="entry-title">1.1 AI Infra 为什么重要</span></a><a class="entry-card" href="./s02"><span class="entry-num">02</span><span class="entry-title">1.2 系统设计的关键数字</span></a><a class="entry-card" href="./s03"><span class="entry-num">03</span><span class="entry-title">1.3 用几个数字估算一次模型执行</span></a><a class="entry-card" href="./s04"><span class="entry-num">04</span><span class="entry-title">1.4 需求如何推动架构设计</span></a><a class="entry-card" href="./s05"><span class="entry-num">05</span><span class="entry-title">谬误与陷阱</span></a><a class="entry-card" href="./s06"><span class="entry-num">06</span><span class="entry-title">本章数字速查</span></a><a class="entry-card" href="./s07"><span class="entry-num">07</span><span class="entry-title">本章小结</span></a></div>

前言介绍了本书的写作缘起、章节安排和阅读方法。本章起沿着模型的执行过程，认识支撑这一过程的系统。<strong>AI Infra</strong> 是支撑AI 训练和推理的基础设施，包括计算设备、存储与互联，以及组织这些资源的软件。训练通过样本调整模型参数；推理使用训练得到的参数处理输入、产生输出。

本章先说明应用如何通过代码、模型与上下文共同表达任务，再沿一次请求的处理过程认识系统，用容量、算力和带宽回答具体的设计问题：数据能否放下，回答要等多久，增加加速器或改变数据表示能带来多少收益。

最后回顾几个真实架构的形成过程，说明需求如何推动系统设计。
