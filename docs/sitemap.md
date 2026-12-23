---
title: 全站页面索引
description: "按入门、主线、AI Infra、资源库、电赛五个分区列出全部页面，一页看清站点结构与每页主题。"
type: index
tags: [索引, 导航]
---

# 全站页面索引

这个站现在有几十页，左侧导航只覆盖主线。这一页自动读取所有页面的 `title` 与 `description`，按分区聚在一起，用来快速判断「这个站在讲什么」「某个知识点在哪一页」。

页面数据来自构建时的 `createContentLoader`，新增页面只要带标题就会被自动收录，不需要手动维护。

<script setup>
import { data } from './.vitepress/data/all-pages.data.mts'
import { computed, ref } from 'vue'

const SECTION_LABELS = {
  start: '入门与索引',
  roadmap: '主线路线图',
  'ai-infra': 'AI Infra',
  resources: '资源库',
  contest: '电赛控制类专题',
}

const keyword = ref('')

const sections = computed(() => {
  const order = ['start', 'roadmap', 'ai-infra', 'resources', 'contest']
  const map = new Map()
  for (const p of data) {
    if (!map.has(p.section)) map.set(p.section, [])
    map.get(p.section).push(p)
  }
  return order
    .filter((key) => map.has(key))
    .map((key) => [key, map.get(key)])
})

const filtered = computed(() => {
  const q = keyword.value.trim().toLowerCase()
  if (!q) return sections.value
  return sections.value
    .map(([key, items]) => [
      key,
      items.filter(
        (p) =>
          p.title.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q) ||
          p.tags.some((t) => t.toLowerCase().includes(q))
      ),
    ])
    .filter(([, items]) => items.length)
})

const total = computed(() => data.length)
</script>

<div class="sitemap-bar">
  <input v-model="keyword" type="search" placeholder="按标题、摘要或标签过滤…" />
  <span class="count">{{ total }} 页</span>
</div>

<div v-for="[key, items] in filtered" :key="key" class="sitemap-group">
  <h2>{{ SECTION_LABELS[key] || key }} <span class="badge">{{ items.length }}</span></h2>
  <ul>
    <li v-for="p in items" :key="p.url">
      <a :href="p.url">{{ p.title }}</a>
      <span v-if="p.stage !== undefined" class="meta">阶段 {{ p.stage }}</span>
      <span v-if="p.type" class="meta">{{ p.type }}</span>
      <p v-if="p.description">{{ p.description }}</p>
    </li>
  </ul>
</div>

<p v-if="!filtered.length" class="empty">没有匹配的页面，换个关键词试试。</p>

<style>
.sitemap-bar {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 20px 0 8px;
}
.sitemap-bar input {
  flex: 1;
  max-width: 360px;
  padding: 7px 12px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 8px;
  background: var(--vp-c-bg-soft);
  color: var(--vp-c-text-1);
  font-size: 13px;
}
.sitemap-bar .count {
  font-size: 13px;
  color: var(--vp-c-text-3);
  font-variant-numeric: tabular-nums;
}
.sitemap-group h2 {
  margin-top: 32px;
  border-top: none;
  padding-top: 0;
}
.sitemap-group .badge {
  margin-left: 6px;
  padding: 1px 8px;
  border-radius: 999px;
  background: var(--vp-c-bg-soft);
  font-size: 12px;
  font-weight: 500;
  color: var(--vp-c-text-3);
  vertical-align: middle;
}
.sitemap-group ul {
  list-style: none;
  padding-left: 0;
}
.sitemap-group li {
  padding: 10px 0;
  border-bottom: 1px solid var(--vp-c-divider);
}
.sitemap-group li a {
  font-weight: 500;
}
.sitemap-group .meta {
  margin-left: 8px;
  font-size: 12px;
  color: var(--vp-c-text-3);
}
.sitemap-group li p {
  margin: 4px 0 0;
  font-size: 13px;
  line-height: 1.6;
  color: var(--vp-c-text-2);
}
.sitemap-group .empty {
  padding: 24px 0;
  color: var(--vp-c-text-3);
}
</style>

## 这份索引怎么用

**第一次来**，先看「入门与索引」里的四页，搞清这套资料做什么、不做什么，再决定从哪条线开始。

**准备比赛**，直接跳到「电赛控制类专题」，按真题库 → 案例库 → 代码模块库的顺序读，遇到不会的模块再回主线补原理。

**查具体问题**，按 `Ctrl / Cmd + K` 打开搜索，或者在上面输入框里过滤标题与标签。

## 索引的维护方式

- 每个页面必须有 `title`，否则不会出现在这一页。
- 有 `description` 的页面会显示摘要，没有的只显示标题。
- `stage` 会显示成「阶段 N」，方便判断难度顺序。
- 新增分区时，需要同步更新 `all-pages.data.mts` 里的 `SECTION_LABELS`。
