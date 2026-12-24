import { test, expect } from '@playwright/test'
// These tests run only against local Vite. External requests are blocked or stubbed.
test('mobile guest presentation and daily reward', async ({ page }) => {
  await page.route('https://telegram.org/**', (r) => r.abort())
  await page.goto('/')
  await expect(page.getByText('Демо-просмотр', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Забрать 50 LUX и 10 XP' }).click()
  await expect(page.getByText('ПОЛУЧЕНО', { exact: true })).toBeVisible()
  if (process.env.LUXURY_SCREENSHOTS)
    await page.screenshot({
      path: process.env.LUXURY_SCREENSHOTS + '/luxury-home.png',
      fullPage: true,
    })
  await page.locator('.toast-pop button').click()
  await page.getByRole('button', { name: 'Режимы', exact: true }).click()
  await expect(page.getByText('Игровой зал', { exact: true })).toBeVisible()
  if (process.env.LUXURY_SCREENSHOTS)
    await page.screenshot({
      path: process.env.LUXURY_SCREENSHOTS + '/luxury-modes.png',
      fullPage: true,
    })
  await page.getByRole('button', { name: /Монетка/ }).click()
  await expect(page.getByRole('button', { name: 'Правила' })).toBeVisible()
  await page.getByRole('button', { name: 'Правила' }).click()
  await expect(page.getByText('Как играть')).toBeVisible()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: '×', exact: true })
    .click()
  await expect(
    page.getByRole('button', { name: /Открой в Telegram/ }),
  ).toBeDisabled()
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390)
})
test('mobile narrow layout', async ({ page }) => {
  await page.route('https://telegram.org/**', (r) => r.abort())
  await page.setViewportSize({ width: 320, height: 667 })
  await page.goto('/')
  await page
    .getByRole('dialog')
    .getByRole('button', { name: '×', exact: true })
    .click()
  for (const name of ['Режимы', 'Задания', 'Рейтинг', 'Профиль', 'Главная']) {
    await page
      .getByRole('navigation')
      .getByRole('button', { name, exact: true })
      .click()
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(320)
  }
})

test("profile friends section explains Telegram sign-in in browser demo", async ({
  page,
}) => {
  await page.route("https://telegram.org/**", (r) => r.abort());
  await page.goto("/");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "×", exact: true })
    .click();
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Профиль", exact: true })
    .click();
  await page.getByRole("button", { name: "ДРУЗЬЯ" }).click();
  await expect(page.getByText("Играй вместе.")).toBeVisible();
  await expect(
    page.getByText(
      "Открой приложение в Telegram, чтобы искать игроков и управлять заявками.",
    ),
  ).toBeVisible();
});

test('case retries preserve request identity and show server result', async ({
  page,
}) => {
  const state = {
    player: {
      publicId: 'LX-TEST0001',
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
  const item = {
    id: 'c01',
    name: 'Бронзовый жетон',
    kind: 'Жетон',
    shape: 'coin',
    rarity: 'common',
    set: 'core',
  }
  const fillers = [
    { ...item, id: 'c02', name: 'Графитовая рамка', shape: 'frame' },
    {
      ...item,
      id: 'r01',
      name: 'Лазурный самоцвет',
      shape: 'gem',
      rarity: 'rare',
    },
    {
      ...item,
      id: 'e01',
      name: 'Аметистовая печать',
      shape: 'shield',
      rarity: 'epic',
    },
  ]
  const cases = {
    cases: [
      {
        id: 'standard',
        name: 'Standard',
        description: 'Коллекция',
        price: 100,
        set: 'core',
        odds: {
          common: 6500,
          uncommon: 2500,
          rare: 800,
          epic: 180,
          legendary: 20,
        },
        usedToday: false,
      },
    ],
    items: [item, ...fillers],
    owned: {},
    levels: {},
    opened: 0,
    recent: [],
    fair: { serverSeedHash: 'fixture', clientSeed: 'fixture', nonce: 0 },
  }
  const requests: string[] = []
  await page.route('https://telegram.org/**', (r) => r.abort())
  await page.addInitScript(() => {
    Object.assign(window, {
      Telegram: { WebApp: { initData: 'fixture', ready() {}, expand() {} } },
    })
  })
  await page.route('**/functions/v1/api', async (r) => {
    const body = r.request().postDataJSON()
    if (body.action === 'state') return r.fulfill({ json: state })
    if (body.action === 'cases') return r.fulfill({ json: cases })
    if (body.action === 'inventory')
      return r.fulfill({
        json: {
          items: [item],
          inventory: [{ id: 7, itemId: item.id, rarity: 'common', level: 1 }],
          history: [],
        },
      })
    if (body.action === 'open_case') {
      requests.push(body.requestId)
      expect(body.caseId).toBe('standard')
      if (requests.length === 1) return r.abort()
      return r.fulfill({
        json: {
          opening: { caseId: 'standard', itemId: item.id },
          cases,
          state: { ...state, player: { ...state.player, lux: 200 } },
        },
      })
    }
    return r.fulfill({ status: 400, json: { error: 'unknown_action' } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Режимы', exact: true }).click()
  await page.getByRole('button', { name: /Коллекция кейсов/ }).click()
  await page.getByRole('button', { name: /Standard/ }).click()
  await expect(page.getByText('0,2%', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: /Открыть за 100/ }).click()
  await expect(
    page.getByText('Нет связи с сервером.', { exact: false }),
  ).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Режимы', exact: true }).click()
  await page.getByRole('button', { name: /Коллекция кейсов/ }).click()
  await page.getByRole('button', { name: /Standard/ }).click()
  await page.getByRole('button', { name: /Открыть за 100/ }).click()
  const track = page.locator('.case-reel-track')
  await expect(track).toBeVisible()
  await expect(page.getByRole('heading', { name: item.name })).toHaveCount(0)
  const picked = track.locator(`[data-item="${item.id}"]`)
  await expect(picked).toHaveCount(1)
  const animation = await track.evaluateHandle((el) => el.getAnimations()[0])
  await animation.evaluate((a) => {
    a.pause()
    a.currentTime = 3380
  })
  const alignment = await picked.evaluate((el) => {
    const card = el.getBoundingClientRect()
    const pin = document
      .querySelector('.case-reel-pointer')!
      .getBoundingClientRect()
    return Math.abs(card.x + card.width / 2 - pin.x)
  })
  expect(alignment).toBeLessThan(3)
  if (process.env.LUXURY_MOTION_SHOTS)
    await page.screenshot({
      path: process.env.LUXURY_MOTION_SHOTS + '/luxury-case-reel.png',
    })
  await animation.evaluate((a) => a.finish())
  await expect(page.getByRole('heading', { name: item.name })).toBeVisible()
  expect(requests).toHaveLength(2)
  expect(requests[0]).toBe(requests[1])
  await page.getByRole('button', { name: 'В коллекцию', exact: true }).click()
  await expect(
    page.getByRole('button', { name: /Бронзовый жетон/ }),
  ).toBeVisible()
})
