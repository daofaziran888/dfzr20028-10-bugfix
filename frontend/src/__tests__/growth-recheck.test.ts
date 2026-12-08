import { describe, it, expect, beforeEach } from 'vitest'
import { resetRows, saveRows, listRows } from '@/data/local-store'
import {
  analyzeGrowth,
  batchAnalyzeGrowth,
  assertAlertCanDriveHazard,
  getEffectiveMeasurements,
  getLatestEffectiveMeasurement,
  getGrowthTimeline,
  generateDashboard,
  resetGrowthRecheckScenario,
  getReopenStatus,
  evaluateOriginalClaim,
  submitErrorCheck,
  linkHazardConclusion,
  continueWithOriginalClaim,
  transferTicketToSuccessor,
  closeRecheckTicket,
  listPendingMeasurementFollowups,
  saveRecheckTickets,
  reloadRecheckTickets,
  getHazardGrowthBasis,
  createHazardFromGrowthBasis,
  listUnclaimedRiskCases,
  claimRiskCase,
  withdrawHistoricalHazardConclusion,
  confirmHazardWithBasis,
  SCENARIO_TICKET_NO,
  SCENARIO_CHECK_NO,
} from '@/business'
import type { RecheckTicket } from '@/business'

function resetAll() {
  resetRows('growth')
  resetRows('hazard')
  resetGrowthRecheckScenario()
}

describe('树23 生长监测：撤回误录不再充当最新读数', () => {
  beforeEach(resetAll)

  it('最新有效读数是 8.2m，已撤回的 4m 被剔除并保留为历史证据', () => {
    const alert = analyzeGrowth('TREE-023')
    expect(alert.latest).not.toBeNull()
    expect(alert.latest?.height).toBeCloseTo(8.2)
    expect(alert.latest?.id).toBe(8)
    expect(alert.latestHeight).toBeCloseTo(8.2)

    expect(alert.effectiveMeasurements.map((m) => m.id)).toEqual([4, 5, 7, 8])
    expect(alert.withdrawnMeasurements.map((m) => m.id)).toEqual([6])
    expect(alert.withdrawnMeasurements[0].height).toBeCloseTo(4)
    expect(alert.withdrawnDates).toEqual(['2025-12-01'])
    expect(alert.basisClean).toBe(true)
    expect(alert.basisState).toBe('充足')

    // 真实读数趋势健康，四米误录不再制造现行警告
    expect(alert.warnings).toEqual([])
    expect(alert.severity).toBe('正常')

    // 编号写法兼容：23 / 树23 / TREE-23 都能定位同一棵树
    expect(analyzeGrowth('23').latest?.height).toBeCloseTo(8.2)
    expect(getLatestEffectiveMeasurement('树23')?.id).toBe(8)
    expect(getEffectiveMeasurements('TREE-23').length).toBe(4)
  })

  it('批量预警与单树口径一致，树23 不再出现在预警列表', () => {
    const alerts = batchAnalyzeGrowth()
    const codes = alerts.map((a) => a.treeCode)
    expect(codes).not.toContain('TREE-023')
    // TREE-002 只有一次有效测量，按待补信息处理
    const t002 = alerts.find((a) => a.treeCode === 'TREE-002')
    expect(t002?.needSupplement).toBe(true)
    expect(t002?.supplementMessage).toContain('待补信息')

    // 看板预警数与列表使用同一引擎
    expect(generateDashboard().alerts.growthWarnings).toBe(alerts.length)
  })

  it('有效测量只剩一次时给出待补信息', () => {
    saveRows('growth', [
      {
        id: 100, status: '已确认', pending: false, abnormal: false,
        树木编号: 'TREE-099', 测量日期: '2025-12-01', 树高: '8.0m',
        胸径: '120cm', 冠幅: '8m×7m', 新梢长度: '10cm', 测量员: '赵实',
      },
      {
        id: 101, status: '已撤回', pending: false, abnormal: true,
        树木编号: 'TREE-099', 测量日期: '2025-11-20', 树高: '4.0m', 测量员: '赵实',
      },
    ])
    const alert = analyzeGrowth('TREE-099')
    expect(alert.effectiveMeasurements.length).toBe(1)
    expect(alert.basisState).toBe('待补信息')
    expect(alert.needSupplement).toBe(true)
    expect(alert.supplementMessage).toContain('待补信息')
    expect(alert.supplementMessage).toContain('只剩 1 次')
    expect(alert.severity).toBe('注意')
    expect(batchAnalyzeGrowth().some((a) => a.treeCode === 'TREE-099')).toBe(true)

    // 全部撤回时为无有效测量
    saveRows('growth', [
      { id: 102, status: '已撤回', pending: false, abnormal: true, 树木编号: 'TREE-098', 测量日期: '2025-12-01', 树高: '4m' },
    ])
    const empty = analyzeGrowth('TREE-098')
    expect(empty.basisState).toBe('无有效测量')
    expect(empty.needSupplement).toBe(true)
  })

  it('生长时间线保留撤回记录但明确标注为历史证据', () => {
    const timeline = getGrowthTimeline('TREE-023')
    expect(timeline.length).toBe(5)
    const withdrawn = timeline.find((e) => e.rowId === 6)
    expect(withdrawn?.withdrawn).toBe(true)
    expect(withdrawn?.detail).toContain('已撤回·误录历史证据')
    const latest = timeline.find((e) => e.rowId === 8)
    expect(latest?.withdrawn).toBe(false)
  })
})

describe('树23 风险评估闸门与历史结论', () => {
  beforeEach(resetAll)

  it('四米污染的现行预警被拦截，有效依据可开风险件', () => {
    const view = getHazardGrowthBasis('TREE-023')
    expect(view.canCreate).toBe(true)
    expect(view.basisText).toContain('8.2m')
    expect(view.basisText).toContain('已撤回误录')
    expect(view.blockers).toEqual([])

    // 合成一个仍显示四米、依据不干净的旧预警
    const stale = { ...analyzeGrowth('TREE-023'), basisClean: false }
    const gate = assertAlertCanDriveHazard(stale)
    expect(gate.ok).toBe(false)
    expect(gate.reason).toContain('已撤回')

    // 只有一次有效测量时不能凭预警直接触发评估
    saveRows('growth', [
      { id: 200, status: '已确认', pending: false, abnormal: false, 树木编号: 'TREE-077', 测量日期: '2025-12-01', 树高: '9m' },
      { id: 201, status: '已撤回', pending: false, abnormal: true, 树木编号: 'TREE-077', 测量日期: '2025-11-01', 树高: '3m' },
    ])
    const blocked = createHazardFromGrowthBasis({ treeCode: 'TREE-077' })
    expect(blocked.ok).toBe(false)
    expect(blocked.message).toContain('待补信息')
  })

  it('凭树23复测依据另开的新风险件默认为未领取，依据快照不含四米作为有效依据', () => {
    const result = createHazardFromGrowthBasis({
      treeCode: 'TREE-023',
      ticketNo: SCENARIO_TICKET_NO,
    })
    expect(result.ok).toBe(true)
    expect(result.hazardId).toBe(3)
    expect(result.riskCaseNo).toBe('RISK-23-003')

    const created = listRows('hazard').find((h) => Number(h.id) === 3)!
    expect(created['领取状态']).toBe('未领取')
    expect(created['依据测量ids']).toBe('4,5,7,8')
    expect(String(created['评估依据'])).toContain('8.0m')
    expect(String(created['评估依据'])).toContain('8.2m')
    // 四米只出现在「已撤回误录…不纳入依据」的说明里
    expect(String(created['评估依据'])).toContain('不纳入评估依据')

    const unclaimed = listUnclaimedRiskCases()
    expect(unclaimed.map((h) => Number(h.id))).toContain(3)

    const claimed = claimRiskCase(3, '周巡检')
    expect(claimed.ok).toBe(true)
    expect(listUnclaimedRiskCases().map((h) => Number(h.id))).not.toContain(3)
    expect(claimRiskCase(3, '另一人').ok).toBe(false)
  })

  it('新风险件依据干净可以确认；含撤回测量的结论禁止确认', () => {
    const created = createHazardFromGrowthBasis({ treeCode: 'TREE-023' })
    expect(created.ok).toBe(true)
    const confirmed = confirmHazardWithBasis(created.hazardId!)
    expect(confirmed.ok).toBe(true)
    const row = listRows('hazard').find((h) => Number(h.id) === created.hazardId)!
    expect(row.status).toBe('已确认')
    expect(row['确认依据校验']).toContain('通过')

    // 历史四米结论 #2 已是撤回态，不能再确认
    const old = confirmHazardWithBasis(2)
    expect(old.ok).toBe(false)
    expect(old.message).toContain('已撤回')

    // 构造一条仍待确认但依据指向已撤回 growth#6 的结论
    const hazards = listRows('hazard')
    hazards.push({
      id: 9, status: '待确认', pending: true, abnormal: false,
      树木编号: 'TREE-023', 评估日期: '2025-12-08', 风险类别: '生长异常风险',
      风险等级: '高', 评估依据: '4米', 评估人: 'X', 建议措施: '',
      依据测量ids: '6',
    })
    saveRows('hazard', hazards)
    const contaminated = confirmHazardWithBasis(9)
    expect(contaminated.ok).toBe(false)
    expect(contaminated.message).toContain('已撤回误录')
    expect(contaminated.message).toContain('4.0m')
  })

  it('早先四米风险结论保留当时材料并标出撤回（幂等）', () => {
    // #2 种子里已经是撤回标记态
    const again = withdrawHistoricalHazardConclusion(2)
    expect(again.ok).toBe(true)

    const hazards = listRows('hazard')
    hazards.push({
      id: 10, status: '已确认', pending: false, abnormal: false,
      树木编号: 'TREE-023', 评估日期: '2025-12-02', 风险类别: '生长异常风险',
      风险等级: '高',
      评估依据: '当时材料：树高4.0m骤降，建议现场核对（原文保持不变）',
      评估人: '李专家', 建议措施: '支撑加固', 依据测量ids: '6',
    })
    saveRows('hazard', hazards)
    const res = withdrawHistoricalHazardConclusion(10)
    expect(res.ok).toBe(true)
    const row = listRows('hazard').find((h) => Number(h.id) === 10)!
    expect(row.status).toBe('已撤回')
    expect(row.abnormal).toBe(true)
    expect(String(row['评估依据'])).toContain('原文保持不变')
    expect(String(row['撤回标记'])).toContain('4 米测量已撤回')
    expect(row['历史结论保留']).toBe('是')
  })
})

describe('树23 复测票：原领取冲突、查误与换票', () => {
  beforeEach(resetAll)

  it('初始状态：原领取在撤回前已发生，查误记录未交，系统要求先查误', () => {
    const eval0 = evaluateOriginalClaim(SCENARIO_TICKET_NO)
    expect(eval0.conflictActive).toBe(true)
    expect(eval0.originalClaim.handler).toBe('陈守义')
    expect(eval0.originalClaim.shift).toBe('旧班')
    expect(eval0.originalClaim.beforeWithdrawal).toBe(true)
    expect(eval0.checkRecordSubmitted).toBe(false)
    expect(eval0.nextAction).toBe('submit-check')
    expect(eval0.canContinueWithRealReadings).toBe(false)
    expect(eval0.blockers.join('')).toContain(SCENARIO_CHECK_NO)
    expect(eval0.validRealReadings.map((r) => r.growthId)).toEqual([7, 8])
    expect(eval0.mobileReadings.map((m) => m.id)).toEqual([7, 8])

    const reopen = getReopenStatus()
    expect(reopen.ticketCount).toBe(1)
    expect(reopen.pendingHandlers.some((f) => f.handler === '陈守义' && f.obligation === '交查误记录')).toBe(true)
  })

  it('未交查误记录前，旧班不能继续、也不能换票', () => {
    expect(continueWithOriginalClaim(SCENARIO_TICKET_NO).ok).toBe(false)
    const transfer = transferTicketToSuccessor(SCENARIO_TICKET_NO)
    expect(transfer.ok).toBe(false)
    expect(transfer.code).toBe('CHECK_RECORD_REQUIRED')
  })

  it('提交查误记录用原编号幂等，重试不重复建档', () => {
    const first = submitErrorCheck(SCENARIO_TICKET_NO, { checker: '陈守义' })
    expect(first.ok).toBe(true)
    let ticket = evaluateOriginalClaim(SCENARIO_TICKET_NO)
    expect(ticket.checkRecordSubmitted).toBe(true)
    expect(ticket.checkRecord?.checkNo).toBe(SCENARIO_CHECK_NO)
    expect(ticket.checkRecord?.originalGrowthId).toBe(6)
    expect(ticket.checkRecord?.conclusion).toContain('误录')

    const retry = submitErrorCheck(SCENARIO_TICKET_NO)
    expect(retry.ok).toBe(true)
    expect((retry as { duplicated?: boolean }).duplicated).toBe(true)
    ticket = evaluateOriginalClaim(SCENARIO_TICKET_NO)
    expect(ticket.checkRecord?.retryCount).toBe(1)
  })

  it('用原编号重试查误只能关联一次结论（种子四米结论 #2 已关联）', () => {
    // 同一条结论重复关联：幂等
    const same = linkHazardConclusion(SCENARIO_CHECK_NO, 2)
    expect(same.ok).toBe(true)
    expect((same as { alreadyLinked?: boolean }).alreadyLinked).toBe(true)

    // 先开一条新风险件 #3，再试图用同一原编号关联它 → 拒绝
    const opened = createHazardFromGrowthBasis({ treeCode: 'TREE-023' })
    expect(opened.ok).toBe(true)
    const second = linkHazardConclusion(SCENARIO_CHECK_NO, opened.hazardId!)
    expect(second.ok).toBe(false)
    expect(second.code).toBe('CHECK_LINK_ONCE')
    expect(second.message).toContain('#2')

    // hazard#2 上的编号引用保持唯一
    const h2 = listRows('hazard').find((h) => Number(h.id) === 2)!
    expect(String(h2['关联查误编号'])).toBe(SCENARIO_CHECK_NO)
    const h3 = listRows('hazard').find((h) => Number(h.id) === opened.hazardId)!
    expect(h3['关联查误编号']).toBeUndefined()
  })

  it('路径一：旧班交查误后可用真实读数继续原领取，冲突解除', () => {
    submitErrorCheck(SCENARIO_TICKET_NO)
    const eval1 = evaluateOriginalClaim(SCENARIO_TICKET_NO)
    expect(eval1.nextAction).toBe('continue-old')
    expect(eval1.canContinueWithRealReadings).toBe(true)
    expect(eval1.mustTransferToSuccessor).toBe(false)

    const cont = continueWithOriginalClaim(SCENARIO_TICKET_NO)
    expect(cont.ok).toBe(true)
    const ticket = (cont.ticket as RecheckTicket)
    expect(ticket.stage).toBe('旧班继续办理')
    expect(ticket.claim.status).toBe('继续有效')
    expect(ticket.conflict.active).toBe(false)
    expect(ticket.responsibleHandler).toBe('陈守义')

    // 依据实际办理树23确认并闭环
    const risk = createHazardFromGrowthBasis({ treeCode: 'TREE-023', ticketNo: SCENARIO_TICKET_NO })
    expect(risk.ok).toBe(true)
    expect(confirmHazardWithBasis(risk.hazardId!).ok).toBe(true)
    expect(closeRecheckTicket(SCENARIO_TICKET_NO).ok).toBe(true)
    expect(evaluateOriginalClaim(SCENARIO_TICKET_NO).nextAction).toBe('closed')
  })

  it('路径二：原票换给有两份有效读数的新班，旧班只剩查误记录交付', () => {
    submitErrorCheck(SCENARIO_TICKET_NO)
    const transferred = transferTicketToSuccessor(SCENARIO_TICKET_NO)
    expect(transferred.ok).toBe(true)
    const ticket = transferred.ticket as RecheckTicket
    expect(ticket.stage).toBe('已换票新班办理')
    expect(ticket.claim.status).toBe('已移交')
    expect(ticket.transfer?.toHandler).toBe('林晚')
    expect(ticket.transfer?.fromHandler).toBe('陈守义')
    expect(ticket.responsibleHandler).toBe('林晚')
    expect(ticket.conflict.active).toBe(false)

    const eval2 = evaluateOriginalClaim(SCENARIO_TICKET_NO)
    expect(eval2.mustTransferToSuccessor).toBe(true)
    expect(eval2.nextAction).toBe('transfer-successor')
    // 原领取已移交，旧班不能再继续
    expect(continueWithOriginalClaim(SCENARIO_TICKET_NO).ok).toBe(false)
    // 重复换票幂等
    expect(transferTicketToSuccessor(SCENARIO_TICKET_NO).ok).toBe(true)
  })

  it('接班人有效读数不足两份时不允许换票', () => {
    const tickets = resetGrowthRecheckScenario()
    const custom: RecheckTicket = {
      ...tickets[0],
      ticketNo: 'RC-CUSTOM',
      checkNo: 'CHECK-CUSTOM',
      linkedConclusionIds: [],
      readings: [tickets[0].readings[0]], // 只保留 8.0m 一份
      checkRecord: {
        checkNo: 'CHECK-CUSTOM',
        ticketNo: 'RC-CUSTOM',
        treeCode: 'TREE-023',
        originalGrowthId: 6,
        originalReading: '4.0m',
        conclusion: '四米为误录',
        evidence: '查误证据',
        checker: '陈守义',
        submittedAt: new Date().toISOString(),
        retryCount: 0,
      },
    }
    saveRecheckTickets([custom])
    const res = transferTicketToSuccessor('RC-CUSTOM')
    expect(res.ok).toBe(false)
    expect(res.code).toBe('READINGS_INSUFFICIENT')
  })
})

describe('掉线重开：待补真实测量的经办可查且持久化', () => {
  beforeEach(resetAll)

  it('重开后仍能查到谁还要补真实测量，状态来自 localStorage', () => {
    // 造一张树 TREE-099 的票：只有一次有效测量，责任经办是旧班周实
    const seed = resetGrowthRecheckScenario()
    const custom: RecheckTicket = {
      ...seed[0],
      ticketNo: 'RC-099',
      checkNo: 'CHECK-099',
      treeCode: 'TREE-099',
      title: '树99复测票',
      originalGrowthId: 900,
      readings: [],
      checkRecord: null,
      linkedConclusionIds: [],
      transfer: null,
      claim: { ...seed[0].claim, handler: '周实', claimedAt: '2025-12-01T10:00:00+08:00' },
      responsibleHandler: '周实',
      responsibleShift: '旧班',
      stage: '冲突待裁决',
    }
    saveRecheckTickets([custom])

    // 树99 只有一条有效测量（另一条已撤回）
    saveRows('growth', [
      { id: 300, status: '已确认', pending: false, abnormal: false, 树木编号: 'TREE-099', 测量日期: '2025-12-01', 树高: '8m', 测量员: '周实' },
      { id: 301, status: '已撤回', pending: false, abnormal: true, 树木编号: 'TREE-099', 测量日期: '2025-11-20', 树高: '4m', 测量员: '周实' },
    ])

    // 模拟掉线后重新打开页面：从 localStorage 重读票状态
    const reopened = reloadRecheckTickets()
    expect(reopened.map((t) => t.ticketNo)).toContain('RC-099')

    const followups = listPendingMeasurementFollowups()
    const measure = followups.find((f) => f.ticketNo === 'RC-099' && f.obligation === '补真实测量')
    expect(measure).toBeTruthy()
    expect(measure?.handler).toBe('周实')
    expect(measure?.missingCount).toBe(1)

    const status = getReopenStatus()
    expect(status.pendingHandlers.some((f) => f.handler === '周实' && f.obligation === '补真实测量')).toBe(true)
    // 同时旧班还欠查误记录
    expect(status.pendingHandlers.some((f) => f.handler === '周实' && f.obligation === '交查误记录')).toBe(true)

    // 补来第二次真实测量并确认后，补测义务消失（重开口径实时重算）
    const rows = listRows('growth')
    rows.push({ id: 302, status: '已确认', pending: false, abnormal: false, 树木编号: 'TREE-099', 测量日期: '2025-12-08', 树高: '8.1m', 测量员: '周实' })
    saveRows('growth', rows)
    expect(listPendingMeasurementFollowups().some((f) => f.ticketNo === 'RC-099' && f.obligation === '补真实测量')).toBe(false)
  })
})
