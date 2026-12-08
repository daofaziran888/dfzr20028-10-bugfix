/**
 * 风险评估与生长复测依据的联动闸门。
 *
 * 风险评估页面展示的有效测量必须与生长监测列表的警告同口径
 * （@/business/growth-basis）：已撤回的四米误录不能直接触发新风险
 * 评估；树 23 的新风险件凭 8 米 / 8.2 米等有效复测依据开立，
 * 且默认是「未领取」的新风险件。早先凭四米签出的结论保留当时材料，
 * 仅标出撤回。
 */
import { listRows, saveRows } from '@/data/local-store'
import type { ActionResult, EntryRow } from '@/data/types'
import { runAction } from '@/api/local-service'
import { analyzeGrowth, assertAlertCanDriveHazard, type GrowthAlert } from './growth-alert'
import { buildBasisText, normalizeTreeCode } from './growth-basis'

export interface HazardBasisView {
  treeCode: string
  alert: GrowthAlert
  basisText: string
  canCreate: boolean
  blockers: string[]
  effectiveCount: number
  latestHeight: number
}

/** 风险评估页面读取某棵树的生长复测依据（与预警列表同源）。 */
export function getHazardGrowthBasis(treeCode: string): HazardBasisView {
  const alert = analyzeGrowth(treeCode)
  const gate = assertAlertCanDriveHazard(alert)
  const blockers: string[] = []
  if (!gate.ok) blockers.push(gate.reason)
  return {
    treeCode: alert.treeCode,
    alert,
    basisText: buildBasisText(treeCode),
    canCreate: gate.ok,
    blockers,
    effectiveCount: alert.effectiveMeasurements.length,
    latestHeight: alert.latestHeight,
  }
}

export interface CreateHazardFromBasisInput {
  treeCode: string
  风险类别?: string
  风险等级?: string
  评估人?: string
  建议措施?: string
  评估日期?: string
  /** 指定领取人时开立即已领取；默认另开「未领取」新风险件 */
  领取人?: string
  ticketNo?: string
}

export type CreateHazardResult = ActionResult & { hazardId?: number; riskCaseNo?: string }

/**
 * 凭生长复测有效依据开立新风险评估（新风险件）。
 * 若现行预警仍基于已撤回的四米误录、或有效测量不足，一律拒绝。
 */
export function createHazardFromGrowthBasis(input: CreateHazardFromBasisInput): CreateHazardResult {
  const view = getHazardGrowthBasis(input.treeCode)
  if (!view.canCreate) {
    return { ok: false, message: `无法开立风险件：${view.blockers.join('；')}` }
  }

  const rows = listRows('hazard')
  const id = Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
  const today = input.评估日期 || new Date().toISOString().slice(0, 10)
  const code = normalizeTreeCode(input.treeCode)
  const num = code.match(/\d+/)?.[0] ?? String(id)
  const riskCaseNo = `RISK-${String(Number(num)).padStart(2, '0')}-${String(id).padStart(3, '0')}`
  const basisIds = view.alert.effectiveMeasurements.map((m) => m.id).join(',')
  const claimed = Boolean(input.领取人?.trim())

  const entry: EntryRow = {
    id,
    ...Object.fromEntries(
      ['树木编号', '评估日期', '风险类别', '风险等级', '评估依据', '评估人', '建议措施'].map((field) => [
        field,
        '',
      ]),
    ),
    树木编号: code,
    评估日期: today,
    风险类别: input.风险类别?.trim() || '生长复测异常风险',
    风险等级: input.风险等级?.trim() || '中',
    评估依据: view.basisText,
    评估人: input.评估人?.trim() || '风险评估组',
    建议措施:
      input.建议措施?.trim() ||
      '依据手机复测有效读数复核树势与测点，必要时现场支撑、复检并跟踪',
    status: '草稿',
    pending: true,
    abnormal: false,
    风险件编号: riskCaseNo,
    领取状态: claimed ? '已领取' : '未领取',
    领取人: claimed ? (input.领取人 as string).trim() : '',
    领取时间: claimed ? new Date().toISOString() : '',
    依据类型: '生长复测有效测量',
    依据测量ids: basisIds,
    依据预警等级: view.alert.severity,
    关联复测票: input.ticketNo ?? '',
    创建来源: '生长监测现行预警→风险评估闸门',
  }

  saveRows('hazard', [...rows, entry])
  return {
    ok: true,
    message: `已凭生长复测有效依据开立新风险件 ${riskCaseNo}，领取状态「${entry['领取状态']}」；已撤回的四米预警不会触发本评估`,
    hazardId: id,
    riskCaseNo,
  }
}

/** 全部风险件（带领取状态的工作流视图）。 */
export function listRiskCases(): EntryRow[] {
  return listRows('hazard')
    .filter((row) => Boolean(row['风险件编号']))
    .sort((a, b) => Number(a.id) - Number(b.id))
}

/** 尚未领取的新风险件。 */
export function listUnclaimedRiskCases(): EntryRow[] {
  return listRiskCases().filter((row) => String(row['领取状态'] ?? '未领取') === '未领取')
}

/** 经办人领取风险件。 */
export function claimRiskCase(hazardId: number, handler: string): ActionResult {
  const name = handler?.trim()
  if (!name) return { ok: false, message: '请填写领取经办人' }
  const rows = listRows('hazard')
  const index = rows.findIndex((row) => Number(row.id) === Number(hazardId))
  if (index < 0) return { ok: false, message: `没有编号为 ${hazardId} 的风险件` }
  const row = rows[index]
  if (String(row['领取状态'] ?? '未领取') === '已领取') {
    if (String(row['领取人'] ?? '') === name) {
      return { ok: true, message: `风险件 ${String(row['风险件编号'])} 已由 ${name} 领取` }
    }
    return { ok: false, message: `风险件 ${String(row['风险件编号'])} 已被 ${String(row['领取人'])} 领取` }
  }
  rows[index] = {
    ...row,
    领取状态: '已领取',
    领取人: name,
    领取时间: new Date().toISOString(),
  }
  saveRows('hazard', rows)
  return { ok: true, message: `经办人 ${name} 已领取风险件 ${String(row['风险件编号'])}` }
}

/**
 * 把早先凭四米签出的风险结论标出撤回：
 * 评估依据等当时材料原样保留，只追加撤回标记，不再作为现行依据。
 */
export function withdrawHistoricalHazardConclusion(
  hazardId: number,
  reason = '依据的 4 米测量已撤回（误录）；评估材料按当时状态保留，结论标出撤回，不再作为现行预警/评估依据',
): ActionResult {
  const rows = listRows('hazard')
  const index = rows.findIndex((row) => Number(row.id) === Number(hazardId))
  if (index < 0) return { ok: false, message: `没有编号为 ${hazardId} 的风险评估` }
  const row = rows[index]
  if (String(row.status) === '已撤回' && String(row['撤回标记']) !== '') {
    return { ok: true, message: `风险结论 #${hazardId} 已标注撤回并保留当时材料` }
  }
  rows[index] = {
    ...row,
    status: '已撤回',
    pending: false,
    abnormal: true,
    撤回标记: reason,
    撤回原因: reason,
    撤回时间: new Date().toISOString().slice(0, 10),
    历史结论保留: '是',
  }
  saveRows('hazard', rows)
  return { ok: true, message: `早先四米风险结论 #${hazardId} 已标出撤回，当时评估材料原样保留` }
}

/** 确认风险评估前校验依据：依据中若含已撤回测量则禁止确认。 */
export function confirmHazardWithBasis(hazardId: number): ActionResult & { basisCheck?: string } {
  const row = listRows('hazard').find((h) => Number(h.id) === Number(hazardId))
  if (!row) return { ok: false, message: `没有编号为 ${hazardId} 的风险评估` }
  if (String(row.status) === '已撤回') {
    return { ok: false, message: '该风险结论已撤回（历史材料保留），不能再确认；请凭有效复测依据另开新风险件' }
  }

  const basisIds = String(row['依据测量ids'] ?? '')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0)
  if (basisIds.length > 0) {
    const growth = listRows('growth')
    const contaminated = basisIds
      .map((id) => growth.find((g) => Number(g.id) === id))
      .filter((g): g is EntryRow => Boolean(g) && String(g?.status) === '已撤回')
    if (contaminated.length > 0) {
      const detail = contaminated
        .map((g) => `growth#${Number(g.id)}（${String(g['树高'])}）`)
        .join('、')
      return {
        ok: false,
        message: `风险结论依据含已撤回误录 ${detail}，不得确认；请以生长复测有效测量重新开立风险评估`,
      }
    }
  }

  const result = runAction('hazard', Number(hazardId), '提交风险评估')
  if (!result.ok) return result
  const rows = listRows('hazard')
  const idx = rows.findIndex((h) => Number(h.id) === Number(hazardId))
  if (idx >= 0) {
    rows[idx] = { ...rows[idx], 确认依据校验: '通过（有效测量口径与生长监测列表一致）' }
    saveRows('hazard', rows)
  }
  return { ...result, basisCheck: '通过' }
}
