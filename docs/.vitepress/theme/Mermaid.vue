<template>
  <div class="mermaid-diagram" v-html="svg"></div>
</template>

<script setup>
import { onMounted, ref, watch } from 'vue'
import { useData } from 'vitepress'

const props = defineProps({
  graph: { type: String, required: true },
})

const { isDark } = useData()
const svg = ref('')
let mermaid = null

async function load() {
  if (!mermaid) {
    const mod = await import('mermaid')
    mermaid = mod.default
  }
  return mermaid
}

async function render() {
  const api = await load()
  api.initialize({
    startOnLoad: false,
    securityLevel: 'loose',
    theme: isDark.value ? 'dark' : 'default',
    fontFamily: 'inherit',
  })
  const id = `mermaid-${Math.random().toString(36).slice(2, 9)}`
  try {
    const { svg: code } = await api.render(id, decodeURIComponent(props.graph))
    svg.value = code
  } catch (err) {
    svg.value = `<pre class="mermaid-error">${String(err)}</pre>`
  }
}

onMounted(render)
watch(isDark, render)
</script>

<style>
.mermaid-diagram {
  display: flex;
  justify-content: center;
  margin: 20px 0;
  overflow-x: auto;
}

.mermaid-error {
  color: var(--vp-c-danger-1);
  font-size: 13px;
  white-space: pre-wrap;
}
</style>
