---
title: 标签索引
description: "按标签、年份、难度、阶段组合筛选全站电赛页面，快速找到同一题型或同一难度的内容。"
type: index
tags: [标签, 索引]
---

# 标签索引

电赛与路线图页面都在 frontmatter 里标了 `type / tags`，案例还有 `year / difficulty`。这一页自动读取，可以按标签、年份、难度、阶段组合筛选。

<script setup>
import { data } from '../.vitepress/data/contest.data.mts'
import { computed, ref } from 'vue'

const selected = ref('')
const year = ref('')
const difficulty = ref('')
const stage = ref('')

const typeLabels = {
  case: '案例',
  module: '代码模块',
  knowledge: '知识地图',
  drill: '训练题',
  guide: '路线与备赛',
  checklist: '清单',
  reference: '参考',
  index: '索引',
  practice: '实战项目',
}

const tagCount = computed(() => {
  const m = new Map()
  for (const p of data) {
    for (const t of p.tags) m.set(t, (m.get(t) || 0) + 1)
  }
  return [...m.entries()].sort((a, b) => b[1] - a[1])
})

const years = computed(() =>
  [...new Set(data.map((p) => p.year).filter(Boolean))].sort((a, b) => b - a)
)

const stages = computed(() =>
  [...new Set(data.map((p) => p.stage).filter((v) => v !== undefined))].sort((a, b) => a - b)
)

const rows = computed(() =>
  data.filter((p) => {
    if (selected.value && !p.tags.includes(selected.value)) return false
    if (year.value && p.year !== Number(year.value)) return false
    if (difficulty.value && p.difficulty !== Number(difficulty.value)) return false
    if (stage.value && p.stage !== Number(stage.value)) return false
    return true
  })
)

const hasFilter = computed(
  () => Boolean(selected.value || year.value || difficulty.value || stage.value)
)

function reset() {
  selected.value = ''
  year.value = ''
  difficulty.value = ''
  stage.value = ''
}

const groups = computed(() => {
  const m = new Map()
  for (const p of rows.value) {
    if (!m.has(p.type)) m.set(p.type, [])
    m.get(p.type).push(p)
  }
  return [...m.entries()]
})
</script>

<div class="filter-bar">
  <label>年份
    <select v-model="year">
      <option value="">全部</option>
      <option v-for="y in years" :key="y" :value="y">{{ y }}</option>
    </select>
  </label>
  <label>难度
    <select v-model="difficulty">
      <option value="">全部</option>
      <option value="1">★ 入门</option>
      <option value="2">★★ 进阶</option>
      <option value="3">★★★ 综合</option>
    </select>
  </label>
  <label>阶段
    <select v-model="stage">
      <option value="">全部</option>
      <option v-for="s in stages" :key="s" :value="s">阶段 {{ s }}</option>
    </select>
  </label>
  <button v-if="hasFilter" class="reset" @click="reset">清空筛选</button>
  <span class="count">{{ rows.length }} 条</span>
</div>

<div class="tag-bar">
  <button :class="{ active: selected === '' }" @click="selected = ''">全部</button>
  <button
    v-for="[t, c] in tagCount"
    :key="t"
    :class="{ active: selected === t }"
    @click="selected = selected === t ? '' : t"
  >{{ t }} ({{ c }})</button>
</div>

<div v-for="[type, items] in groups" :key="type">
  <h2>{{ typeLabels[type] || type }}</h2>
  <ul>
    <li v-for="p in items" :key="p.url">
      <a :href="p.url">{{ p.title }}</a>
      <span v-if="p.year"> · {{ p.year }}</span>
      <span v-if="p.stage !== undefined"> · 阶段 {{ p.stage }}</span>
      <span v-if="p.difficulty"> · {{ '★'.repeat(p.difficulty) }}</span>
      <span v-if="p.level"> · {{ p.level }}</span>
      <span v-if="p.tags.length"> · {{ p.tags.join(' / ') }}</span>
    </li>
  </ul>
</div>

<p v-if="!rows.length" class="empty">没有符合条件的页面，换个组合试试。</p>

<style>
.filter-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 14px;
  margin: 20px 0 4px;
  font-size: 13px;
  color: var(--vp-c-text-2);
}
.filter-bar label {
  display: flex;
  align-items: center;
  gap: 6px;
}
.filter-bar select {
  padding: 4px 26px 4px 10px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 8px;
  background: var(--vp-c-bg-soft);
  color: var(--vp-c-text-1);
  font-size: 13px;
}
.filter-bar .reset {
  padding: 3px 12px;
  border: 1px solid var(--vp-c-brand-1);
  border-radius: 999px;
  color: var(--vp-c-brand-1);
  background: transparent;
  font-size: 12px;
  cursor: pointer;
}
.filter-bar .count {
  margin-left: auto;
  font-variant-numeric: tabular-nums;
}
.empty {
  padding: 24px 0;
  color: var(--vp-c-text-3);
}
.tag-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 16px 0 24px;
}
.tag-bar button {
  padding: 4px 12px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 999px;
  background: var(--vp-c-bg-soft);
  font-size: 13px;
  cursor: pointer;
}
.tag-bar button.active {
  border-color: var(--vp-c-brand-1);
  color: var(--vp-c-brand-1);
}
</style>

## 标签规范

| 字段 | 取值 | 说明 |
| --- | --- | --- |
| `type` | case / module / knowledge / drill / guide / checklist / reference / practice / index | 页面类型 |
| `year` | 2001–2025 | 仅案例页 |
| `difficulty` | 1 / 2 / 3 | ★ / ★★ / ★★★ |
| `level` | 基础 / 进阶 / 综合 | 仅训练题 |
| `stage` | 0 / 1 / 2 / 3 | 仅路线图 |
| `tags` | 自由词 | 复用已有标签，别造同义词 |

新增页面时照这个格式加 frontmatter，这一页会自动收录。
