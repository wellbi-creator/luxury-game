import { test, expect, type Page } from '@playwright/test'
import type { Round, Sector } from '../src/game-api'

const state = {
  player: {
    publicId: 'LX-MOTION01',
    firstName: 'Алекс',
    username: null,
    photoUrl: null,
    lux: 300,
    level: 2,
    xp: 33,
    xpNext: 150,
    rating: 1000,
    createdAt: '2026-12-01T00:00:00Z',
  },
  daily: {
    claimedToday: true,
    day: 1,
    streak: 1,
    rewards: [50, 50, 60, 60, 75, 75, 150],
    xp: 10,
    resetsAt: '2027-01-01T00:00:00Z',
  },
  history: [],
}
const sectors: Sector[] = [
  { id: 'lux10', type: 'lux', amount: 10, weight: 3000 },
  { id: 'xp20', type: 'xp', amount: 20, weight: 1700 },
  { id: 'lux25', type: 'lux', amount: 25, weight: 2500 },
  { id: 'cosmetic', type: 'item', weight: 400 },
  { id: 'lux50', type: 'lux', amount: 50, weight: 1000 },
  { id: 'xp50', type: 'xp', amount: 50, weight: 1000 },
  { id: 'lux100', type: 'lux', amount: 100, weight: 300 },
  { id: 'collectible', type: 'item', weight: 100 },
]
const base: Round = {
  id: 44,
  game: 'multiplier',
  choice: null,
  result: null,
  win: null,
  xp: 0,
  lux: 0,
  itemId: null,
  at: '2000-01-01T00:00:00Z',
  active: true,
  limit: null,
  growth: 0.12,
  elapsedMs: 100,
}

async function openMode(
  page: Page,
  name: RegExp,
  handler: (action: string, body: Record<string, unknown>) => unknown,
) {
  await page.route('https://telegram.org/**', (r) => r.abort())
  await page.addInitScript(() => {
    Object.assign(window, {
      Telegram: { WebApp: { initData: 'fixture', ready() {}, expand() {} } },
    })
  })
  await page.route('**/functions/v1/api', async (r) => {
    const body = r.request().postDataJSON()
    const data =
      body.action === 'state' ? state : await handler(body.action, body)
    return r.fulfill(
      data
        ? { json: data }
        : { status: 400, json: { error: 'unknown_action' } },
    )
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Режимы', exact: true }).click()
  await page.getByRole('button', { name }).click()
}
async function shot(page: Page, name: string) {
  if (process.env.LUXURY_MOTION_SHOTS)
    await page.screenshot({
      path: `${process.env.LUXURY_MOTION_SHOTS}/luxury-${name}.png`,
    })
}

test('multiplier follows server elapsed time, rises, then breaks at server crash', async ({
  page,
}) => {
  let canCrash = false
  let stopCalled = 0
  let liveChecks = 0
  const mini = {
    game: 'multiplier',
    xpPerRound: 10,
    rewardsLeft: 10,
    history: [],
    active: null,
  }
  await openMode(page, /Множитель/, (action) => {
    if (action === 'mini') return mini
    if (action === 'mult_start')
      return { round: base, mini: { ...mini, active: base }, state }
    if (action === 'mult_check') {
      liveChecks++
      const round = canCrash
        ? {
            ...base,
            active: false,
            result: '147',
            limit: 147,
            xp: 10,
            win: false,
            elapsedMs: null,
          }
        : base
      return { round, mini, state }
    }
    if (action === 'mult_stop') stopCalled++
  })
  await page.getByRole('button', { name: /Запустить множитель/ }).click()
  const chart = page.locator('.mult-stage')
  await expect(chart).toHaveAttribute('data-phase', 'live')
  const line = chart.locator('.mult-curve')
  const first = await line.getAttribute('points')
  await expect(line).not.toHaveAttribute('points', first!)
  await expect.poll(() => liveChecks).toBeGreaterThan(0)
  await expect(
    page.getByRole('button', { name: /Зафиксировать/ }),
  ).toBeEnabled()
  expect(await chart.locator('.mult-readout b').innerText()).not.toContain(
    '30,00',
  )
  await shot(page, 'multiplier-live')
  canCrash = true
  await expect(chart).toHaveAttribute('data-phase', 'lost')
  await expect(chart.locator('.mult-readout b')).toHaveText('1,47×')
  await expect(chart.locator('.mult-break')).toBeVisible()
  await expect(
    page.getByText('Множитель сорвался', { exact: true }),
  ).toBeVisible()
  expect(stopCalled).toBe(0)
  await shot(page, 'multiplier-crash')
})

test('stop stays available while a passive check is in flight', async ({
  page,
}) => {
  let beginCheck: () => void = () => {}
  const checkStarted = new Promise<void>((resolve) => {
    beginCheck = resolve
  })
  let releaseCheck: () => void = () => {}
  const pendingCheck = new Promise<void>((resolve) => {
    releaseCheck = resolve
  })
  const mini = {
    game: 'multiplier',
    xpPerRound: 10,
    rewardsLeft: 10,
    history: [],
    active: null,
  }
  await openMode(page, /Множитель/, async (action, body) => {
    if (action === 'mini') return mini
    if (action === 'mult_start') return { round: base, mini, state }
    if (action === 'mult_check') {
      beginCheck()
      await pendingCheck
      return { round: base, mini, state }
    }
    if (action === 'mult_stop') {
      expect(body.roundId).toBe(base.id)
      return {
        round: {
          ...base,
          active: false,
          win: true,
          result: '121',
          elapsedMs: null,
        },
        mini,
        state,
      }
    }
  })
  await page.getByRole('button', { name: /Запустить множитель/ }).click()
  await checkStarted
  await page.getByRole('button', { name: /Зафиксировать/ }).click()
  releaseCheck()
  await expect(page.locator('.mult-stage')).toHaveAttribute('data-phase', 'won')
  await expect(
    page.getByText('Раунд зафиксирован', { exact: true }),
  ).toBeVisible()
})

test('wheel has eight visible sectors and lands on the server prize', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 667 })
  const result = {
    ...base,
    game: 'wheel',
    id: 48,
    result: 'xp50',
    active: false,
    win: true,
    xp: 50,
  }
  let spun = false
  let calls = 0
  const wheel = () => ({
    sectors,
    dailyClaimed: true,
    today: spun ? result : null,
    items: [],
    resetsAt: state.daily.resetsAt,
  })
  await openMode(page, /Колесо удачи/, (action) => {
    if (action === 'wheel') return wheel()
    if (action === 'wheel_spin') {
      calls++
      spun = true
      return { round: result, wheel: wheel(), state }
    }
  })
  for (const s of sectors)
    await expect(
      page.locator(`[data-wheel-sector="${s.id}"] .prize-wedge`),
    ).toBeVisible()
  await expect(
    page.getByText('Косметический предмет', { exact: true }),
  ).toBeVisible()
  await expect(
    page.getByText('Коллекционный предмет', { exact: true }),
  ).toBeVisible()
  await expect(page.getByText('17%', { exact: true })).toBeVisible()
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320)
  await shot(page, 'wheel-sectors')
  await page.getByRole('button', { name: /Вращать колесо/ }).click()
  await expect(page.locator('.prize-board')).toHaveAttribute(
    'data-spinning',
    'true',
  )
  await expect(page.getByText('+50 XP', { exact: true })).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: /Колесо вращается/ }),
  ).toBeDisabled()
  await expect(page.locator('[data-wheel-sector="xp50"]')).toHaveAttribute(
    'data-winner',
    'true',
  )
  await expect(page.getByText('+50 XP', { exact: true })).toBeVisible()
  const alignment = await page
    .locator('[data-wheel-sector="xp50"] .prize-number')
    .evaluate((el) => {
      const rect = el.getBoundingClientRect()
      const pointer = document
        .querySelector('.prize-pointer')!
        .getBoundingClientRect()
      return Math.abs(rect.x + rect.width / 2 - pointer.x - pointer.width / 2)
    })
  expect(alignment).toBeLessThan(2)
  const facing = await page
    .locator('[data-wheel-sector="xp50"] .prize-number')
    .evaluate((el) => {
      const transform = (el as SVGGraphicsElement).getScreenCTM()!
      return transform.d
    })
  expect(facing).toBeGreaterThan(0)
  expect(calls).toBe(1)
  await expect(
    page.getByRole('button', { name: /Попытка использована/ }),
  ).toBeDisabled()
  await shot(page, 'wheel-prize')
  await page.reload()
  await page.getByRole('button', { name: 'Режимы', exact: true }).click()
  await page.getByRole('button', { name: /Колесо удачи/ }).click()
  await expect(page.locator('[data-wheel-sector="xp50"]')).toHaveAttribute(
    'data-winner',
    'true',
  )
  await expect(page.getByText('+50 XP', { exact: true })).toBeVisible()
  expect(calls).toBe(1)
})

test('reduced motion reveals wheel reward without spinning', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const result = {
    ...base,
    game: 'wheel',
    id: 48,
    result: 'lux25',
    active: false,
    win: true,
    xp: 0,
    lux: 25,
  }
  const wheel = {
    sectors,
    dailyClaimed: true,
    today: null,
    items: [],
    resetsAt: state.daily.resetsAt,
  }
  await openMode(page, /Колесо удачи/, (action) => {
    if (action === 'wheel') return wheel
    if (action === 'wheel_spin')
      return { round: result, wheel: { ...wheel, today: result }, state }
  })
  await page.getByRole('button', { name: /Вращать колесо/ }).click()
  await expect(page.getByText('+25 LUX', { exact: true })).toBeVisible({
    timeout: 2000,
  })
  await expect(page.locator('.prize-board')).toHaveAttribute(
    'data-spinning',
    'false',
  )
})
