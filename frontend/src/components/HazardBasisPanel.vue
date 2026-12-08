<template>
  <section class="basis-panel" data-testid="hazard-basis-panel">
    <div class="basis-head">
      <div>
        <h3>风险评估依据 · 与生长监测同口径</h3>
        <p class="basis-note">
          风险评估只凭生长复测的有效测量办理；仍显示四米的旧预警已被撤回口径拦截，不能直接触发新评估。
        </p>
      </div>
      <RouterLink class="btn" to="/growth-recheck" data-testid="hazard-open-recheck">复测查误处置台</RouterLink>
    </div>

    <div class="basis-grid">
      <article class="basis-card" data-testid="hazard-basis-tree23">
        <h4>树 23（TREE-023）当前依据</h4>
        <dl class="basis-meta">
          <dt>有效测量</dt><dd>{{ basis.effectiveCount }} 次，最新 {{ basis.latestHeight }}m</dd>
          <dt>依据状态</dt>
          <dd>
            <span class="badge" :class="basis.canCreate ? 'badge-ok' : 'badge-supplement'">
              {{ basis.canCreate ? '可凭依据开立风险件' : '依据不足' }}
            </span>
          </dd>
          <dt>依据原文</dt><dd class="basis-text">{{ basis.basisText }}</dd>
        </dl>
        <div class="claim-bar">
          <label>
            <span>领取经办人（可选，留空则开未领取件）</span>
            <input v-model="claimer" data-testid="claim-handler-input" placeholder="例如：周巡检" />
          </label>
          <button class="btn primary" type="button" data-testid="hazard-create-from-basis" :disabled="busy" @click="openCase">
            凭树23复测依据新开风险件
          </button>
        </div>
        <p v-if="notice" class="notice" :class="notice.ok ? 'ok' : 'error'" data-testid="hazard-basis-notice">{{ notice.text }}</p>
      </article>

      <article class="basis-card" data-testid="historical-conclusion-card">
        <h4>早先四米风险结论（历史材料保留）</h4>
        <div v-for="h in historical" :key="h.id" class="historical-item" :data-testid="`historical-hazard-${h.id}`">
          <div class="historical-title">
            <code>{{ h['风险件编号'] }}</code>
            <span class="badge badge-withdrawn">已撤回·保留当时材料</span>
          </div>
          <p class="basis-note">评估日期 {{ h['评估日期'] }} · 等级 {{ h['风险等级'] }} · 评估人 {{ h['评估人'] }}</p>
          <p class="historical-basis">当时评估依据：{{ h['评估依据'] }}</p>
          <p v-if="h['撤回标记']" class="withdraw-mark">撤回标记：{{ h['撤回标记'] }}</p>
        </div>
      </article>
    </div>

    <div class="risk-case-head">
      <h4>风险件处置列表</h4>
      <span class="badge badge-warn" data-testid="unclaimed-count">未领取 {{ unclaimed.length }} 件</span>
    </div>
    <div class="table-scroll">
      <table class="data-table">
        <thead>
          <tr>
            <th>风险件编号</th><th>树木</th><th>评估日期</th><th>类别/等级</th>
            <th>领取状态</th><th>当前状态</th><th>依据</th><th>办理动作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in cases" :key="row.id" :data-testid="`risk-case-${row.id}`">
            <td><code>{{ row['风险件编号'] }}</code></td>
            <td>{{ row['树木编号'] }}</td>
            <td>{{ row['评估日期'] }}</td>
            <td>{{ row['风险类别'] }} / {{ row['风险等级'] }}</td>
            <td>
              <span class="badge" :class="row['领取状态'] === '已领取' ? 'badge-ok' : 'badge-warn'">
                {{ row['领取状态'] || '未领取' }}
              </span>
              <small v-if="row['领取人']" class="muted">（{{ row['领取人'] }}）</small>
            </td>
            <td>{{ row.status }}</td>
            <td class="basis-cell">{{ String(row['评估依据'] ?? '').slice(0, 48) }}{{ String(row['评估依据'] ?? '').length > 48 ? '…' : '' }}</td>
            <td class="row-actions">
              <button
                v-if="(row['领取状态'] || '未领取') === '未领取'"
                class="link"
                type="button"
                :data-testid="`claim-risk-${row.id}`"
                @click="claim(Number(row.id))"
              >领取</button>
              <button
                v-if="row.status !== '已撤回'"
                class="link"
                type="button"
                :data-testid="`confirm-risk-${row.id}`"
                @click="confirm(Number(row.id))"
              >确认评估</button>
              <button
                v-if="row.status !== '已撤回'"
                class="link danger-link"
                type="button"
                :data-testid="`withdraw-risk-${row.id}`"
                @click="withdrawOld(Number(row.id))"
              >标撤回留档</button>
            </td>
          </tr>
          <tr v-if="!cases.length">
            <td colspan="8" class="empty-state">暂无带工作流编号的风险件</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import {
  getHazardGrowthBasis,
  createHazardFromGrowthBasis,
  listRiskCases,
  listUnclaimedRiskCases,
  claimRiskCase,
  withdrawHistoricalHazardConclusion,
  confirmHazardWithBasis,
  type HazardBasisView,
} from '@/business'
import { listRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'

interface Notice { ok: boolean; text: string }

const basis = ref<HazardBasisView>({
  treeCode: 'TREE-023',
  alert: {} as HazardBasisView['alert'],
  basisText: '',
  canCreate: false,
  blockers: [],
  effectiveCount: 0,
  latestHeight: 0,
})
const cases = ref<EntryRow[]>([])
const unclaimed = ref<EntryRow[]>([])
const historical = ref<EntryRow[]>([])
const claimer = ref('')
const notice = ref<Notice | null>(null)
const busy = ref(false)

function refresh() {
  basis.value = getHazardGrowthBasis('TREE-023')
  cases.value = listRiskCases()
  unclaimed.value = listUnclaimedRiskCases()
  historical.value = listRows('hazard').filter(
    (h) => String(h['树木编号']) === 'TREE-023' && (String(h.status) === '已撤回' || h['撤回标记']),
  )
}

function show(result: { ok: boolean; message: string }) {
  notice.value = { ok: result.ok, text: result.message }
}

async function openCase() {
  busy.value = true
  notice.value = null
  try {
    const result = createHazardFromGrowthBasis({
      treeCode: 'TREE-023',
      领取人: claimer.value.trim() || undefined,
    })
    show(result)
  } catch (error) {
    show({ ok: false, message: error instanceof Error ? error.message : '开立失败' })
  } finally {
    busy.value = false
    refresh()
  }
}

function claim(id: number) {
  const name = claimer.value.trim() || '值班经办人'
  show(claimRiskCase(id, name))
  refresh()
}

function confirm(id: number) {
  show(confirmHazardWithBasis(id))
  refresh()
}

function withdrawOld(id: number) {
  show(withdrawHistoricalHazardConclusion(id))
  refresh()
}

onMounted(refresh)
</script>
