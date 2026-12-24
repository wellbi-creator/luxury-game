import { test, expect, type Page } from '@playwright/test'
import { readFile, readdir } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'

// Real client + clean local Postgres schema. A host and guest have independent
// app sessions. The browser test bridge replaces only Telegram/Edge transport.
test('two LUX CARDS players can use a private code, take turns, return and finish', async ({
  browser,
}) => {
  test.setTimeout(60_000)
  const db = new PGlite({ extensions: { pgcrypto } })
  const host = await browser.newContext({
    viewport: { width: 320, height: 740 },
  })
  const guest = await browser.newContext({
    viewport: { width: 390, height: 844 },
  })
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema extensions; create extension pgcrypto with schema extensions;`)
    const dir = new URL('../supabase/migrations/', import.meta.url)
    for (const file of (await readdir(dir))
      .filter((f) => f.endsWith('.sql'))
      .sort())
      await db.exec(await readFile(new URL(file, dir), 'utf8'))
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
            lux_card_lobby: ['lux_card_lobby', []],
            lux_card_create: ['lux_card_create', []],
            lux_card_join: ['lux_card_join', [body.code]],
            lux_card_start: [
              'lux_card_start',
              [body.membershipId, body.requestId],
            ],
            lux_card_move: [
              'lux_card_move',
              [body.matchId, body.version, body.cardId, body.symbol],
            ],
            lux_card_leave: ['lux_card_leave', [body.membershipId]],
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
      await page.getByRole('button', { name: /LUX CARDS/ }).click()
    }
    const a = await host.newPage(),
      b = await guest.newPage()
    await Promise.all([configure(a, aId), configure(b, bId)])
    await Promise.all([openCards(a), openCards(b)])
    await a.getByRole('button', { name: 'Правила LUX CARDS' }).click()
    await expect(a.getByRole('dialog')).toContainText('На ход 30 секунд')
    await a.getByRole('button', { name: 'Закрыть правила' }).click()
    await a.getByRole('button', { name: 'Создать комнату' }).click()
    const code = await a.locator('.lux-room-code code').innerText()
    await b.getByLabel('Код комнаты').fill(code.toLowerCase())
    await b.getByRole('button', { name: 'Войти по коду' }).click()
    await expect(b.getByText('Ведущий запускает партию.')).toBeVisible()
    await a.getByRole('button', { name: 'Начать партию' }).click()
    await expect(a.locator('.lux-card-hand button')).toHaveCount(7)
    await expect(b.locator('.lux-card-hand button')).toHaveCount(7)
    const fan = await a.locator('.lux-card-hand button').evaluateAll((cards) => cards.slice(0, 2).map((c) => { const r = c.getBoundingClientRect(); return { left: r.left, right: r.right } }))
    expect(fan[1].left).toBeLessThan(fan[0].right)
    await expect(
      b.getByRole('button', { name: 'Взять карту и передать ход' }),
    ).toBeDisabled()
    await a.getByRole('button', { name: 'Взять карту и передать ход' }).click()
    await expect(a.locator('.lux-card-hand button')).toHaveCount(8)
    await expect(b.getByText('Твой ход', { exact: true })).toBeVisible()
    await openCards(b)
    await expect(b.getByText('Твой ход', { exact: true })).toBeVisible()
    expect(
      await a.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(320)
    if (process.env.LUX_CARDS_SCREENSHOT)
      await a.screenshot({
        path: process.env.LUX_CARDS_SCREENSHOT,
        fullPage: true,
      })
    // Set a final discard in the isolated match so the test need not play an
    // entire random deck. The actual winning move still goes through the UI.
    await db.query(`update public.lux_card_matches set
      board = jsonb_set(jsonb_set(board,'{hands,1}',jsonb_build_array(jsonb_build_object('id','fixture-final','kind','number','symbol',board->>'symbol','number',8))),'{turn}','1'),
      version=version+1, due_at=clock_timestamp()+interval '30 seconds'`)
    await expect(b.locator('.lux-card-hand button')).toHaveCount(1)
    await b.locator('.lux-card-hand button').click()
    await expect(b.getByText('Ты победил!')).toBeVisible()
    await expect(a.getByText('Победитель: Гость')).toBeVisible()
    await a.getByRole('button', { name: 'Выйти из комнаты' }).click()
    await expect(a.getByRole('dialog')).toContainText('Выйти из комнаты?')
    await a.getByRole('button', { name: 'Остаться' }).click()
    await expect(a.locator('.lux-room-code code')).toHaveText(code)
    await a.getByRole('button', { name: 'Выйти из комнаты' }).click()
    await a.getByRole('button', { name: 'Выйти', exact: true }).click()
    await expect(a.getByRole('button', { name: 'Создать комнату' })).toBeVisible()
  } finally {
    await Promise.all([host.close(), guest.close()])
    await db.close()
  }
})
