/**
 * 树 23（TREE-023）移动复测与查误处置流程。
 *
 * 业务背景（现场主管裁决口径）：
 * - 树 23 的 4 米记录是误录，已撤回；它只能作为「查误」的历史证据。
 * - 同一次移动复测在撤回前，旧班经办人已领取原四米异常的核对任务（原票）。
 * - 另一人（新班接班人）把已确认的 8 米、8.2 米两份真实读数附到处置端，
 *   与旧班的原领取形成冲突。
 * - 主管允许两条路：① 旧班核清原误录、交查误记录后，用真实读数继续本次复测；
 *   ② 把原票换给持有两份有效读数的接班人，旧班只交查误记录。
 * - 用原编号重试查误，只能关联一次风险结论；掉线重开后仍可查到
 *   哪位经办还要补真实测量（状态全部持久化在 localStorage）。
 */
import { listRows, saveRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import {
  getEffectiveMeasurements,
  getMobileRecheckReadings,
  normalizeTreeCode,
  sameTreeCode,
  type EffectiveMeasurement,
} from './growth-basis'
import { analyzeGrowth } from './growth-alert'

const TICKET_STORAGE_KEY = 'ancient-tree-patrol:growth-recheck'

export const SCENARIO_TREE_CODE = 'TREE-023'
export const SCENARIO_CHECK_NO = 'CHECK-23-1201'
export const SCENARIO_TICKET_NO = 'RC-23-2025-1201'

export type ShiftName = '旧班' | '新班'
export type TicketStage =
  | '冲突待裁决'
  | '查误已核清'
  | '旧班继续办理'
  | '已换票新班办理'
  | '复测闭环'

export interface WorkflowResult {
  ok: boolean
  message: string
  code?: string
  ticket?: RecheckTicket
  [key: string]: unknown
}

export interface TicketEvent {
  at: string
  action: string
  actor: string
  detail: string
}

export interface ClaimInfo {
  handler: string
  shift: ShiftName
  claimedAt: string
  source: string
  /** 领取发生在原四米误录撤回之前 */
  beforeWithdrawal: boolean
  status: '已领取' | '继续有效' | '已移交'
}

export interface CheckRecord {
  /** 查误任务原编号（重试与关联结论都用它） */
  checkNo: string
  ticketNo: string
  treeCode: string
  originalGrowthId: number
  originalReading: string
  conclusion: string
  evidence: string
  checker: string
  submittedAt: string
  /** 同一原编号的重复重试次数（首次提交为 0） */
  retryCount: number
}

export interface AttachedReading {
  growthId: number
  height: number
  raw: string
  date: string
  surveyor: string
  attachedBy: string
  attachedAt: string
  channel: string
  confirmed: boolean
}

export interface TransferInfo {
  fromHandler: string
  fromShift: ShiftName
  toHandler: string
  toShift: ShiftName
  transferredAt: string
  note: string
}

export interface RecheckTicket {
  ticketNo: string
  checkNo: string
  treeCode: string
  title: string
  originalGrowthId: number
  originalReading: string
  originalDate: string
  anomalyReason: string
  claim: ClaimInfo
  conflict: { active: boolean; description: string; resolvedAt?: string; resolution?: string }
  supervisor: { name: string; decidedAt: string; policy: string; decision: 'both-allowed' | 'old-continue' | 'transfer' }
  successor: { handler: string; shift: ShiftName; note: string }
  /** 处置端收到的两份有效读数（8 米 / 8.2 米） */
  readings: AttachedReading[]
  checkRecord: CheckRecord | null
  /** 该查误原编号已经关联过的风险结论 id（至多一个） */
  linkedConclusionIds: number[]
  transfer: TransferInfo | null
  responsibleHandler: string
  responsibleShift: ShiftName
  stage: TicketStage
  createdAt: string
  updatedAt: string
  events: TicketEvent[]
}

export interface ClaimEvaluation {
  ticketNo: string
  checkNo: string
  treeCode: string
  treeCodeDisplay: string
  originalClaim: ClaimInfo
  conflictActive: boolean
  checkRecordSubmitted: boolean
  checkRecord?: CheckRecord
  /** 复测依据中的有效测量（与生长列表预警、风险页面同一口径） */
  basisMeasurements: EffectiveMeasurement[]
  mobileReadings: EffectiveMeasurement[]
  validRealReadings: AttachedReading[]
  effectiveCount: number
  latestReading: EffectiveMeasurement | null
  /** 原领取能否在交查误记录后用真实读数继续 */
  canContinueWithRealReadings: boolean
  /** 是否必须由新班接班人接手（已换票或原领取已释放） */
  mustTransferToSuccessor: boolean
  /** 建议下一步 */
  nextAction: 'submit-check' | 'continue-old' | 'transfer-successor' | 'closed'
  recommendation: string
  blockers: string[]
  pendingHandlers: MeasurementFollowup[]
}

export interface MeasurementFollowup {
  key: string
  ticketNo: string
  treeCode: string
  handler: string
  shift: ShiftName
  obligation: '交查误记录' | '补真实测量'
  missingCount: number
  detail: string
}

function nowIso(): string {
  return new Date().toISOString()
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

/** 树 23 场景的初始票：4 米已撤回、旧班撤回前已领取、新班附来 8/8.2。 */
export function buildScenarioTickets(): RecheckTicket[] {
  const ticket: RecheckTicket = {
    ticketNo: SCENARIO_TICKET_NO,
    checkNo: SCENARIO_CHECK_NO,
    treeCode: SCENARIO_TREE_CODE,
    title: '树23 移动复测与四米异常查误原票',
    originalGrowthId: 6,
    originalReading: '4.0m',
    originalDate: '2025-12-01',
    anomalyReason: '手机复测录入树高 4 米，较 2025-05-18 的 8.1 米异常骤降，系统生成四米异常核对任务',
    claim: {
      handler: '陈守义',
      shift: '旧班',
      claimedAt: '2025-12-01T10:20:00+08:00',
      source: '移动复测·四米异常核对任务',
      beforeWithdrawal: true,
      status: '已领取',
    },
    conflict: {
      active: true,
      description:
        '旧班陈守义在四米记录撤回前已领取核对任务；新班林晚将已确认的 8 米、8.2 米附到处置端并申请恢复处置，原领取与新恢复冲突',
    },
    supervisor: {
      name: '马主管',
      decidedAt: '2025-12-08T08:30:00+08:00',
      policy:
        '允许旧班核清原误录后用真实读数继续本次复测；也同意从原票换给有这两份有效读数的接班人；旧班只需交查误记录。',
      decision: 'both-allowed',
    },
    successor: {
      handler: '林晚',
      shift: '新班',
      note: '持有 2025-12-01 手机复测已确认读数 8.0m、8.2m，已附处置端',
    },
    readings: [
      {
        growthId: 7,
        height: 8.0,
        raw: '8.0m',
        date: '2025-12-01',
        surveyor: '林晚',
        attachedBy: '林晚',
        attachedAt: '2025-12-05T16:10:00+08:00',
        channel: '处置端附件',
        confirmed: true,
      },
      {
        growthId: 8,
        height: 8.2,
        raw: '8.2m',
        date: '2025-12-01',
        surveyor: '林晚',
        attachedBy: '林晚',
        attachedAt: '2025-12-05T16:12:00+08:00',
        channel: '处置端附件',
        confirmed: true,
      },
    ],
    checkRecord: null,
    // 早先签出的四米风险结论（hazard#2）已用原编号关联，且该结论已标出撤回。
    linkedConclusionIds: [2],
    transfer: null,
    responsibleHandler: '陈守义',
    responsibleShift: '旧班',
    stage: '冲突待裁决',
    createdAt: '2025-12-01T10:20:00+08:00',
    updatedAt: '2025-12-08T08:30:00+08:00',
    events: [
      { at: '2025-12-01T10:20:00+08:00', action: '任务领取', actor: '陈守义（旧班）', detail: '撤回前领取四米异常核对任务 CHECK-23-1201' },
      { at: '2025-12-02T15:00:00+08:00', action: '风险结论签出', actor: '李专家', detail: '凭四米材料签出高风险结论 RISK-23-002（后随误录撤回而标出撤回）' },
      { at: '2025-12-03T09:00:00+08:00', action: '误录撤回', actor: '陈守义（旧班）', detail: '4.0m 测量（growth#6）确认为误录并撤回，仅保留查误历史证据' },
      { at: '2025-12-05T16:12:00+08:00', action: '有效读数附达处置端', actor: '林晚（新班）', detail: '附来已确认手机复测读数 8.0m（growth#7）与 8.2m（growth#8）' },
      { at: '2025-12-08T08:30:00+08:00', action: '主管裁决', actor: '马主管（现场主管）', detail: '同意旧班继续或换票给接班人两条路径，旧班只需交查误记录' },
    ],
  }
  return [ticket]
}

let ticketCache: RecheckTicket[] | null = null

function readStorage(): RecheckTicket[] {
  const seed = buildScenarioTickets()
  if (typeof window === 'undefined' || !window.localStorage) return clone(seed)
  const raw = window.localStorage.getItem(TICKET_STORAGE_KEY)
  if (!raw) {
    window.localStorage.setItem(TICKET_STORAGE_KEY, JSON.stringify(seed))
    return clone(seed)
  }
  try {
    const parsed = JSON.parse(raw) as RecheckTicket[]
    if (!Array.isArray(parsed)) throw new Error('bad ticket store')
    return parsed
  } catch {
    window.localStorage.setItem(TICKET_STORAGE_KEY, JSON.stringify(seed))
    return clone(seed)
  }
}

/** 读取全部复测票（页面重开/掉线重开后从 localStorage 恢复）。 */
export function listRecheckTickets(): RecheckTicket[] {
  if (ticketCache === null) ticketCache = readStorage()
  return ticketCache
}

/** 强制重新从持久化存储读取（模拟掉线重开后的核查）。 */
export function reloadRecheckTickets(): RecheckTicket[] {
  ticketCache = readStorage()
  return ticketCache
}

export function saveRecheckTickets(tickets: RecheckTicket[]): void {
  ticketCache = tickets
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(TICKET_STORAGE_KEY, JSON.stringify(tickets))
  }
}

/** 恢复树 23 初始场景（测试与「重置演示」使用）。 */
export function resetGrowthRecheckScenario(): RecheckTicket[] {
  const seed = buildScenarioTickets()
  saveRecheckTickets(seed)
  return clone(seed)
}

/** 清空复测票存储。 */
export function clearRecheckTickets(): void {
  saveRecheckTickets([])
}

export function getRecheckTicket(ticketNo: string): RecheckTicket | undefined {
  return listRecheckTickets().find((t) => t.ticketNo === ticketNo || t.checkNo === ticketNo)
}

export function getTicketsForTree(treeCode: string): RecheckTicket[] {
  return listRecheckTickets().filter((t) => sameTreeCode(t.treeCode, treeCode))
}

function persistTicket(ticket: RecheckTicket): RecheckTicket {
  const tickets = listRecheckTickets().map((t) => (t.ticketNo === ticket.ticketNo ? ticket : t))
  saveRecheckTickets(tickets)
  return ticket
}

function addEvent(ticket: RecheckTicket, action: string, actor: string, detail: string): void {
  ticket.events.push({ at: nowIso(), action, actor, detail })
  ticket.updatedAt = nowIso()
}

function growthRowById(id: number): EntryRow | undefined {
  return listRows('growth').find((r) => Number(r.id) === id)
}

/** 票内附来的读数中，仍与生长模块有效记录对得上的真实读数。 */
export function ticketValidReadings(ticket: RecheckTicket): AttachedReading[] {
  return ticket.readings.filter((r) => {
    if (!r.confirmed) return false
    const row = growthRowById(r.growthId)
    if (!row) return true // 票内凭据本身是已确认附件，生长行缺失时仍按票内凭据处理
    return String(row.status ?? '') !== '已撤回'
  })
}

/** 汇总某位经办当前还欠的事项（查误记录 / 真实测量）。 */
export function listPendingMeasurementFollowups(): MeasurementFollowup[] {
  const followups: MeasurementFollowup[] = []
  for (const ticket of listRecheckTickets()) {
    if (ticket.stage === '复测闭环') continue
    if (!ticket.checkRecord) {
      followups.push({
        key: `${ticket.ticketNo}:check`,
        ticketNo: ticket.ticketNo,
        treeCode: normalizeTreeCode(ticket.treeCode),
        handler: ticket.claim.handler,
        shift: ticket.claim.shift,
        obligation: '交查误记录',
        missingCount: 1,
        detail: `旧班 ${ticket.claim.handler} 需用原编号 ${ticket.checkNo} 提交四米误录查误记录（只需交查误记录）`,
      })
    }
    const alert = analyzeGrowth(ticket.treeCode)
    if (alert.needSupplement) {
      const missing = Math.max(1, 2 - alert.effectiveMeasurements.length)
      followups.push({
        key: `${ticket.ticketNo}:measure`,
        ticketNo: ticket.ticketNo,
        treeCode: alert.treeCode,
        handler: ticket.responsibleHandler,
        shift: ticket.responsibleShift,
        obligation: '补真实测量',
        missingCount: missing,
        detail: `${alert.supplementMessage}；当前责任经办 ${ticket.responsibleShift} ${ticket.responsibleHandler} 还需补 ${missing} 次真实测量`,
      })
    }
  }
  return followups
}

/** 掉线重新打开后的核查入口：持久化状态 + 待补经办一目了然。 */
export function getReopenStatus(): {
  storageKey: string
  reopenedAt: string
  ticketCount: number
  tickets: RecheckTicket[]
  pendingHandlers: MeasurementFollowup[]
} {
  const tickets = reloadRecheckTickets()
  return {
    storageKey: TICKET_STORAGE_KEY,
    reopenedAt: nowIso(),
    ticketCount: tickets.length,
    tickets: clone(tickets),
    pendingHandlers: listPendingMeasurementFollowups(),
  }
}

/**
 * 查看原领取能否用真读数继续，或必须由新班接手。
 * 这是「风险评估凭复测依据办理」前的领取冲突核查。
 */
export function evaluateOriginalClaim(ticketNo: string): ClaimEvaluation {
  const ticket = getRecheckTicket(ticketNo)
  if (!ticket) throw new Error(`找不到复测票或查误原编号：${ticketNo}`)

  const basisMeasurements = getEffectiveMeasurements(ticket.treeCode)
  const mobileReadings = getMobileRecheckReadings(ticket.treeCode)
  const validRealReadings = ticketValidReadings(ticket)
  const blockers: string[] = []

  const transferred = ticket.claim.status === '已移交' || ticket.transfer !== null
  const checkSubmitted = ticket.checkRecord !== null
  const hasRealReadings = validRealReadings.length > 0 || basisMeasurements.length > 0

  if (!checkSubmitted && !transferred) {
    blockers.push(`旧班 ${ticket.claim.handler} 尚未提交原编号 ${ticket.checkNo} 的查误记录，需先核清四米误录`)
  }
  if (!hasRealReadings) {
    blockers.push('处置端没有可用于本次复测的有效真实读数')
  }

  const canContinue =
    !transferred && checkSubmitted && hasRealReadings && ticket.stage !== '复测闭环'
  const mustTransfer = transferred

  let nextAction: ClaimEvaluation['nextAction']
  let recommendation: string
  if (ticket.stage === '复测闭环') {
    nextAction = 'closed'
    recommendation = '本次复测已闭环，依据已用于风险评估'
  } else if (transferred) {
    nextAction = 'transfer-successor'
    recommendation = `原票已换给新班 ${ticket.successor.handler}，由接班人凭 8.0m/8.2m 有效读数继续办理`
  } else if (!checkSubmitted) {
    nextAction = 'submit-check'
    recommendation = `先由旧班 ${ticket.claim.handler} 提交查误记录；提交后可选择「旧班用真实读数继续」或「换票给接班人 ${ticket.successor.handler}」`
  } else if (canContinue) {
    nextAction = 'continue-old'
    recommendation =
      `查误记录已齐且有 ${validRealReadings.length || basisMeasurements.length} 次有效真实读数，` +
      `原领取可由旧班 ${ticket.claim.handler} 继续；如现场需要，也可换票给持有两份读数的新班 ${ticket.successor.handler}`
  } else {
    nextAction = 'transfer-successor'
    recommendation = `原领取不具备继续条件，应换票给新班 ${ticket.successor.handler} 接手`
  }

  return {
    ticketNo: ticket.ticketNo,
    checkNo: ticket.checkNo,
    treeCode: ticket.treeCode,
    treeCodeDisplay: normalizeTreeCode(ticket.treeCode),
    originalClaim: clone(ticket.claim),
    conflictActive: ticket.conflict.active,
    checkRecordSubmitted: checkSubmitted,
    checkRecord: ticket.checkRecord ? clone(ticket.checkRecord) : undefined,
    basisMeasurements: clone(basisMeasurements),
    mobileReadings: clone(mobileReadings),
    validRealReadings: clone(validRealReadings),
    effectiveCount: basisMeasurements.length,
    latestReading: basisMeasurements.length > 0 ? clone(basisMeasurements[basisMeasurements.length - 1]) : null,
    canContinueWithRealReadings: canContinue,
    mustTransferToSuccessor: mustTransfer,
    nextAction,
    recommendation,
    blockers,
    pendingHandlers: listPendingMeasurementFollowups().filter((f) => f.ticketNo === ticket.ticketNo),
  }
}

/**
 * 用原编号提交查误记录（核清原误录）。
 * 同一原编号重复重试不会重复建档；查误结论对风险结论的关联仍保持唯一。
 */
export function submitErrorCheck(
  ticketNo: string,
  input: { conclusion?: string; checker?: string; evidence?: string } = {},
): WorkflowResult {
  const ticket = getRecheckTicket(ticketNo)
  if (!ticket) return { ok: false, message: `找不到复测票或查误原编号：${ticketNo}`, code: 'TICKET_NOT_FOUND' }

  if (ticket.checkRecord) {
    ticket.checkRecord.retryCount += 1
    addEvent(ticket, '查误重试', ticket.checkRecord.checker, `用原编号 ${ticket.checkNo} 重试查误，记录已存在，不重复建档`)
    persistTicket(ticket)
    return {
      ok: true,
      duplicated: true,
      code: 'CHECK_EXISTS',
      message: `原编号 ${ticket.checkNo} 的查误记录已提交（重试 ${ticket.checkRecord.retryCount} 次），不会重复建档；该编号只能关联一次结论`,
      ticket: clone(ticket),
    } as WorkflowResult
  }

  const realText = ticket.readings
    .filter((r) => r.confirmed)
    .map((r) => r.raw)
    .join('、') || '8.0m、8.2m'
  const checker = input.checker?.trim() || ticket.claim.handler
  const conclusion =
    input.conclusion?.trim() ||
    `经现场核对，${ticket.originalReading} 记录为误录（测量/录入错误），已撤回；同一次移动复测的有效真实读数为 ${realText}（${ticket.successor.handler}，已确认）。原四米记录仅作为本次查误的历史证据，不再作为现行读数或预警依据。`
  const evidence =
    input.evidence?.trim() ||
    `历史材料：growth#${ticket.originalGrowthId}（${ticket.originalDate} 树高${ticket.originalReading}，状态已撤回）；` +
    `有效凭据：growth#7 8.0m、growth#8 8.2m（手机复测，林晚）；主管 ${ticket.supervisor.name} 裁决口径已记录。`

  ticket.checkRecord = {
    checkNo: ticket.checkNo,
    ticketNo: ticket.ticketNo,
    treeCode: ticket.treeCode,
    originalGrowthId: ticket.originalGrowthId,
    originalReading: ticket.originalReading,
    conclusion,
    evidence,
    checker,
    submittedAt: nowIso(),
    retryCount: 0,
  }
  if (ticket.stage === '冲突待裁决') ticket.stage = '查误已核清'
  addEvent(ticket, '查误记录提交', checker, `用原编号 ${ticket.checkNo} 核清 ${ticket.originalReading} 误录：${conclusion}`)
  persistTicket(ticket)
  return { ok: true, message: `查误记录已提交（原编号 ${ticket.checkNo}）：旧班 ${checker} 已完成原误录核清`, ticket: clone(ticket) }
}

/** 查找某查误原编号已经关联的风险结论（含 hazard 行上的编号引用）。 */
export function findConclusionsForCheck(checkNo: string): EntryRow[] {
  const ticket = listRecheckTickets().find((t) => t.checkNo === checkNo || t.ticketNo === checkNo)
  const linkedIds = new Set<number>(ticket?.linkedConclusionIds ?? [])
  return listRows('hazard').filter((h) => {
    if (String(h['依据编号'] ?? '') === checkNo || String(h['关联查误编号'] ?? '') === checkNo) {
      linkedIds.add(Number(h.id))
      return true
    }
    return linkedIds.has(Number(h.id))
  })
}

/**
 * 用原编号把查误与一条风险结论关联。
 * 同一原编号只能关联一次结论：重复关联同一条幂等返回；关联另一条则拒绝。
 */
export function linkHazardConclusion(checkNo: string, hazardId: number): WorkflowResult {
  const ticket = listRecheckTickets().find((t) => t.checkNo === checkNo || t.ticketNo === checkNo)
  if (!ticket) return { ok: false, message: `找不到原编号 ${checkNo} 对应的查误任务`, code: 'CHECK_NOT_FOUND' }

  const hazard = listRows('hazard').find((h) => Number(h.id) === Number(hazardId))
  if (!hazard) return { ok: false, message: `没有编号为 ${hazardId} 的风险评估结论`, code: 'HAZARD_NOT_FOUND' }

  const existing = findConclusionsForCheck(ticket.checkNo)
  const existingIds = existing.map((h) => Number(h.id))
  if (existingIds.includes(Number(hazardId))) {
    return {
      ok: true,
      alreadyLinked: true,
      message: `风险结论 #${hazardId} 已通过原编号 ${ticket.checkNo} 关联，重试不重复关联`,
      ticket: clone(ticket),
    }
  }
  if (existingIds.length > 0 || ticket.linkedConclusionIds.length > 0) {
    const linked = ticket.linkedConclusionIds[0] ?? existingIds[0]
    return {
      ok: false,
      code: 'CHECK_LINK_ONCE',
      message: `用原编号 ${ticket.checkNo} 重试查误只能关联一次结论：已关联风险结论 #${linked}（${String(
        listRows('hazard').find((h) => Number(h.id) === linked)?.['风险件编号'] ?? '',
      )}），不能再关联 #${hazardId}`,
      ticket: clone(ticket),
    }
  }

  // 落关联：写回 hazard 行与票。
  const hazardRows = listRows('hazard')
  const idx = hazardRows.findIndex((h) => Number(h.id) === Number(hazardId))
  hazardRows[idx] = {
    ...hazardRows[idx],
    '关联查误编号': ticket.checkNo,
    '查误关联状态': '已关联',
  }
  saveRows('hazard', hazardRows)
  ticket.linkedConclusionIds.push(Number(hazardId))
  addEvent(ticket, '查误关联结论', '处置端', `原编号 ${ticket.checkNo} 关联风险结论 #${hazardId}（唯一关联）`)
  persistTicket(ticket)
  return { ok: true, message: `原编号 ${ticket.checkNo} 已关联风险结论 #${hazardId}（仅此一次）`, ticket: clone(ticket) }
}

/** 路径一：旧班核清误录后，用真实读数继续本次复测。 */
export function continueWithOriginalClaim(ticketNo: string, actor?: string): WorkflowResult {
  const ticket = getRecheckTicket(ticketNo)
  if (!ticket) return { ok: false, message: `找不到复测票：${ticketNo}`, code: 'TICKET_NOT_FOUND' }
  if (ticket.claim.status === '已移交' || ticket.transfer) {
    return { ok: false, message: '原票已换给接班人，原领取不能再继续，请由新班办理', code: 'ALREADY_TRANSFERRED', ticket: clone(ticket) }
  }
  if (!ticket.checkRecord) {
    return { ok: false, message: '旧班需先提交查误记录核清四米误录，才能用真实读数继续本次复测', code: 'CHECK_RECORD_REQUIRED', ticket: clone(ticket) }
  }
  const real = ticketValidReadings(ticket)
  if (real.length === 0 && getEffectiveMeasurements(ticket.treeCode).length === 0) {
    return { ok: false, message: '尚无可用于继续复测的有效真实读数', code: 'NO_VALID_READING', ticket: clone(ticket) }
  }

  ticket.claim.status = '继续有效'
  ticket.responsibleHandler = ticket.claim.handler
  ticket.responsibleShift = ticket.claim.shift
  ticket.stage = '旧班继续办理'
  ticket.conflict.active = false
  ticket.conflict.resolvedAt = nowIso()
  ticket.conflict.resolution = `旧班 ${ticket.claim.handler} 已交查误记录，核清 ${ticket.originalReading} 误录后，用 ${real.map((r) => r.raw).join('、') || '有效读数'} 继续本次复测`
  addEvent(ticket, '原领取继续', actor || ticket.claim.handler, ticket.conflict.resolution)
  persistTicket(ticket)
  return { ok: true, message: `原领取有效：旧班 ${ticket.claim.handler} 已凭查误记录与真实读数继续树23本次复测`, ticket: clone(ticket) }
}

/** 路径二：把原票换给持有两份有效读数的接班人（旧班只需交查误记录）。 */
export function transferTicketToSuccessor(
  ticketNo: string,
  input: { actor?: string; note?: string } = {},
): WorkflowResult {
  const ticket = getRecheckTicket(ticketNo)
  if (!ticket) return { ok: false, message: `找不到复测票：${ticketNo}`, code: 'TICKET_NOT_FOUND' }
  if (ticket.transfer) {
    return { ok: true, code: 'ALREADY_TRANSFERRED', message: `原票已于 ${ticket.transfer.transferredAt} 换给 ${ticket.transfer.toHandler}`, ticket: clone(ticket) }
  }
  if (!ticket.checkRecord) {
    return { ok: false, message: '换票前旧班需先交查误记录（旧班在本流程中只需交查误记录）', code: 'CHECK_RECORD_REQUIRED', ticket: clone(ticket) }
  }
  const real = ticketValidReadings(ticket)
  if (real.length < 2) {
    return { ok: false, message: `接班人须持有两份有效读数（当前票内有效读数 ${real.length} 份），暂不能换票`, code: 'READINGS_INSUFFICIENT', ticket: clone(ticket) }
  }

  ticket.transfer = {
    fromHandler: ticket.claim.handler,
    fromShift: ticket.claim.shift,
    toHandler: ticket.successor.handler,
    toShift: ticket.successor.shift,
    transferredAt: nowIso(),
    note: input.note?.trim() || ticket.successor.note,
  }
  ticket.claim.status = '已移交'
  ticket.responsibleHandler = ticket.successor.handler
  ticket.responsibleShift = ticket.successor.shift
  ticket.stage = '已换票新班办理'
  ticket.conflict.active = false
  ticket.conflict.resolvedAt = ticket.transfer.transferredAt
  ticket.conflict.resolution = `按主管裁决从原票换给新班 ${ticket.successor.handler}（持有 8.0m、8.2m 两份有效读数）；旧班 ${ticket.claim.handler} 已交查误记录`
  addEvent(ticket, '换票移交', input.actor || '马主管（现场主管）', ticket.conflict.resolution)
  persistTicket(ticket)
  return { ok: true, message: `原票已换给新班 ${ticket.successor.handler}；旧班 ${ticket.claim.handler} 仅保留查误记录交付义务`, ticket: clone(ticket) }
}

/** 闭环本次复测（依据已实际办理风险确认后调用）。 */
export function closeRecheckTicket(ticketNo: string, actor = '处置端'): WorkflowResult {
  const ticket = getRecheckTicket(ticketNo)
  if (!ticket) return { ok: false, message: `找不到复测票：${ticketNo}`, code: 'TICKET_NOT_FOUND' }
  ticket.stage = '复测闭环'
  addEvent(ticket, '复测闭环', actor, '生长复测依据已用于树23风险评估的实际办理')
  persistTicket(ticket)
  return { ok: true, message: `复测票 ${ticket.ticketNo} 已闭环`, ticket: clone(ticket) }
}

/** 供页面使用的树 23 现行预警快照（与生长监测列表完全同口径）。 */
export function getTree23Alert() {
  return analyzeGrowth(SCENARIO_TREE_CODE)
}
