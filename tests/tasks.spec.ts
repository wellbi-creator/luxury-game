import { test, expect } from '@playwright/test'

const state = {
  player: {
    publicId: 'LX-TASK0001',
    firstName: 'Алекс',
    username: null,
    photoUrl: null,
    lux: 80,
    level: 1,
    xp: 20,
    xpNext: 100,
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
const tasks = [
  {
    id: 'cases-3',
    kind: 'daily',
    title: 'Открой 3 кейса',
    description: 'Открой три кейса за игровой день',
    target: 3,
    progress: 3,
    rewardLux: 30,
    rewardXp: 20,
    claimed: false,
    available: true,
    periodStart: '2026-12-24',
  },
  {
    id: 'cases-5',
    kind: 'daily',
    title: 'Открой 5 кейсов',
    description: 'Открой пять кейсов за игровой день',
    target: 5,
    progress: 3,
    rewardLux: 60,
    rewardXp: 40,
    claimed: false,
    available: false,
    periodStart: '2026-12-24',
  },
  {
    id: 'cases-10',
    kind: 'daily',
    title: 'Открой 10 кейсов',
    description: 'Открой десять кейсов за игровой день',
    target: 10,
    progress: 3,
    rewardLux: 100,
    rewardXp: 70,
    claimed: false,
    available: false,
    periodStart: '2026-12-24',
  },
  {
    id: 'mini-3',
    kind: 'daily',
    title: 'Сыграй 3 мини-игры',
    description: 'Сыграй три мини-игры за игровой день',
    target: 3,
    progress: 1,
    rewardLux: 30,
    rewardXp: 20,
    claimed: false,
    available: false,
    periodStart: '2026-12-24',
  },
  {
    id: 'mini-5',
    kind: 'daily',
    title: 'Сыграй 5 мини-игр',
    description: 'Сыграй пять мини-игр за игровой день',
    target: 5,
    progress: 1,
    rewardLux: 60,
    rewardXp: 40,
    claimed: false,
    available: false,
    periodStart: '2026-12-24',
  },
  {
    id: 'mini-10',
    kind: 'daily',
    title: 'Сыграй 10 мини-игр',
    description: 'Сыграй десять мини-игр за игровой день',
    target: 10,
    progress: 1,
    rewardLux: 100,
    rewardXp: 70,
    claimed: false,
    available: false,
    periodStart: '2026-12-24',
  },
  {
    id: 'wheel-7',
    kind: 'weekly',
    title: 'Колесо 7 дней',
    description: 'Покрути бесплатное ежедневное колесо семь дней подряд',
    target: 7,
    progress: 0,
    rewardLux: 250,
    rewardXp: 100,
    claimed: false,
    available: false,
    periodStart: '2026-12-21',
  },
]
test('tasks screen displays server progress and claims once', async ({
  page,
}) => {
  let claimed = false
  await page.route('https://telegram.org/**', (r) => r.abort())
  await page.addInitScript(() => {
    Object.assign(window, {
      Telegram: { WebApp: { initData: 'fixture', ready() {}, expand() {} } },
    })
  })
  await page.route('**/functions/v1/api', async (r) => {
    const body = r.request().postDataJSON()
    if (body.action === 'state') return r.fulfill({ json: state })
    if (body.action === 'tasks')
      return r.fulfill({
        json: {
          tasks: tasks.map((t) => ({ ...t, claimed })),
          resetsAt: '2026-12-25T00:00:00Z',
        },
      })
    if (body.action === 'claim_task') {
      expect(body.taskId).toBe('cases-3')
      claimed = true
      return r.fulfill({
        json: {
          tasks: tasks.map((t) => ({
            ...t,
            claimed: t.id === 'cases-3' ? true : t.claimed,
          })),
          state: { ...state, player: { ...state.player, lux: 110 } },
        },
      })
    }
    return r.fulfill({ status: 400, json: { error: 'unknown_action' } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Задания', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Твои задания' }),
  ).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Открой 3 кейса' }),
  ).toBeVisible()
  await expect(
    page.locator('.task-main .eyebrow').filter({ hasText: '3/3' }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Забрать', exact: true }).click()
  await expect(page.getByText('ПОЛУЧЕНО', { exact: true })).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Забрать', exact: true }),
  ).toHaveCount(0)
})
