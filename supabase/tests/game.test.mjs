import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { after, before, test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'

const db = new PGlite({ extensions: { pgcrypto } })
const migrations = new URL('../migrations/', import.meta.url)
const scalar = async (q, args) => (await db.query(q, args)).rows[0].value
const action = (name, args = []) =>
  scalar(
    `select public.${name}(${args.map((_, i) => `$${i + 1}`).join(',')}) as value`,
    args,
  )
let id = 100
const player = () =>
  action('upsert_player', [++id, 'Тест LUXURY', null, null, null, null])

before(async () => {
  // Minimal equivalents of the existing Supabase platform roles and grants, in memory only.
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema extensions;
    create extension pgcrypto with schema extensions;
    grant usage on schema extensions to service_role;
    alter default privileges in schema public grant all on tables to service_role;
    alter default privileges in schema public grant all on sequences to service_role;
  `)
  for (const file of (await readdir(migrations))
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    await db.exec(await readFile(new URL(file, migrations), 'utf8'))
  }
})
after(async () => db.close())

test('seven valid case distributions, prize pools, and eight valid wheel sectors', async () => {
  const rows = (
    await db.query(`select c.id, count(o.rarity)::int as tiers, sum(o.weight)::int as total
    from public.cases c join public.case_odds o on o.case_id = c.id and o.version = c.odds_version group by c.id`)
  ).rows
  assert.equal(rows.length, 7)
  assert.ok(rows.every((r) => r.tiers === 5 && r.total === 10000))
  assert.equal(
    await scalar(
      'select count(*)::int as value from public.items where active',
    ),
    31,
  )
  assert.equal(
    await scalar(`select count(*)::int as value
    from public.cases c join public.case_odds o on o.case_id = c.id and o.version = c.odds_version
    where o.weight > 0 and not exists (select 1 from public.items i where i.item_set=c.item_set and i.rarity=o.rarity and i.active)`),
    0,
  )
  const sectors = (await action('get_wheel', [await player()])).sectors
  assert.equal(sectors.length, 8)
  assert.equal(
    sectors.reduce((n, s) => n + s.weight, 0),
    10000,
  )
})

test('daily login credits exactly once and persists in the ledger', async () => {
  const p = await player()
  const first = await action('claim_daily', [p])
  const retry = await action('claim_daily', [p])
  assert.deepEqual(first.claimed, { lux: 50, xp: 10, day: 1 })
  assert.equal(retry.claimed, null)
  assert.equal(retry.player.lux, 50)
  assert.equal(retry.player.xp, 10)
  assert.equal(retry.history.length, 1)
})

test('paid case balances, inventory and deduplication agree', async () => {
  const p = await player()
  await assert.rejects(
    action('open_case', [p, 'standard', randomUUID()]),
    /insufficient_lux/,
  )
  assert.equal((await action('get_inventory', [p])).inventory.length, 0)
  await action('apply_lux', [p, 100, 'test_fixture', 'test:fund'])
  const key = randomUUID()
  const first = await action('open_case', [p, 'standard', key])
  const retry = await action('open_case', [p, 'standard', key])
  assert.deepEqual(first.opening, retry.opening)
  assert.equal(retry.state.player.lux, 0)
  assert.equal(
    retry.state.history.filter((x) => x.reason === 'case_open').length,
    1,
  )
  assert.equal(retry.cases.opened, 1)
  const { inventory } = await action('get_inventory', [p])
  assert.equal(inventory.length, 1)
  assert.equal(inventory[0].itemId, first.opening.itemId)
})

test('Daily case is free once per game day, even with a different request ID', async () => {
  const p = await player(),
    key = randomUUID()
  const first = await action('open_case', [p, 'daily', key])
  const retry = await action('open_case', [p, 'daily', key])
  assert.deepEqual(first.opening, retry.opening)
  await assert.rejects(
    action('open_case', [p, 'daily', randomUUID()]),
    /daily_used/,
  )
  assert.equal((await action('get_inventory', [p])).inventory.length, 1)
  assert.equal(retry.state.player.lux, 0)
})

test('wheel requires daily login and records exactly one reward', async () => {
  const p = await player(),
    key = randomUUID()
  await assert.rejects(action('spin_wheel', [p, key]), /daily_required/)
  await action('claim_daily', [p])
  const a = await action('spin_wheel', [p, key])
  const b = await action('spin_wheel', [p, key])
  assert.deepEqual(a.round, b.round)
  assert.deepEqual(a.state, b.state)
  assert.ok(a.round.lux || a.round.xp || a.round.itemId)
  await assert.rejects(action('spin_wheel', [p, randomUUID()]), /wheel_used/)
})

test('solo choices and multiplier settle through the server once', async () => {
  const p = await player(),
    key = randomUUID()
  const a = await action('play_mini', [p, 'coin', 'heads', key])
  const b = await action('play_mini', [p, 'coin', 'heads', key])
  assert.deepEqual(a.round, b.round)
  assert.equal(a.mini.history.length, 1)
  assert.equal(b.state.player.lux, 0)
  assert.equal(b.state.player.xp, 10)
  const start = await action('mult_start', [p, randomUUID()])
  assert.equal(start.round.active, true)
  assert.equal(start.round.limit, null)
  const stop = await action('mult_update', [p, start.round.id, true])
  const repeat = await action('mult_update', [p, start.round.id, true])
  assert.equal(stop.round.active, false)
  assert.deepEqual(stop.round, repeat.round)
  assert.equal(repeat.state.player.xp, 20)
})

test('blackjack dealer consumes cards from the queue until 17', async () => {
  const state = {
    player: [],
    dealer: [
      { rank: '10', suit: 'spades', value: 10 },
      { rank: '2', suit: 'hearts', value: 2 },
    ],
    deck: [
      { rank: '3', suit: 'clubs', value: 3 },
      { rank: '4', suit: 'diamonds', value: 4 },
      { rank: '5', suit: 'spades', value: 5 },
    ],
  }
  const final = await action('blackjack_dealer_play', [state])
  assert.equal(final.dealer.length, 4)
  assert.equal(final.deck.length, 1)
  assert.equal(await action('blackjack_total', [final.dealer]), 19)
})

test('blackjack deals a unique server hand and settles hit/stand idempotently', async () => {
  const p = await player()
  const started = await action('blackjack_start', [p, randomUUID()])
  assert.equal(started.round.game, 'blackjack')
  assert.equal(started.round.playerCards.length, 2)
  assert.equal(started.round.dealerCards.length, 2)
  if (started.round.active) {
    const key = randomUUID()
    const stood = await action('blackjack_stand', [p, started.round.id, key])
    const retry = await action('blackjack_stand', [p, started.round.id, key])
    assert.equal(stood.round.active, false)
    assert.deepEqual(stood.round, retry.round)
    assert.ok(['won', 'lost', 'push'].includes(stood.round.status))
    assert.ok(stood.round.dealerTotal >= 17 || stood.round.dealerTotal > 21)
  } else {
    assert.ok(['blackjack', 'lost', 'push'].includes(started.round.status))
  }
  const info = await action('blackjack_info', [p])
  assert.equal(info.round.id, started.round.id)
})

test('all application tables use RLS; private RPCs are restricted to the service role', async () => {
  const { rows } = await db.query(
    `select relname, relrowsecurity from pg_class where relnamespace='public'::regnamespace and relkind='r'`,
  )
  assert.equal(rows.length, 16)
  assert.ok(rows.every((t) => t.relrowsecurity))
  for (const role of ['anon', 'authenticated']) {
    const rights = await db.query(
      `select proname from pg_proc where pronamespace='public'::regnamespace and has_function_privilege($1,oid,'EXECUTE')`,
      [role],
    )
    assert.deepEqual(rights.rows, [])
  }
  assert.equal(
    await scalar(
      "select has_function_privilege('service_role','public.open_case(uuid,text,uuid)','EXECUTE') as value",
    ),
    true,
  )
})

test('task milestones use cases, mini-games and only free daily wheel spins', async () => {
  const p = await player()
  const before = await action('get_tasks', [p])
  assert.deepEqual(
    before.tasks.map((t) => [t.id, t.target]),
    [
      ['cases-3', 3],
      ['cases-5', 5],
      ['cases-10', 10],
      ['mini-3', 3],
      ['mini-5', 5],
      ['mini-10', 10],
      ['wheel-7', 7],
    ],
  )
  assert.equal(
    before.tasks.every((t) => t.progress === 0 && !t.available),
    true,
  )
  await assert.rejects(
    action('claim_task', [p, 'cases-3']),
    /task_not_complete/,
  )

  await action('apply_lux', [p, 1000, 'test_fixture', 'task-case-fund'])
  for (let i = 0; i < 3; i++)
    await action('open_case', [p, 'standard', crypto.randomUUID()])
  for (let i = 0; i < 3; i++)
    await action('play_mini', [
      p,
      'coin',
      i % 2 ? 'heads' : 'tails',
      crypto.randomUUID(),
    ])
  const progress = await action('get_tasks', [p])
  assert.equal(progress.tasks.find((t) => t.id === 'cases-3').progress, 3)
  assert.equal(progress.tasks.find((t) => t.id === 'mini-3').progress, 3)
  assert.equal(progress.tasks.find((t) => t.id === 'wheel-7').progress, 0)
  assert.equal(
    progress.tasks
      .find((t) => t.id === 'wheel-7')
      .description.includes('бесплатное ежедневное колесо'),
    true,
  )

  const claimed = await action('claim_task', [p, 'cases-3'])
  assert.equal(claimed.tasks.find((t) => t.id === 'cases-3').claimed, true)
  const retry = await action('claim_task', [p, 'cases-3'])
  assert.equal(retry.state.player.lux, 730)
  assert.equal(
    (
      await db.query(
        "select count(*)::int as count from public.lux_ledger where player_id=$1 and reason='task:cases-3'",
        [p],
      )
    ).rows[0].count,
    1,
  )

  await action('claim_daily', [p])
  await action('spin_wheel', [p, crypto.randomUUID()])
  const wheel = await action('get_tasks', [p])
  assert.equal(wheel.tasks.find((t) => t.id === 'wheel-7').progress, 1)
  assert.equal(wheel.tasks.find((t) => t.id === 'wheel-7').available, false)
})
