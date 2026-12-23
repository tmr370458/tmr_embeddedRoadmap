<template>
  <div class="profile-card">
    <p class="profile-lead">
      按真实情况选择每一项，不需要猜。没有把握时选低一级，先补基础通常比跳级更省时间。
    </p>
    <div class="profile-grid">
      <label v-for="item in dimensions" :key="item.key" class="profile-row">
        <span class="profile-label">
          <b>{{ item.label }}</b>
          <small>{{ item.hint }}</small>
        </span>
        <select v-model="answers[item.key]" class="profile-select">
          <option value="">请选择</option>
          <option v-for="level in levels" :key="level.value" :value="level.value">
            {{ level.value }} 级 · {{ level.text }}
          </option>
        </select>
      </label>
    </div>
    <div class="profile-result" :class="{ ready: result }">
      <template v-if="result">
        <div class="profile-badge">{{ result.stage }}</div>
        <div>
          <strong>{{ result.title }}</strong>
          <p>{{ result.reason }}</p>
          <a :href="withBase(result.link)">从推荐起点开始 →</a>
        </div>
      </template>
      <p v-else>完成六项选择后，这里会给出建议起点与理由。</p>
    </div>
  </div>
</template>

<script setup>
import { computed, reactive } from 'vue'
import { withBase } from 'vitepress'

const levels = [
  { value: 0, text: '没接触过' },
  { value: 1, text: '能看懂或做过简单练习' },
  { value: 2, text: '能独立完成常见任务' },
  { value: 3, text: '做过复杂项目或能排障' },
]

const dimensions = [
  { key: 'c', label: 'C 语言基础', hint: '指针、结构体、位运算、内存布局' },
  { key: 'digital', label: '数字电路与计算机组成', hint: '电平、上下拉、原理图、中断与总线' },
  { key: 'mcu', label: 'MCU 外设开发', hint: 'GPIO、定时器、ADC、通信、RTOS' },
  { key: 'linux', label: 'Linux 使用与编程', hint: '命令、进程线程、IPC、socket、驱动' },
  { key: 'network', label: '网络编程', hint: 'TCP/IP、socket、抓包与排障' },
  { key: 'os', label: '操作系统原理', hint: '调度、同步、内存管理、中断' },
]

const answers = reactive({
  c: '',
  digital: '',
  mcu: '',
  linux: '',
  network: '',
  os: '',
})

const result = computed(() => {
  const values = Object.values(answers)
  if (values.some((value) => value === '')) return null

  const c = Number(answers.c)
  const digital = Number(answers.digital)
  const mcu = Number(answers.mcu)
  const linux = Number(answers.linux)
  const network = Number(answers.network)
  const os = Number(answers.os)

  if (c <= 1 || digital === 0) {
    return {
      stage: 'Stage 0',
      title: '从阶段 0 · 地基开始',
      reason: 'C 语言或硬件基础还不稳，先把指针、内存和电路直觉补齐，后面会少走很多弯路。',
      link: '/roadmap/c-language',
    }
  }
  if (mcu <= 1) {
    return {
      stage: 'Stage 1',
      title: '从阶段 1 · 单片机开始',
      reason: '地基已经够用，但外设开发还没形成手感。先完成 GPIO、定时器、ADC 和通信练习。',
      link: '/roadmap/stm32',
    }
  }
  if (linux <= 1) {
    return {
      stage: 'Stage 2 → 3A',
      title: '先走阶段 2 · 系统，再进 Linux 应用开发',
      reason: 'MCU 外设已有基础，下一步补 RTOS、协议和底层机制；Linux 从系统编程补起即可。',
      link: '/roadmap/rtos',
    }
  }
  if (linux === 2 || network <= 1 || os <= 1) {
    return {
      stage: 'Stage 3A',
      title: '从阶段 3A · Linux 应用开发开始',
      reason: 'MCU 和 Linux 基础都已具备，但网络或操作系统原理还有缺口，先补齐应用层再进驱动与 BSP。',
      link: '/roadmap/system-programming',
    }
  }
  if (linux === 3 && os === 3 && network >= 2) {
    return {
      stage: 'Stage 3B / 3C',
      title: '直接进入嵌入式 Linux 工程与内核专题',
      reason: 'Linux 应用层已经扎实，可以从交叉编译、设备树和驱动开始，再按方向选内核专题。',
      link: '/roadmap/toolchain',
    }
  }
  return {
    stage: 'Stage 3B',
    title: '从阶段 3B · 嵌入式 Linux 工程开始',
    reason: '应用层和系统基础足够，下一步是把代码放进板级环境：工具链、设备树、驱动和启动链路。',
    link: '/roadmap/toolchain',
  }
})
</script>

<style scoped>
.profile-card {
  margin: 24px 0 32px;
  padding: 20px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 12px;
  background: var(--vp-c-bg-soft);
}

.profile-lead {
  margin: 0 0 16px;
  font-size: 14px;
  line-height: 1.7;
  color: var(--vp-c-text-2);
}

.profile-grid {
  display: grid;
  gap: 12px;
}

.profile-row {
  display: grid;
  grid-template-columns: minmax(180px, 1fr) minmax(220px, 1.2fr);
  gap: 12px;
  align-items: center;
}

.profile-label {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 14px;
}

.profile-label small {
  font-size: 12px;
  line-height: 1.5;
  color: var(--vp-c-text-3);
}

.profile-select {
  width: 100%;
  min-height: 38px;
  padding: 6px 10px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 8px;
  background: var(--vp-c-bg);
  color: var(--vp-c-text-1);
  font: inherit;
  font-size: 13px;
}

.profile-result {
  display: flex;
  gap: 14px;
  align-items: flex-start;
  margin-top: 18px;
  padding: 14px 16px;
  border-radius: 10px;
  border: 1px dashed var(--vp-c-divider);
  font-size: 14px;
  line-height: 1.65;
  color: var(--vp-c-text-2);
}

.profile-result.ready {
  border-style: solid;
  border-color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
}

.profile-badge {
  flex: none;
  padding: 3px 10px;
  border-radius: 999px;
  background: var(--vp-c-brand-1);
  color: white;
  font-size: 12px;
  font-weight: 700;
}

.profile-result strong {
  color: var(--vp-c-text-1);
}

.profile-result p {
  margin: 4px 0 6px;
}

.profile-result a {
  font-weight: 600;
  color: var(--vp-c-brand-1);
  text-decoration: none;
}

@media (max-width: 640px) {
  .profile-row {
    grid-template-columns: 1fr;
    gap: 6px;
  }
}
</style>
