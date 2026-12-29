import { test, expect } from '@playwright/test'

test('Blackjack table starts a server round and exposes hit/stand controls', async ({
  page,
}) => {
  test.setTimeout(60_000)
  page.setDefaultTimeout(8_000)
  const state = {
    player: {
      publicId: 'LX-BJ000001',
      firstName: 'Alex',
      username: null,
      photoUrl: null,
      lux: 0,
      level: 1,
      xp: 0,
      xpNext: 100,
      rating: 1000,
      createdAt: '2026-12-24T00:00:00Z',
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
  let started = false
  const round = () => ({
    id: 7,
    game: 'blackjack',
    status: started ? 'active' : 'active',
    result: null,
    active: true,
    playerCards: [
      { rank: '10', suit: 'spades', value: 10 },
      { rank: '7', suit: 'hearts', value: 7 },
    ],
    dealerCards: [{ rank: '9', suit: 'clubs', value: 9 }, { hidden: true }],
    playerTotal: 17,
    dealerTotal: null,
    at: '2026-12-24T05:00:00Z',
  })
  await page.addInitScript(() => {
    ;(window as any).Telegram = {
      WebApp: {
        initData: 'signed-test-data',
        ready() {},
        expand() {},
        setHeaderColor() {},
        setBackgroundColor() {},
        BackButton: { show() {}, hide() {}, onClick() {}, offClick() {} },
        HapticFeedback: { selectionChanged() {}, notificationOccurred() {} },
      },
    }
  })
  await page.route(
    'https://xifwobtogzadyxlcbeao.supabase.co/functions/v1/api',
    async (route) => {
      const body = route.request().postDataJSON()
      let response: unknown
      if (body.action === 'state') response = state
      else if (body.action === 'blackjack')
        response = { round: started ? round() : null, state }
      else if (body.action === 'blackjack_start') {
        started = true
        response = { round: round(), state }
      } else response = { round: round(), state }
      await route.fulfill({ json: response })
    },
  )
  await page.goto('/')
  // The app opens its welcome/daily dialog on first visit. Dismiss it before
  // using the bottom navigation, otherwise the glass overlay intercepts taps.
  const welcome = page.getByRole('dialog')
  if (await welcome.isVisible()) {
    await welcome.getByRole('button', { name: '×', exact: true }).click()
  }
  await page.getByRole('button', { name: 'Режимы', exact: true }).click()
  await page.getByRole('button', { name: /Карты/ }).click()
  await expect(page.getByText('Blackjack', { exact: true })).toBeVisible()
  await expect(page.getByText('ГОТОВО · SOLO')).toBeVisible()
  await page.getByRole('button', { name: /Blackjack/ }).click()
  await expect(page.getByRole('heading', { name: 'Blackjack' })).toBeVisible()
  console.log('BLACKJACK_DEBUG', await page.locator('.blackjack-table').innerText(), await page.evaluate(() => (window as any).Telegram?.WebApp?.initData))
  await page.getByRole('button', { name: 'Начать партию' }).click()
  await expect(page.getByText('ТВОЙ ХОД')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Взять карту' })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Хватит' })).toBeEnabled()
})
