<template>
  <div v-if="visible" class="visit-stats">
    <span class="visit-item">本站访问 <b>{{ site }}</b></span>
    <span class="visit-item">本页阅读 <b>{{ page }}</b></span>
  </div>
</template>

<script setup>
import { onMounted, ref, watch } from 'vue'
import { useData, useRoute } from 'vitepress'

// 免注册计数器，计数存在远端 KV，跨设备一致。
// 换命名空间即可清零：把 tmr-embedded-roadmap 改成新名字。
const NS = 'tmr-embedded-roadmap'
const ENDPOINT = 'https://abacus.jasoncameron.dev'

const route = useRoute()
const { site: siteData } = useData()
const site = ref('—')
const page = ref('—')
const visible = ref(true)

// 同一会话只给每个页面计一次数，刷新变多会虚高。
const counted = new Set()

function pageKey(path = route.path) {
  // route.path 在项目站点下带 base 前缀（如 /tmr_embeddedRoadmap/），
  // 先剥掉，否则首页会变成 page-tmr_embeddedRoadmap 而不是 page-home。
  const base = (siteData.value.base || '/').replace(/\/+$/, '')
  let p = path
  if (base && base !== '' && p.startsWith(base)) p = p.slice(base.length)
  const clean = p.replace(/^\/+|\/+$/g, '').replace(/[^\w-]/g, '_') || 'home'
  return `${NS}/page-${clean}`
}

function digits(text) {
  const n = Number(String(text).replace(/[^\d]/g, ''))
  return Number.isFinite(n) && n > 0 ? n.toLocaleString('zh-CN') : '—'
}

async function hit(key) {
  try {
    const res = await fetch(`${ENDPOINT}/hit/${key}`, { cache: 'no-store' })
    if (!res.ok) return null
    return digits((await res.json()).value)
  } catch {
    return null
  }
}

async function get(key) {
  try {
    const res = await fetch(`${ENDPOINT}/get/${key}`, { cache: 'no-store' })
    if (!res.ok) return null
    return digits((await res.json()).value)
  } catch {
    return null
  }
}

async function refresh() {
  const key = pageKey()
  const siteKey = `${NS}/site`

  if (counted.has(key)) {
    const [s, p] = await Promise.all([get(siteKey), get(key)])
    if (s) site.value = s
    if (p) page.value = p
  } else {
    const [s, p] = await Promise.all([hit(siteKey), hit(key)])
    if (s) site.value = s
    if (p) page.value = p
    if (s || p) counted.add(key)
  }

  // 两个都拿不到就说明服务不可用，整块隐藏，不留破折号
  visible.value = site.value !== '—' || page.value !== '—'
}

onMounted(refresh)
watch(() => route.path, refresh)
</script>

<style>
.visit-stats {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px 24px;
  padding: 14px 24px 18px;
  border-top: 1px solid var(--vp-c-divider);
  font-size: 12px;
  color: var(--vp-c-text-3);
  background: var(--vp-c-bg);
}

.visit-item b {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--vp-c-text-2);
}
</style>
