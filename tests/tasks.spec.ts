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
    id: 'daily-login',
    kind: 'daily',
    title: 'Начни день',
    description: 'Получи ежедневную награду',
    target: 1,
    progress: 1,
    rewardLux: 30,
    rewardXp: 20,
    claimed: false,
    available: true,
    periodStart: '2026-12-24',
  },
  {
    id: 'mini-three',
    kind: 'daily',
    title: 'Разогрев',
    description: 'Сыграй три мини-игры',
    target: 3,
    progress: 1,
    rewardLux: 60,
    rewardXp: 40,
    claimed: false,
    available: false,
    periodStart: '2026-12-24',
  },
  {
    id: 'case-one',
    kind: 'daily',
    title: 'Найди трофей',
    description: 'Открой любой кейс',
    target: 1,
    progress: 0,
    rewardLux: 100,
    rewardXp: 70,
    claimed: false,
    available: false,
    periodStart: '2026-12-24',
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
      expect(body.taskId).toBe('daily-login')
      claimed = true
      return r.fulfill({
        json: {
          tasks: tasks.map((t) => ({
            ...t,
            claimed: t.id === 'daily-login' ? true : t.claimed,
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
  await expect(page.getByRole('heading', { name: 'Начни день' })).toBeVisible()
  await expect(
    page.locator('.task-main .eyebrow').filter({ hasText: '1/1' }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Забрать', exact: true }).click()
  await expect(page.getByText('ПОЛУЧЕНО', { exact: true })).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Забрать', exact: true }),
  ).toHaveCount(0)
})
