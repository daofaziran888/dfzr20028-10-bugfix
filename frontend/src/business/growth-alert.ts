/**
 * 生长监测自动判定：年增长低于阈值自动警告。
 *
 * 关键口径：已撤回的测量是误录（例如树 23 的 4 米），只能作为查误
 * 历史证据，必须从最新读数、趋势对比和预警判定中剔除。生长监测列表
 * 的警告与风险评估页面的有效测量因此共用 @/business/growth-basis。
 */
import {
  BASIS_NEED_SUPPLEMENT,
  BASIS_EMPTY,
  basisStateFor,
  getEffectiveMeasurements,
  getGrowthRows,
  getWithdrawnMeasurements,
  type BasisState,
  type EffectiveMeasurement,
} from './growth-basis'

const HEIGHT_GROWTH_THRESHOLD = 0.05  // 年增长低于5cm警告（树高单位 m）
const DBH_GROWTH_THRESHOLD = 0.5      // 胸径年增长低于0.5cm警告
const CROWN_GROWTH_THRESHOLD = 0.1    // 冠幅年增长低于0.1m警告

export type GrowthSeverity = '正常' | '注意' | '警告'

export interface GrowthAlert {
  treeCode: string
  /** 参与预警计算的有效测量日期（已剔除撤回记录） */
  measureDates: string[]
  /** 全部测量日期（含已撤回，供历史追溯） */
  allMeasureDates: string[]
  /** 被剔除的已撤回测量日期 */
  withdrawnDates: string[]
  /** 有效测量明细 */
  effectiveMeasurements: EffectiveMeasurement[]
  /** 已撤回测量明细（历史证据） */
  withdrawnMeasurements: EffectiveMeasurement[]
  /** 最新一条有效读数（撤回的 4 米不可能出现在这里） */
  latest: EffectiveMeasurement | null
  latestHeight: number
  heightChange: number
  dbhChange: number
  crownChange: number
  warnings: string[]
  severity: GrowthSeverity
  /** 依据充分性：充足 / 待补信息 / 无有效测量 */
  basisState: BasisState
  /** 有效测量只剩一次或为零时为 true，需要经办人补真实测量 */
  needSupplement: boolean
  /** 面向页面的待补信息文案 */
  supplementMessage: string
  /** 预警所依据的测量是否全部有效（修复后恒为 true，保留给风险闸门校验） */
  basisClean: boolean
}

/** 分析单棵树木的生长趋势（仅使用有效测量）。 */
export function analyzeGrowth(treeCode: string): GrowthAlert {
  const effective = getEffectiveMeasurements(treeCode)
  const withdrawn = getWithdrawnMeasurements(treeCode)

  const warnings: string[] = []
  let heightChange = 0
  let dbhChange = 0
  let crownChange = 0
  let supplementMessage = ''

  const basisState = basisStateFor(effective.length)
  const needSupplement = basisState !== '充足'

  if (effective.length === 1) {
    const only = effective[0]
    supplementMessage = `待补信息：${normalizeCode(treeCode)} 有效测量只剩 1 次（${only.date} 树高${only.heightRaw}），无法判定年增长趋势，需补至少 1 次真实测量`
    warnings.push(supplementMessage)
  } else if (effective.length === 0) {
    supplementMessage = `待补信息：${normalizeCode(treeCode)} 没有有效测量（${withdrawn.length} 条已撤回误录仅存历史），需重新测量后才能预警或评估`
    warnings.push(supplementMessage)
  } else {
    const first = effective[0]
    const last = effective[effective.length - 1]
    heightChange = last.height - first.height
    dbhChange = last.dbh - first.dbh
    crownChange = last.crown - first.crown

    const years = Math.max(
      (new Date(last.date).getTime() - new Date(first.date).getTime()) /
        (365 * 24 * 3600 * 1000),
      0.5,
    )
    const annualHeight = heightChange / years
    const annualDbh = dbhChange / years
    const annualCrown = crownChange / years

    if (annualHeight < HEIGHT_GROWTH_THRESHOLD) {
      warnings.push(`树高年增长${annualHeight.toFixed(2)}m低于阈值${HEIGHT_GROWTH_THRESHOLD}m`)
    }
    if (annualDbh < DBH_GROWTH_THRESHOLD) {
      warnings.push(`胸径年增长${annualDbh.toFixed(2)}cm低于阈值${DBH_GROWTH_THRESHOLD}cm`)
    }
    if (annualCrown < CROWN_GROWTH_THRESHOLD) {
      warnings.push(`冠幅年增长${annualCrown.toFixed(2)}m低于阈值${CROWN_GROWTH_THRESHOLD}m`)
    }
  }

  let severity: GrowthSeverity = '正常'
  if (needSupplement) severity = '注意'
  else if (warnings.length >= 2) severity = '警告'
  else if (warnings.length === 1) severity = '注意'

  return {
    treeCode: normalizeCode(treeCode),
    measureDates: effective.map((m) => m.date),
    allMeasureDates: getGrowthRows(treeCode)
      .map((r) => String(r['测量日期'] ?? ''))
      .sort((a, b) => a.localeCompare(b)),
    withdrawnDates: withdrawn.map((m) => m.date),
    effectiveMeasurements: effective,
    withdrawnMeasurements: withdrawn,
    latest: effective.length > 0 ? effective[effective.length - 1] : null,
    latestHeight: effective.length > 0 ? effective[effective.length - 1].height : 0,
    heightChange,
    dbhChange,
    crownChange,
    warnings,
    severity,
    basisState,
    needSupplement,
    supplementMessage,
    basisClean: withdrawn.every((w) => !effective.some((m) => m.id === w.id)),
  }
}

function normalizeCode(code: string): string {
  const num = String(code).match(/\d+/)?.[0]
  return num ? `TREE-${String(Number(num)).padStart(3, '0')}` : String(code)
}

/** 批量分析所有有生长数据的树木（含只有撤回记录、需要补测的树）。 */
export function batchAnalyzeGrowth(): GrowthAlert[] {
  const codes = new Set<string>()
  for (const row of getGrowthRows()) {
    codes.add(String(row['树木编号'] ?? ''))
  }
  return Array.from(codes)
    .map((code) => analyzeGrowth(code))
    .filter((r) => r.severity !== '正常')
    .sort((a, b) => {
      const rank = (s: GrowthSeverity) => (s === '警告' ? 0 : 1)
      if (rank(a.severity) !== rank(b.severity)) return rank(a.severity) - rank(b.severity)
      return a.treeCode.localeCompare(b.treeCode)
    })
}

/**
 * 风险闸门：当前预警能否直接触发新的风险评估。
 * 仍基于已撤回四米误录的旧预警一律拦截；有效测量不足一次时要求待补信息。
 */
export function assertAlertCanDriveHazard(alert: GrowthAlert): { ok: boolean; reason: string } {
  if (alert.basisState === BASIS_EMPTY) {
    return { ok: false, reason: '该树没有有效测量，已撤回的误录不能作为风险评估依据，请先完成手机复测' }
  }
  if (alert.basisState === BASIS_NEED_SUPPLEMENT) {
    return { ok: false, reason: `${alert.supplementMessage}；有效测量不足，不能凭当前预警直接发起风险评估` }
  }
  if (!alert.basisClean || alert.effectiveMeasurements.length === 0) {
    return { ok: false, reason: '当前预警的测量依据混入了已撤回记录，不能直接触发新风险评估' }
  }
  const referencesWithdrawn = alert.warnings.some((w) => w.includes('已撤回') && w.includes('4'))
  if (referencesWithdrawn) {
    return { ok: false, reason: '当前预警仍显示已撤回的 4 米误录，不得直接触发新风险评估' }
  }
  return { ok: true, reason: '当前预警全部基于有效测量，可以作为风险评估依据' }
}

/** 便捷判断某棵树的现行预警是否仍被撤回误录污染。 */
export function currentAlertUsesWithdrawn(code: string): boolean {
  const alert = analyzeGrowth(code)
  return !alert.basisClean
}
