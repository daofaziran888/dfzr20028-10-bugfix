<template>
  <section class="basis-panel" data-testid="growth-basis-panel">
    <div class="basis-head">
      <div>
        <h3>现行预警 · 有效测量口径</h3>
        <p class="basis-note">
          已撤回的测量（如树 23 的 4 米误录）只作查误历史证据，不计入最新读数与预警；
          本列表与「风险评估」页使用同一套有效测量。
        </p>
      </div>
      <RouterLink class="btn primary" to="/growth-recheck" data-testid="open-recheck-console">
        树23 复测查误处置台 →
      </RouterLink>
    </div>

    <div class="table-scroll">
      <table class="data-table">
        <thead>
          <tr>
            <th>树木编号</th>
            <th>预警级别</th>
            <th>最新有效读数</th>
            <th>有效次数</th>
            <th>预警/待补信息</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="alert in alerts" :key="alert.treeCode" :data-testid="`growth-alert-${alert.treeCode}`">
            <td>{{ alert.treeCode }}</td>
            <td>
              <span class="badge" :class="severityClass(alert.severity)">{{ alert.severity }}</span>
              <span v-if="alert.needSupplement" class="badge badge-supplement">待补信息</span>
            </td>
            <td>
              <template v-if="alert.latest">
                {{ alert.latest.date }} · {{ alert.latest.heightRaw }}
                <small class="muted">（{{ alert.latest.surveyor || '—' }}）</small>
              </template>
              <span v-else class="muted">无有效读数</span>
            </td>
            <td>{{ alert.effectiveMeasurements.length }}</td>
            <td>
              <span v-for="(w, i) in alert.warnings" :key="i" class="warning-line">{{ w }}</span>
              <span v-if="alert.warnings.length === 0" class="muted">趋势正常</span>
            </td>
          </tr>
          <tr v-if="!alerts.length">
            <td colspan="5" class="empty-state">当前没有需要提示的生长预警</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="basis-grid">
      <article class="basis-card" data-testid="tree23-effective-card">
        <h4>树 23（TREE-023）手机复测依据 · 有效测量</h4>
        <div class="table-scroll">
          <table class="data-table compact">
            <thead>
              <tr><th>记录</th><th>测量日期</th><th>树高</th><th>测量员</th><th>来源</th></tr>
            </thead>
            <tbody>
              <tr v-for="m in tree23.effective" :key="m.id" :data-testid="`growth-effective-${m.id}`">
                <td>#{{ m.id }}</td>
                <td>{{ m.date }}</td>
                <td><strong>{{ m.heightRaw }}</strong></td>
                <td>{{ m.surveyor }}</td>
                <td>{{ m.source || '常规' }}<span v-if="m.mobile" class="tag-mobile">手机复测</span></td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="basis-note ok-text">
          最新有效读数为 {{ tree23.latest?.date }} 的 {{ tree23.latest?.heightRaw }}（{{ tree23.latest?.surveyor }}），
          不是已撤回的 4 米。
        </p>
        <button class="btn primary" type="button" data-testid="growth-open-risk" :disabled="busy" @click="openRisk">
          凭此依据新开未领取风险件
        </button>
        <p v-if="notice" class="notice" :class="notice.ok ? 'ok' : 'error'" data-testid="growth-basis-notice">{{ notice.text }}</p>
      </article>

      <article class="basis-card withdrawn-card" data-testid="tree23-withdrawn-card">
        <h4>已撤回误录 · 仅查误历史证据</h4>
        <ul class="evidence-list">
          <li v-for="w in tree23.withdrawn" :key="w.id" :data-testid="`growth-withdrawn-${w.id}`">
            <span class="badge badge-withdrawn">已撤回</span>
            #{{ w.id }} · {{ w.date }} · 树高 {{ w.heightRaw }} · 测量员 {{ w.surveyor }}
            <p class="basis-note">{{ withdrawnReason(w.row) }}</p>
          </li>
        </ul>
        <p class="basis-note">
          原四米异常的核对任务编号为 <code>CHECK-23-1201</code>；它不能再触发当前预警或新风险评估，
          只能在复测查误处置台中作为历史证据关联一次结论。
        </p>
      </article>
    </div>
  </section>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import {
  batchAnalyzeGrowth,
  analyzeGrowth,
  createHazardFromGrowthBasis,
  type GrowthAlert,
  type GrowthSeverity,
  type EffectiveMeasurement,
} from '@/business'
import type { EntryRow } from '@/data/types'

interface Notice { ok: boolean; text: string }

const alerts = ref<GrowthAlert[]>([])
const tree23 = ref<{ effective: EffectiveMeasurement[]; withdrawn: EffectiveMeasurement[]; latest: EffectiveMeasurement | null }>({
  effective: [],
  withdrawn: [],
  latest: null,
})
const notice = ref<Notice | null>(null)
const busy = ref(false)

function severityClass(severity: GrowthSeverity): string {
  if (severity === '警告') return 'badge-danger'
  if (severity === '注意') return 'badge-warn'
  return 'badge-ok'
}

function withdrawnReason(row: EntryRow): string {
  return String(row['撤回原因'] ?? row['误录标记'] ?? '该记录已撤回，不作为有效测量')
}

function refresh() {
  alerts.value = batchAnalyzeGrowth()
  const alert = analyzeGrowth('TREE-023')
  tree23.value = {
    effective: alert.effectiveMeasurements,
    withdrawn: alert.withdrawnMeasurements,
    latest: alert.latest,
  }
}

async function openRisk() {
  busy.value = true
  notice.value = null
  try {
    const result = createHazardFromGrowthBasis({ treeCode: 'TREE-023' })
    notice.value = { ok: result.ok, text: result.message }
  } catch (error) {
    notice.value = { ok: false, text: error instanceof Error ? error.message : '开立风险件失败' }
  } finally {
    busy.value = false
    refresh()
  }
}

onMounted(refresh)
</script>
