---
title: "知识库导览"
description: "《深入理解 AI Infra：量化分析与系统设计》全书导览：12 章知识地图、三部分结构、四条角色阅读路径与检索方法。"
type: index
stage: 3
level: 3
tags: [AI Infra, 知识库, 学习路径, 系统设计]
---

# 知识库导览

<div class="book-landing-meta">
  <span><b>12</b> 章</span>
  <span><b>100</b> 节</span>
  <span><b>536</b> 页原稿</span>
  <span><b>v1.0</b> 2026-10-01</span>
</div>

> 本书的主线是**从约束推导设计**：先问要完成多少计算、读写多少数据和谁必须等待，再决定模型怎样分工、状态放在哪里、执行如何组织。知识库按这条主线把每章做成独立页面，同时保留原书图示、公式、练习与跨章脉络。

<div class="book-landing-actions">
  <a class="book-primary-action" href="preface/">从前言开始</a>
  <a class="book-secondary-action" href="ch01/s02">直接查关键数字</a>
  <a class="book-secondary-action" href="ch01/s03">看一次执行估算</a>
</div>

## 四条阅读路径

<div class="entry-grid book-path-grid">
  <a class="entry-card" href="preface/">
    <span class="entry-num">PATH 01 · 全书起点</span>
    <span class="entry-title">先建立共同语言</span>
    <span class="entry-desc">前言 → 第 1 章 1.1–1.3。先理解编程抽象怎样上移到模型上下文，再用容量、算力、带宽和延迟估算一次执行。</span>
  </a>
  <a class="entry-card" href="ch08/">
    <span class="entry-num">PATH 02 · 推理服务</span>
    <span class="entry-title">从请求到在线服务</span>
    <span class="entry-desc">第 3 章负载 → 第 8 章推理优化 → 第 9 章分布式推理 → 第 11 章调度与成本。重点看 KV、批处理、Prefill/Decode 与路由。</span>
  </a>
  <a class="entry-card" href="ch04/">
    <span class="entry-num">PATH 03 · 系统与网络</span>
    <span class="entry-title">追踪数据搬移</span>
    <span class="entry-desc">第 4 章芯片 → 第 5 章算子与运行时 → 第 6 章超节点 → 第 7 章网络。围绕“搬什么、搬多少、搬几次、经过哪里、谁必须等”。</span>
  </a>
  <a class="entry-card" href="ch10/">
    <span class="entry-num">PATH 04 · 训练与任务</span>
    <span class="entry-title">把系统组织成任务</span>
    <span class="entry-desc">第 10 章训练系统 → 第 11 章资源调度与运行环境 → 第 12 章端边云协同。把容量、通信、恢复与成本放回完整期限。</span>
  </a>
</div>

## 全书目录

<script setup>
import { withBase } from 'vitepress'
import { aiInfraBook } from '../../.vitepress/data/ai-infra-book.mts'

const partNames = {
  1: '第一部分 · 模型与负载',
  2: '第一部分 · 模型与负载',
  3: '第一部分 · 模型与负载',
  4: '第二部分 · 芯片与系统',
  5: '第二部分 · 芯片与系统',
  6: '第二部分 · 芯片与系统',
  7: '第二部分 · 芯片与系统',
  8: '第三部分 · 推理与训练系统',
  9: '第三部分 · 推理与训练系统',
  10: '第三部分 · 推理与训练系统',
  11: '第三部分 · 推理与训练系统',
  12: '第三部分 · 推理与训练系统',
}
const chapters = aiInfraBook.chapters
</script>

<div class="book-toc">
  <div class="book-toc-preface">
    <a :href="withBase(aiInfraBook.preface.link)">
      <span>00</span>
      <b>{{ aiInfraBook.preface.title }}</b>
      <small>写作缘起 · 全书结构 · 如何阅读 · 前置知识</small>
    </a>
  </div>
  <section v-for="chapter in chapters" :key="chapter.number" class="book-toc-chapter">
    <a class="book-toc-heading" :href="withBase(chapter.link)">
      <span class="book-toc-num">{{ String(chapter.number).padStart(2, '0') }}</span>
      <span class="book-toc-title">
        <small>{{ partNames[chapter.number] }}</small>
        <b>第 {{ chapter.number }} 章 · {{ chapter.title }}</b>
      </span>
      <span class="book-toc-arrow">进入本章 →</span>
    </a>
    <div class="book-toc-sections">
      <a v-for="section in chapter.sections" :key="section.link" :href="withBase(section.link)">
        {{ section.title }}
      </a>
    </div>
  </section>
</div>

## 建议怎么读

### 第一次读：按部分顺序

先把第 1–3 章读成一套估算工具，再看第 4–7 章怎样提供计算、存储、通信与等待，最后进入第 8–12 章的完整服务与训练系统。每遇到新条件，就回到前面的估算检查：新增了什么容量、计算或依赖？

### 从问题进入：先定位章，再补前置

- **“模型为什么放不下？”** 从 [2.6 整个模型的资源需求与比较](./ch02/s06) 进入，再补 [1.2 关键数字](./ch01/s02)。
- **“在线推理为什么慢？”** 从 [8.1 请求的执行过程](./ch08/s01) 和 [8.2 批处理与调度](./ch08/s02) 进入，再回看 [2.3 上下文状态](./ch02/s03)。
- **“多卡为什么还要通信？”** 从 [6.2 六种并行方式](./ch06/s02) 进入，再用 [6.4 集合通信](./ch06/s04) 与 [7.1 集群](./ch07/s01) 展开。
- **“训练为什么经常重算？”** 从 [10.2 分片、重计算与卸载](./ch10/s02) 进入，再接 [10.4 checkpoint 与故障恢复](./ch10/s04)。

### 做方案：先写约束，再翻公式

读每个算例时，把原书的模型、硬件、上下文长度、批次与到达率换掉，重新算一遍。知识库保留公式原貌，是为了让量纲、上下标和分母不被转写破坏；真正需要带走的是公式背后的容量、吞吐、带宽和关键路径关系。

## 内容与来源

::: info 原书
李博杰：《深入理解 AI Infra：量化分析与系统设计》，v1.0，2026-10-01。正文按原书章、节结构整理；图示、表格和显示公式以高清图片嵌入，页面可全文搜索。  
原书配套仓库：[bojieli/ai-infra-book](https://github.com/bojieli/ai-infra-book)。
:::

::: warning 使用边界
本知识库用于学习、检索和阅读，原书内容版权归作者所有。实际硬件与模型规格会变化，请以方案实施时的官方资料为准，并按书中方法替换条件复算。
:::
