import { test, expect, type Page } from '@playwright/test'
import { readFile, readdir } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'

// Real client + clean local Postgres schema. A host and guest have independent
// app sessions. The browser test bridge replaces only Telegram/Edge transport.
test('two Durak players use a private room, transfer, defend, rejoin and finish on 320px', async ({
  browser,
}) => {
  test.setTimeout(120_000)
  const mark = (step: string) => console.log(`[durak-test] ${Date.now()} ${step}`)
  mark('start')
  const db = new PGlite({ extensions: { pgcrypto } })
  mark('database-created')
  const host = await browser.newContext({
    viewport: { width: 320, height: 740 },
  })
  const guest = await browser.newContext({
    viewport: { width: 390, height: 844 },
  })
  try {
    mark('before-schema')
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema extensions; create extension pgcrypto with schema extensions;`)
    const dir = new URL('../supabase/migrations/', import.meta.url)
    for (const file of (await readdir(dir))
      .filter((f) => f.endsWith('.sql'))
      .sort())
      await db.exec(await readFile(new URL(file, dir), 'utf8'))
    mark('migrations-complete')
    const call = async (name: string, args: unknown[]) =>
      (
        await db.query<{ value: any }>(
          `select public.${name}(${args.map((_, i) => `$${i + 1}`).join(',')}) as value`,
          args,
        )
      ).rows[0].value
    const aId: string = await call('upsert_player', [
      701,
      'Ведущий',
      null,
      null,
      null,
      null,
    ])
    const bId: string = await call('upsert_player', [
      702,
      'Гость',
      null,
      null,
      null,
      null,
    ])
    await call('claim_daily', [aId])
    await call('claim_daily', [bId])
    mark('players-created')
    const configure = async (page: Page, id: string) => {
      await page.route('https://telegram.org/**', (route) => route.abort())
      await page.addInitScript(() => {
        Object.assign(window, {
          Telegram: {
            WebApp: { initData: 'fixture-only', ready() {}, expand() {} },
          },
        })
      })
      await page.route(
        'https://xifwobtogzadyxlcbeao.supabase.co/functions/v1/api',
        async (route) => {
          const body = route.request().postDataJSON()
          const withArgs: Record<string, [string, unknown[]]> = {
            state: ['get_state', []],
            durak_lobby: ['durak_lobby', []],
            durak_create: ['durak_create', []],
            durak_join: ['durak_join', [body.code]],
            durak_start: [
              'durak_start',
              [body.membershipId, body.requestId, body.variant],
            ],
            durak_move: [
              'durak_move',
              [body.matchId, body.version, body.move, body.cardId],
            ],
            durak_leave: ['durak_leave', [body.membershipId]],
          }
          const entry = withArgs[body.action]
          if (!entry)
            return route.fulfill({
              status: 400,
              json: { error: 'unknown_action' },
            })
          try {
            await route.fulfill({
              json: await call(entry[0], [id, ...entry[1]]),
            })
          } catch (e) {
            await route.fulfill({
              status: 409,
              json: { error: (e as Error).message },
            })
          }
        },
      )
    }
    const openCards = async (page: Page) => {
      await page.goto('/')
      await page.getByRole('button', { name: 'Режимы', exact: true }).click()
      await page.getByRole('button', { name: /3 СТОЛА.*Карты/ }).click()
      await page.getByRole('button', { name: /Дурак/ }).click()
    }
    const a = await host.newPage(),
      b = await guest.newPage()
    await Promise.all([configure(a, aId), configure(b, bId)])
    await Promise.all([openCards(a), openCards(b)])
    mark('both-clients-opened')
    await a.getByRole('button', { name: 'Правила Дурака' }).click()
    await expect(a.getByRole('dialog')).toContainText('Таймера нет')
    await a.getByRole('button', { name: 'Закрыть правила' }).click()
    await a.getByRole('button', { name: 'Создать комнату' }).click()
    mark('room-created')
    const code = await a.locator('.lux-room-code code').innerText()
    await b.getByLabel('Код комнаты').fill(code.toLowerCase())
    await b.getByRole('button', { name: 'Войти по коду' }).click()
    await expect(b.getByText('Ждём ведущего', { exact: false })).toBeVisible()
    mark('guest-joined')
    await a.getByLabel('Правила стола').selectOption('transfer')
    await a.getByRole('button', { name: 'Начать партию' }).click()
    await expect(a.locator('.lux-card-hand button')).toHaveCount(6)
    await expect(b.locator('.lux-card-hand button')).toHaveCount(6)
    mark('match-started')
    const fan = await a.locator('.lux-card-hand button').evaluateAll((cards) => cards.slice(0, 2).map((c) => { const r = c.getBoundingClientRect(); return { left: r.left, right: r.right } }))
    expect(fan[1].left).toBeLessThan(fan[0].right)
    expect(
      await a.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(320)
    if (process.env.DURAK_SCREENSHOT)
      await a.screenshot({ path: process.env.DURAK_SCREENSHOT, fullPage: true })
    // Seed a legal late-game round; all moves below go through the UI and RPC.
    const card = (suit: string, rank: number) => ({
      id: `${suit}:${rank}`,
      suit,
      rank,
    })
    const board = {
      deck: [],
      variant: 'transfer',
      trump: 'spades',
      attacker: 0,
      defender: 1,
      limit: 2,
      table: [],
      hands: [
        [card('clubs', 6), card('spades', 7), card('spades', 8)],
        [card('diamonds', 6), card('hearts', 8)],
      ],
    }
    mark('before-late-game-seed')
    await db.query(
      `update public.durak_matches set board=$1, version=version+1`,
      [board],
    )
    mark('seeded')
    // The test seeds the database directly, so refresh both independent clients
    // before interacting with the newly seeded hands.
    await Promise.all([openCards(a), openCards(b)])
    mark('seeded-clients-refreshed')
    await a.getByRole('button', { name: '6 ♣', exact: true }).click()
    await b.getByRole('button', { name: 'Перевести', exact: true }).click()
    await b.getByRole('button', { name: '6 ♦', exact: true }).click()
    mark('transfer-complete')
    await openCards(a)
    await expect(
      a.getByRole('status').filter({ hasText: 'Твоя защита' }),
    ).toBeVisible()
    await a.getByRole('button', { name: '7 ♠', exact: true }).click()
    await a.getByRole('button', { name: '8 ♠', exact: true }).click()
    mark('defense-complete')
    await b.getByRole('button', { name: 'Отбой', exact: true }).click()
    await expect(a.getByText('Ты вышел из игры. Дурак: Гость')).toBeVisible()
    await expect(b.getByText('Ты остался с картами')).toBeVisible()
    await b.getByRole('button', { name: 'Выйти из комнаты' }).click()
    await expect(b.getByRole('dialog')).toContainText('Выйти из комнаты?')
    await b.getByRole('button', { name: 'Остаться' }).click()
    await expect(b.getByRole('dialog')).toHaveCount(0)
    await expect(b.getByText('Ты остался с картами')).toBeVisible()
    await b.getByRole('button', { name: 'Выйти из комнаты' }).click()
    mark('exit-confirmed')
    await b.getByRole('button', { name: 'Выйти', exact: true }).click()
    await expect(b.getByRole('button', { name: 'Создать комнату' })).toBeVisible()
    mark('complete')
  } finally {
    await Promise.all([host.close(), guest.close()])
    await db.close()
  }
})
