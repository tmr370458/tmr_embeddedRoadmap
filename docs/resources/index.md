---
title: 资源库
description: "这里按语言和类型整理了公开资源。每条都标注了难度和适用阶段，避免在错误的阶段读错误的材料。"
type: index
tags: [资源, 索引]
---

# 资源库

这里按语言和类型整理了公开资源。**每条都标注了难度和适用阶段**，避免在错误的阶段读错误的材料。

<script setup>
import { resources } from '../.vitepress/data/resources.mts'
import { computed, ref } from 'vue'

const lang = ref('')
const kind = ref('')
const stage = ref('')
const level = ref('')

const kinds = [...new Set(resources.map((r) => r.kind))]
const levels = { 1: '入门', 2: '进阶', 3: '硬核' }

const rows = computed(() =>
  resources.filter((r) => {
    if (lang.value && r.lang !== lang.value) return false
    if (kind.value && r.kind !== kind.value) return false
    if (level.value && r.level !== Number(level.value)) return false
    if (stage.value && !r.stage.includes(Number(stage.value))) return false
    return true
  })
)
</script>

<div class="res-filters">
  <label>语言
    <select v-model="lang">
      <option value="">全部</option>
      <option value="zh">中文</option>
      <option value="en">英文</option>
    </select>
  </label>
  <label>类型
    <select v-model="kind">
      <option value="">全部</option>
      <option v-for="k in kinds" :key="k" :value="k">{{ k }}</option>
    </select>
  </label>
  <label>阶段
    <select v-model="stage">
      <option value="">全部</option>
      <option value="0">0 地基</option>
      <option value="1">1 单片机</option>
      <option value="2">2 系统</option>
      <option value="3">3 岗位</option>
    </select>
  </label>
  <label>难度
    <select v-model="level">
      <option value="">全部</option>
      <option value="1">入门</option>
      <option value="2">进阶</option>
      <option value="3">硬核</option>
    </select>
  </label>
</div>

<p class="res-count">共 {{ rows.length }} 条 / {{ resources.length }} 条</p>

<div class="res-list">
  <div v-for="r in rows" :key="r.url" class="res-item">
    <div class="res-head">
      <a :href="r.url" target="_blank" rel="noreferrer">{{ r.name }}</a>
      <span class="res-badge">{{ r.lang === 'zh' ? '中文' : 'EN' }}</span>
      <span class="res-badge">{{ r.kind }}</span>
      <span class="res-badge" :class="'lv' + r.level">{{ levels[r.level] }}</span>
      <span class="res-badge">阶段 {{ r.stage.join(' / ') }}</span>
    </div>
    <div class="res-note">{{ r.note }}</div>
  </div>
</div>

<style>
.res-filters {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  margin: 20px 0 8px;
  padding: 14px 16px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 10px;
  background: var(--vp-c-bg-soft);
}
.res-filters label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: var(--vp-c-text-2);
}
.res-filters select {
  padding: 4px 8px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 6px;
  background: var(--vp-c-bg);
  color: var(--vp-c-text-1);
  font-size: 13px;
}
.res-count {
  margin: 8px 0 16px;
  font-size: 13px;
  color: var(--vp-c-text-2);
}
.res-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.res-item {
  padding: 12px 14px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 10px;
}
.res-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.res-head a {
  font-weight: 600;
}
.res-badge {
  padding: 1px 8px;
  border-radius: 999px;
  background: var(--vp-c-default-soft);
  font-size: 11px;
  color: var(--vp-c-text-2);
}
.res-badge.lv1 { color: var(--vp-c-green-1); }
.res-badge.lv2 { color: var(--vp-c-yellow-1); }
.res-badge.lv3 { color: var(--vp-c-red-1); }
.res-note {
  margin-top: 6px;
  font-size: 13px;
  line-height: 1.6;
  color: var(--vp-c-text-2);
}
</style>

## 按语言查看

- [中文资源](./chinese)
- [英文资源](./english)
- [文档与手册](./docs)
- [硬件与工具](./hardware)

## 标记说明

| 标记 | 含义 |
| --- | --- |
| 🟢 入门 | 零基础可读 |
| 🟡 进阶 | 需要前置知识 |
| 🔴 硬核 | 源码级 / 手册级 |
| 🎬 视频 | 以视频为主 |
| 📕 书 | 系统性材料 |
| ⚠️ | 有过时内容或平台绑定 |

## 版权说明

本站只做**索引和路径编排**，不转载正文。所有教程、手册、视频的版权归原作者所有。如果某个链接失效或内容已过时，欢迎提出修正。
