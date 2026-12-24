---
layout: home

hero:
  name: AI Infra 知识库
  text: 从数量级估算到系统设计
  tagline: 把《深入理解 AI Infra：量化分析与系统设计》的 12 章正文、图示、公式与练习，组织成可搜索、可跳读的在线知识库。
  image:
    src: /hero-infra.svg
    alt: AI Infra 加速器、显存与互联示意
  actions:
    - theme: brand
      text: 进入知识库
      link: /ai-infra/book/
    - theme: alt
      text: 先读前言
      link: /ai-infra/book/preface/
    - theme: alt
      text: 查关键数字
      link: /ai-infra/book/ch01/s02

features:
  - title: 从约束推导设计
    details: 不背零散结论，沿着容量、算力、带宽与依赖关系，把“为什么快、为什么放不下”推导到硬件极限。
  - title: 12 章完整骨架
    details: 模型与负载 → 芯片与系统 → 推理与训练系统，原书 100 节逐节整理，保留跨章引用和阅读顺序。
  - title: 原书图示与公式
    details: 图示、表格和显示公式从原书高清提取，正文重新排版；练习与“谬误与陷阱”按章节保留。
  - title: 为查阅而设计
    details: 本地全文搜索、悬浮章节目录、深色模式和三套角色阅读路径，适合从具体问题反向进入。
---

## 三部分知识骨架

<div class="entry-grid book-part-grid">
  <a class="entry-card" href="ai-infra/book/ch01/">
    <span class="entry-num">PART 01 · CH 01–03</span>
    <span class="entry-title">模型与负载</span>
    <span class="entry-desc">先建立纸笔估算方法：参数量、KV 状态、计算量、请求到达、Agent 往返和训练预算分别怎样变成资源需求。</span>
  </a>
  <a class="entry-card" href="ai-infra/book/ch04/">
    <span class="entry-num">PART 02 · CH 04–07</span>
    <span class="entry-title">芯片与系统</span>
    <span class="entry-desc">从计算单元、存储层次、数据搬移到超节点与数据中心网络，追踪数据究竟在哪里、搬了多少次、谁必须等。</span>
  </a>
  <a class="entry-card" href="ai-infra/book/ch08/">
    <span class="entry-num">PART 03 · CH 08–12</span>
    <span class="entry-title">推理与训练系统</span>
    <span class="entry-desc">把芯片能力组织成服务：批处理与 KV 缓存、分布式推理、训练恢复、资源调度以及端边云部署。</span>
  </a>
</div>

<script setup>
import { withBase } from 'vitepress'
import { aiInfraBook } from './.vitepress/data/ai-infra-book.mts'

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
const sectionCount = chapters.reduce((total, chapter) => total + chapter.sections.length, 0)
</script>

## 12 章知识地图

<div class="book-home-intro">
  <span>原书 {{ chapters.length }} 章</span>
  <span>{{ sectionCount }} 个章节页面</span>
  <span>{{ aiInfraBook.author }} 著 · v1.0</span>
</div>

<div class="book-chapter-grid">
  <a v-for="chapter in chapters" :key="chapter.number" class="book-chapter-card" :href="withBase(chapter.link)">
    <span class="book-chapter-part">{{ partNames[chapter.number] }}</span>
    <span class="book-chapter-number">{{ String(chapter.number).padStart(2, '0') }}</span>
    <span class="book-chapter-title">{{ chapter.title }}</span>
    <span class="book-chapter-count">{{ chapter.sections.length }} 节 →</span>
  </a>
</div>

## 按角色开始阅读

<div class="entry-grid reading-path-grid" id="reading-paths">
  <a class="entry-card" href="ai-infra/book/ch01/s02">
    <span class="entry-num">PATH A</span>
    <span class="entry-title">先建立数量级直觉</span>
    <span class="entry-desc">关键数字 → 单次执行估算 → 模型资源账本 → 负载与排队。适合刚进入 AI Infra 的开发者。</span>
  </a>
  <a class="entry-card" href="ai-infra/book/ch08/">
    <span class="entry-num">PATH B</span>
    <span class="entry-title">求解在线推理服务</span>
    <span class="entry-desc">批处理与调度 → KV 缓存 → 压缩与推测解码 → Prefill–Decode 分离 → KV 路由与扩缩容。</span>
  </a>
  <a class="entry-card" href="ai-infra/book/ch04/">
    <span class="entry-num">PATH C</span>
    <span class="entry-title">追踪芯片与互联瓶颈</span>
    <span class="entry-desc">计算单元与存储 → 算子运行时 → 六种并行 → 集合通信 → 超节点 → 数据中心网络与拥塞。</span>
  </a>
  <a class="entry-card" href="ai-infra/book/ch10/">
    <span class="entry-num">PATH D</span>
    <span class="entry-title">设计训练与任务系统</span>
    <span class="entry-desc">训练状态与重计算 → 流水调度 → checkpoint 与故障恢复 → RL → 资源池、运行环境与端边云。</span>
  </a>
</div>

## 怎么用这套知识库

<div class="book-usage-grid">
  <div class="book-usage-item">
    <span class="book-usage-key">搜索</span>
    <p>按 <kbd>Ctrl</kbd> / <kbd>⌘</kbd> + <kbd>K</kbd> 搜索术语、图题或章节标题。遇到 KV、MFU、Prefill、checkpoint 等概念时，从搜索框直接跳进上下文。</p>
  </div>
  <div class="book-usage-item">
    <span class="book-usage-key">估算</span>
    <p>先看数字，再下结论。每章保留原书算例与练习；读公式前，先写下数据量、处理能力和必须等待的步骤。</p>
  </div>
  <div class="book-usage-item">
    <span class="book-usage-key">追踪</span>
    <p>同一个模型会跨章出现。页面的章节目录与前后页导航保留了“模型—芯片—网络—服务”的阅读顺序。</p>
  </div>
  <div class="book-usage-item">
    <span class="book-usage-key">核对</span>
    <p>本书采用作者设定的固定条件、公式和模型配置。实际做方案时，替换成自己的硬件、上下文长度和到达率再计算。</p>
  </div>
</div>

## 原书与配套资料

::: info 来源说明
本知识库基于李博杰《深入理解 AI Infra：量化分析与系统设计》v1.0（2026-10-01）整理，正文、图示、公式、表格与练习的著作权归原作者所有，仅用于学习、检索与阅读。原书前言提供的配套仓库为 [bojieli/ai-infra-book](https://github.com/bojieli/ai-infra-book)，包含实验、量化计算、论文资料与硬件参数表。
:::

::: tip 旧版内容
仓库中原有的嵌入式学习路线、竞赛专题与 AI Infra 补充讲义仍然保留，可从顶部 [嵌入式旧站](roadmap/) 或 [补充讲义](ai-infra/) 进入；它们不属于本知识库正文。
:::
