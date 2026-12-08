/**
 * 生长测量的「有效依据」统一口径。
 *
 * 生长监测列表的现行预警、手机复测依据、风险评估页面的有效测量
 * 都必须经过这里取数：状态为「已撤回」的测量是误录，只能作为
 * 查误的历史证据，绝不参与最新读数、趋势预警和风险评估依据。
 */
import { listRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'

export const GROWTH_MODULE = 'growth'
export const STATUS_WITHDRAWN = '已撤回'
export const STATUS_CONFIRMED = '已确认'
export const BASIS_SUFFICIENT = '充足'
export const BASIS_NEED_SUPPLEMENT = '待补信息'
export const BASIS_EMPTY = '无有效测量'

export type BasisState = typeof BASIS_SUFFICIENT | typeof BASIS_NEED_SUPPLEMENT | typeof BASIS_EMPTY

export interface EffectiveMeasurement {
  id: number
  treeCode: string
  date: string
  /** 解析后的树高（米） */
  height: number
  heightRaw: string
  /** 解析后的胸径（厘米） */
  dbh: number
  dbhRaw: string
  /** 解析后的冠幅平均值（米） */
  crown: number
  crownRaw: string
  surveyor: string
  status: string
  source: string
  recheckBatch: string
  /** 是否来自手机复测 */
  mobile: boolean
  row: EntryRow
}

/** 从「4米」「8.2m」「186cm」这类文本里解析第一个数值。 */
export function parseMeasureNumber(raw: string | number | boolean | undefined): number {
  const s = String(raw ?? '0')
  const match = s.match(/\d+(?:\.\d+)?/)
  return match ? parseFloat(match[0]) : 0
}

/** 冠幅可能是「22m×20m」，取各维平均值。 */
export function parseCrownAverage(raw: string | number | boolean | undefined): number {
  const s = String(raw ?? '0')
  const dims = s.match(/\d+(?:\.\d+)?/g)
  if (!dims || dims.length === 0) return 0
  const nums = dims.map(Number)
  return nums.reduce((a, b) => a + b, 0) / nums.length
}

export function isWithdrawnRow(row: EntryRow): boolean {
  return String(row.status ?? '') === STATUS_WITHDRAWN
}

/**
 * 树木编号的宽松匹配：场景里可能写作「TREE-023」「TREE-23」「23」「树23」，
 * 只要数字尾号一致就视为同一棵树，避免编号写法差异导致依据对不上。
 */
export function sameTreeCode(a: unknown, b: unknown): boolean {
  const sa = String(a ?? '').trim()
  const sb = String(b ?? '').trim()
  if (!sa || !sb) return false
  if (sa === sb) return true
  const na = sa.match(/\d+/)?.[0]
  const nb = sb.match(/\d+/)?.[0]
  if (na && nb) return Number(na) === Number(nb)
  return false
}

/** 规范化为工作台约定的 TREE-001 形式（仅用于展示）。 */
export function normalizeTreeCode(code: unknown): string {
  const s = String(code ?? '').trim()
  const num = s.match(/\d+/)?.[0]
  if (num) return `TREE-${String(Number(num)).padStart(3, '0')}`
  return s || '未知树木'
}

/** 按测量日期升序、同日按记录 id 升序排序（保证「最新」确定且可复现）。 */
export function sortMeasurementsAsc(rows: EntryRow[]): EntryRow[] {
  return [...rows].sort((a, b) => {
    const byDate = String(a['测量日期'] ?? '').localeCompare(String(b['测量日期'] ?? ''))
    if (byDate !== 0) return byDate
    return Number(a.id) - Number(b.id)
  })
}

/** 读取生长模块全部记录，可按树木编号过滤（含已撤回）。 */
export function getGrowthRows(treeCode?: string): EntryRow[] {
  const rows = listRows(GROWTH_MODULE)
  if (treeCode === undefined || treeCode === '') return rows
  return rows.filter((r) => sameTreeCode(r['树木编号'], treeCode))
}

/** 有效测量行：排除已撤回误录，按时间升序。 */
export function getEffectiveGrowthRows(treeCode: string): EntryRow[] {
  return sortMeasurementsAsc(getGrowthRows(treeCode).filter((r) => !isWithdrawnRow(r)))
}

/** 已撤回的测量行：仅作查误历史证据保留。 */
export function getWithdrawnGrowthRows(treeCode: string): EntryRow[] {
  return sortMeasurementsAsc(getGrowthRows(treeCode).filter(isWithdrawnRow))
}

function toMeasurement(row: EntryRow): EffectiveMeasurement {
  const source = String(row['数据来源'] ?? '')
  return {
    id: Number(row.id),
    treeCode: String(row['树木编号'] ?? ''),
    date: String(row['测量日期'] ?? ''),
    height: parseMeasureNumber(row['树高']),
    heightRaw: String(row['树高'] ?? ''),
    dbh: parseMeasureNumber(row['胸径']),
    dbhRaw: String(row['胸径'] ?? ''),
    crown: parseCrownAverage(row['冠幅']),
    crownRaw: String(row['冠幅'] ?? ''),
    surveyor: String(row['测量员'] ?? ''),
    status: String(row.status ?? ''),
    source,
    recheckBatch: String(row['复测批次'] ?? ''),
    mobile: source.includes('手机') || String(row['附件去向'] ?? '').includes('手机'),
    row,
  }
}

/** 有效测量（结构化），预警与风险依据共用。 */
export function getEffectiveMeasurements(treeCode: string): EffectiveMeasurement[] {
  return getEffectiveGrowthRows(treeCode).map(toMeasurement)
}

/** 最新一条有效测量；已撤回记录永远不会成为最新读数。 */
export function getLatestEffectiveMeasurement(treeCode: string): EffectiveMeasurement | null {
  const list = getEffectiveMeasurements(treeCode)
  return list.length > 0 ? list[list.length - 1] : null
}

/** 已撤回测量（结构化）：仅作查误历史证据。 */
export function getWithdrawnMeasurements(treeCode: string): EffectiveMeasurement[] {
  return getWithdrawnGrowthRows(treeCode).map(toMeasurement)
}

/** 手机复测产生的有效读数（复测依据的原始凭据）。 */
export function getMobileRecheckReadings(treeCode: string): EffectiveMeasurement[] {
  return getEffectiveMeasurements(treeCode).filter((m) => m.mobile)
}

/** 依据充分性：只剩一次有效测量时必须给出「待补信息」。 */
export function basisStateFor(effectiveCount: number): BasisState {
  if (effectiveCount <= 0) return BASIS_EMPTY
  if (effectiveCount === 1) return BASIS_NEED_SUPPLEMENT
  return BASIS_SUFFICIENT
}

/** 生成风险评估可直接引用的依据文字（明确排除已撤回误录）。 */
export function buildBasisText(treeCode: string): string {
  const effective = getEffectiveMeasurements(treeCode)
  const withdrawn = getWithdrawnGrowthRows(treeCode)
  const parts = effective.map(
    (m) =>
      `${m.date} 树高${m.heightRaw || `${m.height}m`}` +
      (m.surveyor ? `（${m.surveyor}${m.mobile ? '·手机复测' : ''}）` : ''),
  )
  let text = `生长复测有效测量 ${effective.length} 次：${parts.join('；') || '无'}`
  if (withdrawn.length > 0) {
    const bad = withdrawn
      .map((r) => `${String(r['测量日期'] ?? '')} 树高${String(r['树高'] ?? '')}（#${Number(r.id)}）`)
      .join('、')
    text += `。已撤回误录 ${bad} 仅作查误历史证据，不纳入评估依据`
  }
  return text
}
