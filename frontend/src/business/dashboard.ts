/** 巡查分析看板：统计报告、异常汇总。 */
import { listRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import { batchAnalyzeGrowth } from './growth-alert'

interface DashboardData {
  date: string
  overview: {
    totalTrees: number
    totalGrowthRecords: number
    totalPests: number
    totalControls: number
    totalRoutes: number
  }
  alerts: {
    uncontrolledPests: number
    growthWarnings: number
    expiringDonations: number
    budgetIssues: number
  }
  treeStatusDistribution: Record<string, number>
  speciesDistribution: Record<string, number>
}

export function generateDashboard(): DashboardData {
  const today = new Date().toISOString().slice(0, 10)
  const trees = listRows('tree')
  const growth = listRows('growth')

  // 树种分布
  const speciesDist: Record<string, number> = {}
  for (const t of trees) {
    const species = String(t['树种'] ?? '未知')
    speciesDist[species] = (speciesDist[species] || 0) + 1
  }

  // 树木状态分布
  const statusDist: Record<string, number> = {}
  for (const t of trees) {
    const status = String(t.status)
    statusDist[status] = (statusDist[status] || 0) + 1
  }

  // 未防治病虫害数
  const pests = listRows('pest')
  const controls = listRows('control')
  const controlledPestCodes = new Set(controls.map((c: EntryRow) => String(c['病虫害编号'])))
  let uncontrolledPests = 0
  for (const p of pests) {
    const pestCode = `PEST-${String(p.id).padStart(3, '0')}`
    if (!controlledPestCodes.has(pestCode)) uncontrolledPests++
  }

  // 生长数据异常：与生长监测列表共用「剔除已撤回误录」的预警口径
  const growthWarnings = detectGrowthWarnings()

  // 认养到期
  const donations = listRows('donation')
  const now = new Date()
  let expiringDonations = 0
  for (const d of donations) {
    const term = String(d['认养期限'] ?? '')
    const match = term.match(/至(\d{4}-\d{2}-\d{2})/)
    if (match) {
      try {
        const expiry = new Date(match[1])
        const days = Math.ceil((expiry.getTime() - now.getTime()) / (86400000))
        if (days <= 30) expiringDonations++
      } catch { /* skip */ }
    }
  }

  return {
    date: today,
    overview: {
      totalTrees: trees.length,
      totalGrowthRecords: growth.length,
      totalPests: pests.length,
      totalControls: controls.length,
      totalRoutes: listRows('route').length,
    },
    alerts: {
      uncontrolledPests,
      growthWarnings,
      expiringDonations,
      budgetIssues: 0,  // 需要逐项计算，此处简化
    },
    treeStatusDistribution: statusDist,
    speciesDistribution: speciesDist,
  }
}

function detectGrowthWarnings(): number {
  // 统一走 growth-alert：已撤回的 4 米误录不再产生预警，
  // 只剩一次有效测量的树计入「待补信息」提醒。
  return batchAnalyzeGrowth().length
}