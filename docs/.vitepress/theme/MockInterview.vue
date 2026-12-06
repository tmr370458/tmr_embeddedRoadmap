<template>
  <div class="mi">
    <div class="mi-bar">
      <div class="mi-group">
        <span class="mi-label">方向</span>
        <button
          v-for="r in roleOptions"
          :key="r.value"
          :class="['mi-chip', { on: role === r.value }]"
          @click="setRole(r.value)"
        >
          {{ r.label }}
        </button>
      </div>
      <div class="mi-group">
        <span class="mi-label">难度</span>
        <button
          v-for="l in levelOptions"
          :key="l.value"
          :class="['mi-chip', { on: level === l.value }]"
          @click="level = l.value"
        >
          {{ l.label }}
        </button>
      </div>
    </div>

    <div class="mi-timerbar">
      <span class="mi-clock" :class="{ over: elapsed > limit }">{{ clock }}</span>
      <span class="mi-limit">限时 {{ Math.round(limit / 60) }} 分钟</span>
      <button class="mi-ghost" @click="paused = !paused">{{ paused ? '继续' : '暂停' }}</button>
      <button class="mi-ghost" @click="reset">重置</button>
      <span class="mi-progress">第 {{ index + 1 }} / {{ queue.length }} 题</span>
    </div>

    <div v-if="current" class="mi-card">
      <div class="mi-meta">
        <span class="mi-topic">{{ current.topic }}</span>
        <span class="mi-stars">{{ '★'.repeat(current.level) }}</span>
      </div>
      <p class="mi-q">{{ current.q }}</p>

      <div class="mi-actions">
        <button class="mi-primary" @click="revealed = !revealed">
          {{ revealed ? '收起答案' : '先自己讲，再看答案' }}
        </button>
        <button class="mi-ghost" @click="next">下一题</button>
      </div>

      <div v-if="revealed" class="mi-answer">
        <div class="mi-block">
          <h4>标准答法</h4>
          <p v-for="(line, i) in current.a.split('\n')" :key="i">{{ line }}</p>
        </div>
        <div class="mi-block">
          <h4>会追问</h4>
          <ul>
            <li v-for="f in current.follow" :key="f">{{ f }}</li>
          </ul>
        </div>
        <div class="mi-block mi-bonus">
          <h4>加分点</h4>
          <p>{{ current.bonus }}</p>
        </div>
      </div>

      <div class="mi-self">
        <span class="mi-label">这题自我评估</span>
        <button
          v-for="s in selfOptions"
          :key="s.value"
          :class="['mi-chip', { on: selfScore[current.id] === s.value }]"
          @click="mark(s.value)"
        >
          {{ s.label }}
        </button>
      </div>
    </div>

    <div class="mi-summary">
      <div class="mi-sum-item">
        <b>{{ counts.good }}</b><span>能讲清</span>
      </div>
      <div class="mi-sum-item">
        <b>{{ counts.vague }}</b><span>说不全</span>
      </div>
      <div class="mi-sum-item">
        <b>{{ counts.bad }}</b><span>不会</span>
      </div>
      <div class="mi-sum-item warn">
        <b>{{ counts.bad + counts.vague }}</b><span>待补</span>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { bank } from '../data/interview-bank.mts'

const roleOptions = [
  { value: 'all', label: '全部' },
  { value: 'shared', label: '共用底座' },
  { value: 'mcu', label: 'MCU' },
  { value: 'linux', label: 'Linux' },
]

const levelOptions = [
  { value: 0, label: '不限' },
  { value: 3, label: '一面必问' },
  { value: 2, label: '二面常见' },
  { value: 1, label: '加分项' },
]

const selfOptions = [
  { value: 'good', label: '能讲清' },
  { value: 'vague', label: '说不全' },
  { value: 'bad', label: '不会' },
]

const role = ref('all')
const level = ref(0)
const index = ref(0)
const revealed = ref(false)
const elapsed = ref(0)
const paused = ref(false)
const selfScore = ref({})
let timer = null

const pool = computed(() =>
  bank.filter(
    (q) => (role.value === 'all' || q.role === role.value) && (!level.value || q.level === level.value),
  ),
)

// 打乱一次，切换筛选时重排，避免每次都是同一顺序。
const queue = ref([])
function shuffle(list) {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

const current = computed(() => queue.value[index.value])
const limit = computed(() => Math.max(180, queue.value.length * 90))

const clock = computed(() => {
  const s = Math.max(0, elapsed.value)
  const m = String(Math.floor(s / 60)).padStart(2, '0')
  const r = String(s % 60).padStart(2, '0')
  return `${m}:${r}`
})

function countsOf(list) {
  const c = { good: 0, vague: 0, bad: 0 }
  for (const q of list) {
    const v = selfScore.value[q.id]
    if (v) c[v]++
  }
  return c
}

const counts = computed(() => countsOf(queue.value))

function rebuild() {
  queue.value = shuffle(pool.value)
  index.value = 0
  revealed.value = false
  elapsed.value = 0
  paused.value = false
}

function setRole(v) {
  role.value = v
  rebuild()
}

function next() {
  revealed.value = false
  index.value = (index.value + 1) % Math.max(1, queue.value.length)
}

function mark(v) {
  if (!current.value) return
  selfScore.value = { ...selfScore.value, [current.value.id]: v }
  next()
}

function reset() {
  selfScore.value = {}
  rebuild()
}

onMounted(() => {
  rebuild()
  timer = setInterval(() => {
    if (!paused.value) elapsed.value++
  }, 1000)
})

onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
})
</script>

<style>
.mi {
  margin: 24px 0;
  padding: 18px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 12px;
  background: var(--vp-c-bg-soft);
}

.mi-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 18px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--vp-c-divider);
}

.mi-group {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.mi-label {
  font-size: 12px;
  color: var(--vp-c-text-3);
}

.mi-chip {
  padding: 4px 11px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 999px;
  font-size: 13px;
  color: var(--vp-c-text-2);
  background: var(--vp-c-bg);
  cursor: pointer;
  transition: all 0.15s ease;
}

.mi-chip:hover {
  border-color: var(--vp-c-brand-1);
  color: var(--vp-c-brand-1);
}

.mi-chip.on {
  border-color: var(--vp-c-brand-1);
  color: #fff;
  background: var(--vp-c-brand-1);
}

.mi-timerbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  padding: 12px 0;
  font-size: 13px;
  color: var(--vp-c-text-3);
}

.mi-clock {
  font-size: 20px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--vp-c-text-1);
}

.mi-clock.over {
  color: var(--vp-c-danger-1);
}

.mi-ghost {
  padding: 3px 12px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 8px;
  font-size: 13px;
  color: var(--vp-c-text-2);
  background: var(--vp-c-bg);
  cursor: pointer;
}

.mi-ghost:hover {
  border-color: var(--vp-c-brand-1);
  color: var(--vp-c-brand-1);
}

.mi-progress {
  margin-left: auto;
}

.mi-card {
  padding: 18px;
  border-radius: 10px;
  background: var(--vp-c-bg);
}

.mi-meta {
  display: flex;
  gap: 10px;
  margin-bottom: 8px;
  font-size: 12px;
}

.mi-topic {
  padding: 2px 9px;
  border-radius: 999px;
  color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
}

.mi-stars {
  color: #d9a300;
  letter-spacing: 2px;
}

.mi-q {
  margin: 0 0 16px;
  font-size: 17px;
  font-weight: 600;
  line-height: 1.6;
  color: var(--vp-c-text-1);
}

.mi-actions {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}

.mi-primary {
  padding: 8px 16px;
  border-radius: 8px;
  font-size: 14px;
  font-weight: 600;
  color: #fff;
  background: var(--vp-c-brand-1);
  cursor: pointer;
}

.mi-answer {
  margin-top: 18px;
  padding-top: 16px;
  border-top: 1px dashed var(--vp-c-divider);
}

.mi-block h4 {
  margin: 0 0 6px;
  font-size: 13px;
  font-weight: 700;
  color: var(--vp-c-text-3);
  letter-spacing: 0.04em;
}

.mi-block + .mi-block {
  margin-top: 14px;
}

.mi-block p,
.mi-block li {
  margin: 4px 0;
  font-size: 14px;
  line-height: 1.75;
  color: var(--vp-c-text-2);
}

.mi-block ul {
  margin: 0;
  padding-left: 18px;
}

.mi-bonus p {
  padding: 10px 12px;
  border-left: 3px solid var(--vp-c-brand-1);
  border-radius: 0 8px 8px 0;
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-text-1);
}

.mi-self {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 18px;
  padding-top: 14px;
  border-top: 1px solid var(--vp-c-divider);
}

.mi-summary {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
  gap: 10px;
  margin-top: 16px;
}

.mi-sum-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 10px;
  border-radius: 10px;
  background: var(--vp-c-default-soft);
}

.mi-sum-item b {
  font-size: 20px;
  font-variant-numeric: tabular-nums;
}

.mi-sum-item span {
  font-size: 12px;
  color: var(--vp-c-text-3);
}

.mi-sum-item.warn b {
  color: var(--vp-c-danger-1);
}
</style>
