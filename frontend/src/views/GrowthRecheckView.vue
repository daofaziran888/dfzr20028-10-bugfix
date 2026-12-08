<template>
  <section class="recheck-page" data-testid="growth-recheck-view">
    <header class="page-head">
      <div>
        <h2>生长复测 · 查误处置台</h2>
        <p class="page-desc">
          树 23（TREE-023）四米误录已撤回；此处按现场主管裁决处理原领取冲突、查误记录、
          旧班继续/换票接班人，并凭有效复测依据办理风险确认与未领取新风险件。
        </p>
      </div>
      <div class="page-actions">
        <button class="btn" type="button" data-testid="reopen-check" @click="reopen">掉线重开核查</button>
        <button class="btn ghost" type="button" data-testid="reset-scenario" @click="resetDemo">重置树23演示场景</button>
      </div>
    </header>

    <p v-if="notice" class="notice banner" :class="notice.ok ? 'ok' : 'error'" data-testid="recheck-notice">{{ notice.text }}</p>

    <article class="basis-card followup-card" data-testid="followup-panel">
      <h3>掉线重开 · 待补真实测量的经办</h3>
      <p class="basis-note">状态保存在本机 localStorage，刷新或掉线重开后仍可核查；下列义务按当前有效测量实时计算。</p>
      <div class="table-scroll">
        <table class="data-table compact">
          <thead>
            <tr><th>复测票</th><th>树木</th><th>经办/班次</th><th>待办</th><th>说明</th></tr>
          </thead>
          <tbody>
            <tr v-for="f in followups" :key="f.key" :data-testid="`followup-${f.key}`">
              <td><code>{{ f.ticketNo }}</code></td>
              <td>{{ f.treeCode }}</td>
              <td>{{ f.handler }}（{{ f.shift }}）</td>
              <td>
                <span class="badge" :class="f.obligation === '补真实测量' ? 'badge-danger' : 'badge-warn'">{{ f.obligation }}</span>
                <span v-if="f.missingCount > 1" class="muted">×{{ f.missingCount }}</span>
              </td>
              <td>{{ f.detail }}</td>
            </tr>
            <tr v-if="!followups.length">
              <td colspan="5" class="empty-state">当前没有待补事项：查误记录与真实测量均已齐备</td>
            </tr>
          </tbody>
        </table>
      </div>
    </article>

    <article v-for="ticket in tickets" :key="ticket.ticketNo" class="basis-card ticket-card" :data-testid="`ticket-${ticket.ticketNo}`">
      <div class="ticket-head">
        <div>
          <h3>{{ ticket.title }}</h3>
          <p class="basis-note">
            原票 <code data-testid="ticket-no">{{ ticket.ticketNo }}</code> ·
            查误原编号 <code data-testid="check-no">{{ ticket.checkNo }}</code> ·
            树木 <strong>{{ ticket.treeCode }}</strong> ·
            阶段 <span class="badge badge-info" data-testid="ticket-stage">{{ ticket.stage }}</span>
          </p>
        </div>
        <span class="badge" :class="ticket.conflict.active ? 'badge-danger' : 'badge-ok'" data-testid="conflict-state">
          {{ ticket.conflict.active ? '原领取与新恢复冲突中' : '冲突已解除' }}
        </span>
      </div>

      <div class="ticket-grid">
        <div>
          <h4>原领取（撤回前已发生）</h4>
          <p class="kv-line">经办人：<strong>{{ ticket.claim.handler }}</strong>（{{ ticket.claim.shift }}）</p>
          <p class="kv-line">领取时间：{{ ticket.claim.claimedAt }}（{{ ticket.claim.source }}）</p>
          <p class="kv-line">领取状态：<span class="badge" :class="claimBadge(ticket.claim.status)">{{ ticket.claim.status }}</span></p>
          <p class="kv-line">原误录：growth#{{ ticket.originalGrowthId }} · {{ ticket.originalDate }} · 树高 {{ ticket.originalReading }}（已撤回，仅历史证据）</p>
        </div>
        <div>
          <h4>主管裁决与接班人</h4>
          <p class="kv-line">现场主管：{{ ticket.supervisor.name }}（{{ ticket.supervisor.decidedAt }}）</p>
          <p class="basis-note supervisor-policy">{{ ticket.supervisor.policy }}</p>
          <p class="kv-line">接班人：<strong>{{ ticket.successor.handler }}</strong>（{{ ticket.successor.shift }}）——{{ ticket.successor.note }}</p>
          <p v-if="ticket.transfer" class="kv-line transfer-line">
            已换票：{{ ticket.transfer.fromHandler }} → {{ ticket.transfer.toHandler }}（{{ ticket.transfer.transferredAt }}）
          </p>
        </div>
      </div>

      <div v-if="evaluation(ticket.ticketNo)" class="claim-eval" data-testid="claim-evaluation">
        <h4>原领取可行性核查</h4>
        <p class="eval-recommendation" data-testid="eval-recommendation">{{ evaluation(ticket.ticketNo)!.recommendation }}</p>
        <p v-for="(b, i) in evaluation(ticket.ticketNo)!.blockers" :key="i" class="error-text">⛔ {{ b }}</p>
        <p class="basis-note">
          能否用真读数继续：
          <strong :class="evaluation(ticket.ticketNo)!.canContinueWithRealReadings ? 'ok-text' : 'error-text'">
            {{ evaluation(ticket.ticketNo)!.canContinueWithRealReadings ? '可以（查误记录齐 + 有效读数在）' : '暂不可以' }}
          </strong>
          ；是否必须新班接手：
          <strong :class="evaluation(ticket.ticketNo)!.mustTransferToSuccessor ? 'error-text' : 'ok-text'">
            {{ evaluation(ticket.ticketNo)!.mustTransferToSuccessor ? '是，已换票/原领取失效' : '否' }}
          </strong>
        </p>
      </div>

      <h4>手机复测依据（与生长列表、风险页面同口径）</h4>
      <div class="table-scroll">
        <table class="data-table compact">
          <thead>
            <tr><th>growth</th><th>日期</th><th>读数</th><th>测量/附件人</th><th>渠道</th><th>状态</th></tr>
          </thead>
          <tbody>
            <tr v-for="r in ticket.readings" :key="r.growthId" :data-testid="`ticket-reading-${r.growthId}`">
              <td>#{{ r.growthId }}</td>
              <td>{{ r.date }}</td>
              <td><strong>{{ r.raw }}</strong></td>
              <td>{{ r.surveyor }} / 附：{{ r.attachedBy }}</td>
              <td>{{ r.channel }}</td>
              <td><span class="badge badge-ok">已确认有效</span></td>
            </tr>
            <tr :data-testid="`ticket-reading-${ticket.originalGrowthId}`" class="withdrawn-row">
              <td>#{{ ticket.originalGrowthId }}</td>
              <td>{{ ticket.originalDate }}</td>
              <td>{{ ticket.originalReading }}</td>
              <td>{{ ticket.claim.handler }}</td>
              <td>原手机复测</td>
              <td><span class="badge badge-withdrawn">已撤回·查误证据</span></td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="workflow-actions">
        <div class="action-group" data-testid="check-group">
          <h4>① 旧班交查误记录（原编号 {{ ticket.checkNo }}）</h4>
          <template v-if="ticket.checkRecord">
            <p class="check-record" data-testid="check-record-detail">
              结论：{{ ticket.checkRecord.conclusion }}<br />
              查误人：{{ ticket.checkRecord.checker }} · 提交：{{ ticket.checkRecord.submittedAt }} · 重试 {{ ticket.checkRecord.retryCount }} 次
            </p>
            <button class="btn" type="button" data-testid="retry-check" @click="retryCheck(ticket.checkNo)">用原编号重试查误（幂等）</button>
          </template>
          <button v-else class="btn primary" type="button" data-testid="submit-check" @click="submitCheck(ticket.ticketNo)">
            提交四米误录查误记录
          </button>
        </div>

        <div class="action-group" data-testid="route-group">
          <h4>② 领取冲突处置（主管两条路径均同意）</h4>
          <button class="btn primary" type="button" data-testid="continue-old" @click="continueOld(ticket.ticketNo)">
            旧班核清后用真实读数继续
          </button>
          <button class="btn" type="button" data-testid="transfer-successor" @click="transfer(ticket.ticketNo)">
            从原票换给接班人 {{ ticket.successor.handler }}
          </button>
        </div>

        <div class="action-group" data-testid="risk-group">
          <h4>③ 凭复测依据办理风险</h4>
          <button class="btn primary" type="button" data-testid="confirm-tree23-risk" @click="createAndConfirm(ticket.ticketNo)">
            凭依据办理树23风险确认
          </button>
          <button class="btn" type="button" data-testid="open-unclaimed-risk" @click="openUnclaimed()">
            另开未领取新风险件
          </button>
          <button class="btn ghost" type="button" data-testid="relink-old-conclusion" @click="relinkOld(ticket.checkNo)">
            原编号重试关联旧结论 #2
          </button>
          <button class="btn ghost" type="button" data-testid="link-new-to-check" @click="linkNewToCheck(ticket.checkNo)">
            尝试把新风险件关联原编号（应被唯一规则拒绝）
          </button>
        </div>
      </div>

      <div class="risk-case-mini" data-testid="recheck-risk-cases">
        <h4>风险件（{{ cases.length }}）· 未领取 {{ unclaimed.length }} 件</h4>
        <div class="claim-bar">
          <label>
            <span>领取经办人</span>
            <input v-model="claimer" data-testid="recheck-claimer" placeholder="经办人姓名" />
          </label>
        </div>
        <div class="table-scroll">
          <table class="data-table compact">
            <thead><tr><th>编号</th><th>树木</th><th>状态</th><th>领取</th><th>动作</th></tr></thead>
            <tbody>
              <tr v-for="c in cases" :key="c.id" :data-testid="`recheck-risk-${c.id}`">
                <td><code>{{ c['风险件编号'] }}</code></td>
                <td>{{ c['树木编号'] }}</td>
                <td>{{ c.status }}</td>
                <td>{{ c['领取状态'] || '未领取' }}<small v-if="c['领取人']">（{{ c['领取人'] }}）</small></td>
                <td class="row-actions">
                  <button v-if="(c['领取状态'] || '未领取') === '未领取'" class="link" type="button" :data-testid="`recheck-claim-${c.id}`" @click="claimCase(Number(c.id))">领取</button>
                  <button v-if="c.status !== '已撤回'" class="link" type="button" :data-testid="`recheck-confirm-${c.id}`" @click="confirmCase(Number(c.id))">确认</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <details class="event-log" data-testid="ticket-events">
        <summary>处置流水（{{ ticket.events.length }} 条）</summary>
        <ol>
          <li v-for="(e, i) in [...ticket.events].reverse()" :key="i">
            <time>{{ e.at }}</time> · <strong>{{ e.action }}</strong>（{{ e.actor }}）：{{ e.detail }}
          </li>
        </ol>
      </details>
    </article>
  </section>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import {
  listRecheckTickets,
  listPendingMeasurementFollowups,
  getReopenStatus,
  evaluateOriginalClaim,
  submitErrorCheck,
  linkHazardConclusion,
  continueWithOriginalClaim,
  transferTicketToSuccessor,
  createHazardFromGrowthBasis,
  listRiskCases,
  listUnclaimedRiskCases,
  claimRiskCase,
  confirmHazardWithBasis,
  reloadRecheckTickets,
  resetGrowthRecheckScenario,
  SCENARIO_TREE_CODE,
  type RecheckTicket,
  type ClaimEvaluation,
  type MeasurementFollowup,
  type WorkflowResult,
} from '@/business'
import type { EntryRow } from '@/data/types'

interface Notice { ok: boolean; text: string }

const tickets = ref<RecheckTicket[]>([])
const evaluations = ref<Record<string, ClaimEvaluation>>({})
const followups = ref<MeasurementFollowup[]>([])
const cases = ref<EntryRow[]>([])
const unclaimed = ref<EntryRow[]>([])
const claimer = ref('')
const notice = ref<Notice | null>(null)
const lastCreatedId = ref<number | null>(null)

function evaluation(ticketNo: string): ClaimEvaluation | undefined {
  return evaluations.value[ticketNo]
}

function claimBadge(status: string): string {
  if (status === '已移交') return 'badge-withdrawn'
  if (status === '继续有效') return 'badge-ok'
  return 'badge-warn'
}

function refresh() {
  tickets.value = listRecheckTickets()
  const map: Record<string, ClaimEvaluation> = {}
  for (const t of tickets.value) {
    try {
      map[t.ticketNo] = evaluateOriginalClaim(t.ticketNo)
    } catch {
      /* 票缺少关联数据时忽略评估异常，页面仍展示票本身 */
    }
  }
  evaluations.value = map
  followups.value = listPendingMeasurementFollowups()
  cases.value = listRiskCases()
  unclaimed.value = listUnclaimedRiskCases()
}

function report(result: WorkflowResult | { ok: boolean; message: string }) {
  notice.value = { ok: result.ok, text: result.message }
  refresh()
}

function reopen() {
  reloadRecheckTickets()
  const status = getReopenStatus()
  refresh()
  notice.value = {
    ok: true,
    text: `已从本机存储重新打开：${status.ticketCount} 张复测票，${status.pendingHandlers.length} 项待补/待查事项（${status.reopenedAt}）`,
  }
}

function resetDemo() {
  resetGrowthRecheckScenario()
  lastCreatedId.value = null
  refresh()
  notice.value = { ok: true, text: '树 23 演示场景已重置为初始状态（4 米已撤回、查误未交、8/8.2 已附达）' }
}

function submitCheck(ticketNo: string) {
  report(submitErrorCheck(ticketNo))
}

function retryCheck(checkNo: string) {
  const ticket = tickets.value.find((t) => t.checkNo === checkNo)
  if (ticket) report(submitErrorCheck(ticket.ticketNo))
}

function continueOld(ticketNo: string) {
  report(continueWithOriginalClaim(ticketNo))
}

function transfer(ticketNo: string) {
  report(transferTicketToSuccessor(ticketNo))
}

function createAndConfirm(ticketNo: string) {
  const opened = createHazardFromGrowthBasis({ treeCode: SCENARIO_TREE_CODE, ticketNo })
  if (!opened.ok || opened.hazardId === undefined) {
    report(opened)
    return
  }
  lastCreatedId.value = opened.hazardId
  const confirmed = confirmHazardWithBasis(opened.hazardId)
  report({
    ok: confirmed.ok,
    message: `${opened.message}；${confirmed.message}`,
  })
}

function openUnclaimed() {
  const opened = createHazardFromGrowthBasis({ treeCode: SCENARIO_TREE_CODE })
  if (opened.ok && opened.hazardId !== undefined) lastCreatedId.value = opened.hazardId
  report(opened)
}

function relinkOld(checkNo: string) {
  report(linkHazardConclusion(checkNo, 2))
}

function linkNewToCheck(checkNo: string) {
  let hazardId = lastCreatedId.value
  if (hazardId === null) {
    const opened = createHazardFromGrowthBasis({ treeCode: SCENARIO_TREE_CODE })
    if (!opened.ok || opened.hazardId === undefined) {
      report(opened)
      return
    }
    hazardId = opened.hazardId
    lastCreatedId.value = hazardId
  }
  // 预期：原编号已关联 #2，唯一规则拒绝再关联新件
  report(linkHazardConclusion(checkNo, hazardId))
}

function claimCase(id: number) {
  report(claimRiskCase(id, claimer.value.trim() || '值班经办人'))
}

function confirmCase(id: number) {
  report(confirmHazardWithBasis(id))
}

onMounted(refresh)
</script>
