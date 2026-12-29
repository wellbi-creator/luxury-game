import { test, expect } from '@playwright/test'

test('Blackjack table starts a server round and exposes hit/stand controls', async ({
  page,
}) => {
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
  await page.route('**/functions/v1/api', async (route) => {
      // The local Vite origin and Supabase API are cross-origin. Answer the
      // preflight explicitly so the test never waits on a real network request.
      if (route.request().method() === 'OPTIONS') {
        await route.fulfill({
          status: 204,
          headers: {
            'access-control-allow-origin': '*',
            'access-control-allow-methods': 'POST, OPTIONS',
            'access-control-allow-headers': 'authorization, content-type',
          },
        })
        return
      }
      const body = route.request().postDataJSON()
      let response: unknown
      if (body.action === 'state') response = state
      else if (body.action === 'blackjack')
        response = { round: started ? round() : null, state }
      else if (body.action === 'blackjack_start') {
        started = true
        response = { round: round(), state }
      } else response = { round: round(), state }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify(response),
      })
    },
  )
  await page.goto('/')
  await page.getByRole('button', { name: 'Режимы', exact: true }).click()
  await page.getByRole('button', { name: /Карты/ }).click()
  await expect(page.getByText('Blackjack', { exact: true })).toBeVisible()
  await expect(page.getByText('ГОТОВО · SOLO')).toBeVisible()
  await page.getByRole('button', { name: /Blackjack/ }).click()
  await expect(page.getByRole('heading', { name: 'Blackjack' })).toBeVisible()
  await page.getByRole('button', { name: 'Начать партию' }).click()
  await expect(page.getByText('ТВОЙ ХОД')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Взять карту' })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Хватит' })).toBeEnabled()
})
