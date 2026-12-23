<template>
  <aside v-if="hasMeta" class="page-meta" aria-label="页面适用信息">
    <div class="page-meta-head">
      <span class="page-meta-title">适用信息</span>
      <span v-if="status" class="page-meta-status" :class="statusClass">{{ status }}</span>
    </div>
    <dl>
      <template v-if="platform">
        <dt>适用平台</dt>
        <dd>{{ platform }}</dd>
      </template>
      <template v-if="software">
        <dt>软件与版本</dt>
        <dd>{{ software }}</dd>
      </template>
      <template v-if="references">
        <dt>参考资料</dt>
        <dd>{{ references }}</dd>
      </template>
      <template v-if="verified">
        <dt>最近核对</dt>
        <dd>{{ verified }}</dd>
      </template>
      <template v-if="limits">
        <dt>已知限制</dt>
        <dd>{{ limits }}</dd>
      </template>
    </dl>
  </aside>
</template>

<script setup>
import { computed } from 'vue'
import { useData } from 'vitepress'

const { frontmatter } = useData()

const platform = computed(() => frontmatter.value.platform || '')
const software = computed(() => frontmatter.value.software || '')
const references = computed(() => frontmatter.value.refs || '')
const verified = computed(() => frontmatter.value.verified || '')
const limits = computed(() => frontmatter.value.limits || '')
const status = computed(() => frontmatter.value.status || '')

const hasMeta = computed(
  () => !!(platform.value || software.value || references.value || verified.value || limits.value || status.value),
)

const statusClass = computed(() => {
  if (status.value.includes('实机')) return 'is-verified'
  if (status.value.includes('QEMU')) return 'is-qemu'
  if (status.value.includes('待验证')) return 'is-pending'
  return 'is-theory'
})
</script>

<style scoped>
.page-meta {
  margin: 18px 0 26px;
  padding: 14px 16px;
  border: 1px solid var(--vp-c-divider);
  border-left: 3px solid var(--vp-c-brand-1);
  border-radius: 0 10px 10px 0;
  background: var(--vp-c-bg-soft);
  font-size: 13px;
}

.page-meta-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
}

.page-meta-title {
  font-weight: 700;
  color: var(--vp-c-text-1);
}

.page-meta-status {
  padding: 2px 9px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}

.is-verified {
  color: var(--vp-c-green-1);
  background: var(--vp-c-green-soft);
}

.is-qemu {
  color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
}

.is-theory {
  color: var(--vp-c-warning-1);
  background: var(--vp-c-warning-soft);
}

.is-pending {
  color: var(--vp-c-text-2);
  background: var(--vp-c-default-soft);
}

.page-meta dl {
  display: grid;
  grid-template-columns: 84px 1fr;
  gap: 6px 12px;
  margin: 0;
}

.page-meta dt {
  color: var(--vp-c-text-3);
}

.page-meta dd {
  margin: 0;
  color: var(--vp-c-text-2);
  line-height: 1.55;
}

@media (max-width: 640px) {
  .page-meta dl {
    grid-template-columns: 1fr;
    gap: 2px;
  }

  .page-meta dd {
    margin-bottom: 7px;
  }
}
</style>
