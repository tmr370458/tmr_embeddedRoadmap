---
title: 标签索引
type: index
tags: [标签, 索引]
---

# 标签索引

电赛与路线图页面都在 frontmatter 里标了 `type / tags`，案例还有 `year / difficulty`。这一页自动读取，点标签即可筛选。

<script setup>
import { data } from '../.vitepress/data/contest.data.mts'
import { computed, ref } from 'vue'

const selected = ref('')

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

const rows = computed(() =>
  selected.value ? data.filter((p) => p.tags.includes(selected.value)) : data
)

const groups = computed(() => {
  const m = new Map()
  for (const p of rows.value) {
    if (!m.has(p.type)) m.set(p.type, [])
    m.get(p.type).push(p)
  }
  return [...m.entries()]
})
</script>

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

<style>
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
