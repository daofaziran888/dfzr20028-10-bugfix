import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createApp, nextTick, type App, type Component } from 'vue'
import { createRouter, createMemoryHistory } from 'vue-router'
import { resetRows } from '@/data/local-store'
import { resetGrowthRecheckScenario } from '@/business'
import GrowthBasisPanel from '@/components/GrowthBasisPanel.vue'
import HazardBasisPanel from '@/components/HazardBasisPanel.vue'
import GrowthRecheckView from '@/views/GrowthRecheckView.vue'

const apps: App[] = []
const containers: HTMLElement[] = []

function mount(component: Component) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/growth', component: GrowthBasisPanel },
      { path: '/hazard', component: HazardBasisPanel },
      { path: '/growth-recheck', component: GrowthRecheckView },
    ],
  })
  const app = createApp(component)
  app.use(router)
  app.mount(container)
  apps.push(app)
  containers.push(container)
  return container
}

async function flush(times = 2) {
  for (let i = 0; i < times; i++) await nextTick()
}

beforeEach(() => {
  resetRows('growth')
  resetRows('hazard')
  resetGrowthRecheckScenario()
})

afterEach(() => {
  while (apps.length) apps.pop()?.unmount()
  while (containers.length) containers.pop()?.remove()
})

describe('UI 冒烟：生长监测面板', () => {
  it('渲染树23有效依据，4米只出现在撤回证据区', async () => {
    const el = mount(GrowthBasisPanel)
    await flush()
    const panel = el.querySelector('[data-testid="growth-basis-panel"]')
    expect(panel).toBeTruthy()
    expect(el.textContent).toContain('8.2m')
    expect(el.textContent).toContain('CHECK-23-1201')
    expect(el.querySelector('[data-testid="growth-effective-8"]')).toBeTruthy()
    expect(el.querySelector('[data-testid="growth-withdrawn-6"]')).toBeTruthy()
    // 树23 不在预警表中（趋势正常）
    expect(el.querySelector('[data-testid="growth-alert-TREE-023"]')).toBeNull()

    const btn = el.querySelector('[data-testid="growth-open-risk"]') as HTMLButtonElement
    btn.click()
    await flush()
    const notice = el.querySelector('[data-testid="growth-basis-notice"]')
    expect(notice?.textContent).toContain('RISK-23-003')
  })
})

describe('UI 冒烟：风险评估面板', () => {
  it('从有效依据另开未领取风险件并可领取', async () => {
    const el = mount(HazardBasisPanel)
    await flush()
    expect(el.querySelector('[data-testid="hazard-basis-panel"]')).toBeTruthy()
    expect(el.textContent).toContain('RISK-23-002')
    expect(el.querySelector('[data-testid="historical-hazard-2"]')).toBeTruthy()
    expect(el.querySelector('[data-testid="unclaimed-count"]')?.textContent).toContain('未领取 0 件')

    ;(el.querySelector('[data-testid="hazard-create-from-basis"]') as HTMLButtonElement).click()
    await flush()
    expect(el.querySelector('[data-testid="risk-case-3"]')).toBeTruthy()
    expect(el.querySelector('[data-testid="unclaimed-count"]')?.textContent).toContain('未领取 1 件')

    ;(el.querySelector('[data-testid="claim-risk-3"]') as HTMLButtonElement).click()
    await flush()
    expect(el.querySelector('[data-testid="unclaimed-count"]')?.textContent).toContain('未领取 0 件')
  })
})

describe('UI 冒烟：复测查误处置台', () => {
  it('走完提交查误→旧班继续→风险确认的主流程', async () => {
    const el = mount(GrowthRecheckView)
    await flush()
    expect(el.querySelector('[data-testid="growth-recheck-view"]')).toBeTruthy()
    expect(el.querySelector('[data-testid="ticket-stage"]')?.textContent).toContain('冲突待裁决')
    expect(el.textContent).toContain('陈守义')
    expect(el.textContent).toContain('林晚')
    // 初始待办含旧班查误记录
    expect(el.querySelector('[data-testid="followup-RC-23-2025-1201:check"]')).toBeTruthy()

    ;(el.querySelector('[data-testid="submit-check"]') as HTMLButtonElement).click()
    await flush()
    expect(el.querySelector('[data-testid="recheck-notice"]')?.textContent).toContain('查误记录已提交')
    expect(el.querySelector('[data-testid="retry-check"]')).toBeTruthy()

    ;(el.querySelector('[data-testid="continue-old"]') as HTMLButtonElement).click()
    await flush()
    expect(el.querySelector('[data-testid="ticket-stage"]')?.textContent).toContain('旧班继续办理')

    ;(el.querySelector('[data-testid="confirm-tree23-risk"]') as HTMLButtonElement).click()
    await flush(3)
    const notice = el.querySelector('[data-testid="recheck-notice"]')
    expect(notice?.textContent).toContain('RISK-23-003')
    expect(notice?.textContent).toContain('已确认')

    // 用原编号尝试关联新风险件会被唯一规则拒绝（#2 已关联）
    ;(el.querySelector('[data-testid="link-new-to-check"]') as HTMLButtonElement).click()
    await flush()
    expect(el.querySelector('[data-testid="recheck-notice"]')?.textContent).toContain('只能关联一次结论')
  })

  it('换票路径与掉线重开按钮可用', async () => {
    const el = mount(GrowthRecheckView)
    await flush()
    ;(el.querySelector('[data-testid="submit-check"]') as HTMLButtonElement).click()
    await flush()
    ;(el.querySelector('[data-testid="transfer-successor"]') as HTMLButtonElement).click()
    await flush()
    expect(el.querySelector('[data-testid="ticket-stage"]')?.textContent).toContain('已换票新班办理')

    ;(el.querySelector('[data-testid="reopen-check"]') as HTMLButtonElement).click()
    await flush()
    expect(el.querySelector('[data-testid="recheck-notice"]')?.textContent).toContain('已从本机存储重新打开')
  })
})
