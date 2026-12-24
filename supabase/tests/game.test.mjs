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
  assert.equal(rows.length, 41)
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

const lc = (id, symbol, kind = 'number', number = 1) => ({
  id,
  symbol,
  kind,
  number: kind === 'number' ? number : null,
})
const setLuxBoard = (code, board) =>
  db.query(
    `update public.lux_card_matches set board=$2, due_at=clock_timestamp()+interval '30 seconds' where room_id=(select id from public.lux_card_rooms where code=$1)`,
    [code, board],
  )

test('LUX CARDS rooms are private, capped and recoverable; host passes on leave', async () => {
  const [a, b, c, d, e] = await Promise.all(
    Array.from({ length: 5 }, () => player()),
  )
  const first = (await action('lux_card_create', [a])).room
  assert.match(first.code, /^[0-9A-F]{12}$/)
  assert.deepEqual((await action('lux_card_create', [a])).room, first)
  assert.equal((await action('lux_card_lobby', [b])).room, null)
  for (const p of [b, c, d]) await action('lux_card_join', [p, first.code])
  await assert.rejects(
    action('lux_card_join', [e, first.code]),
    /lux_room_full/,
  )
  assert.equal(
    (await action('lux_card_leave', [a, first.membershipId])).room,
    null,
  )
  assert.equal((await action('lux_card_lobby', [b])).room.members[0].host, true)
  assert.equal((await action('lux_card_lobby', [b])).room.members[0].me, true)
  const back = (await action('lux_card_join', [a, first.code])).room
  assert.notEqual(back.membershipId, first.membershipId)
  assert.equal(
    (await action('lux_card_leave', [a, first.membershipId])).room.membershipId,
    back.membershipId,
  )
  for (const p of [a, b, c, d]) {
    const { room } = await action('lux_card_lobby', [p])
    await action('lux_card_leave', [p, room.membershipId])
  }
  await assert.rejects(
    action('lux_card_join', [e, first.code]),
    /lux_room_not_found/,
  )
})

test('LUX CARDS keeps hands private and handles moves, duplicate turns, restore and timeout', async () => {
  const a = await player(),
    b = await player(),
    outsider = await player()
  const { room } = await action('lux_card_create', [a])
  const matchId = randomUUID()
  await assert.rejects(
    action('lux_card_start', [a, room.membershipId, matchId]),
    /lux_card_need_players/,
  )
  const joined = (await action('lux_card_join', [b, room.code])).room
  await assert.rejects(
    action('lux_card_start', [b, joined.membershipId, matchId]),
    /lux_card_host_only/,
  )
  const {
    room: { match: A },
  } = await action('lux_card_start', [a, room.membershipId, matchId])
  const {
    room: { match: B },
  } = await action('lux_card_lobby', [b])
  assert.equal(A.hand.length, 7)
  assert.equal(B.hand.length, 7)
  assert.equal(new Set([...A.hand, ...B.hand, A.top].map((c) => c.id)).size, 15)
  assert.equal(A.seats[1].count, 7)
  assert.equal(A.deck, undefined)
  assert.equal(A.seats[1].hand, undefined)
  assert.equal((await action('lux_card_lobby', [outsider])).room, null)
  await assert.rejects(
    action('lux_card_join', [outsider, room.code]),
    /lux_room_in_match/,
  )
  await assert.rejects(
    action('lux_card_move', [b, matchId, 0, null, null]),
    /lux_card_not_turn/,
  )
  await assert.rejects(
    action('lux_card_move', [a, matchId, 0, B.hand[0].id, null]),
    /lux_card_illegal/,
  )
  const moved = (await action('lux_card_move', [a, matchId, 0, null, null]))
    .room.match
  const duplicate = (await action('lux_card_move', [a, matchId, 0, null, null]))
    .room.match
  assert.equal(moved.hand.length, 8)
  assert.equal(moved.turn, 1)
  assert.deepEqual(duplicate, moved)
  await db.query(
    `update public.lux_card_room_members set seen_at=clock_timestamp()-interval '40 seconds' where player_id=$1`,
    [b],
  )
  const returned = await action('lux_card_lobby', [b])
  assert.equal(returned.room.match.id, matchId)
  assert.ok(
    Date.parse(returned.room.match.seats[1].returnBy) -
      Date.parse(returned.serverNow) >=
      59000,
  )
  await db.query(
    `update public.lux_card_matches set due_at=clock_timestamp()-interval '1 second' where id=$1`,
    [matchId],
  )
  const expired = (await action('lux_card_move', [b, matchId, 1, null, null]))
    .room.match
  assert.equal(expired.turn, 0)
  assert.equal(expired.version, 2)
  assert.equal(expired.hand.length, 8)
  assert.equal(expired.winner, null)
  assert.equal(expired.lastAction, 'timeout')
  assert.equal((await action('lux_card_lobby', [a])).room.match.version, 2)
})

test('LUX CARDS server enforces symbols and implements +2, reverse, skip, wild and victory', async () => {
  const a = await player(),
    b = await player()
  const { room } = await action('lux_card_create', [a])
  await action('lux_card_join', [b, room.code])
  const matchId = randomUUID()
  await action('lux_card_start', [a, room.membershipId, matchId])
  await setLuxBoard(room.code, {
    deck: [lc('drawA', 'crown'), lc('drawB', 'gem')],
    discard: [lc('top', 'sun', 'number', 9)],
    symbol: 'sun',
    turn: 0,
    direction: 1,
    hands: [
      [
        lc('penalty', 'sun', 'plus2'),
        lc('reverse', 'sun', 'reverse'),
        lc('skip', 'sun', 'skip'),
        lc('wild', null, 'wild'),
        lc('last', 'moon'),
      ],
      [lc('opponent', 'crown')],
    ],
  })
  await assert.rejects(
    action('lux_card_move', [a, matchId, 0, 'last', null]),
    /lux_card_illegal/,
  )
  const play = async (version, card, symbol = null) =>
    (await action('lux_card_move', [a, matchId, version, card, symbol])).room
      .match
  const penalty = await play(0, 'penalty')
  assert.equal(penalty.seats[1].count, 3)
  assert.equal(penalty.turn, 0)
  const reverse = await play(1, 'reverse')
  assert.equal(reverse.direction, -1)
  assert.equal(reverse.turn, 0)
  assert.equal((await play(2, 'skip')).turn, 0)
  await assert.rejects(play(3, 'wild'), /lux_card_illegal/)
  const wild = await play(3, 'wild', 'moon')
  assert.equal(wild.symbol, 'moon')
  assert.equal(wild.turn, 1)
  assert.equal(wild.hand.length, 1)
  await action('lux_card_move', [b, matchId, 4, null, null])
  const finished = await play(5, 'last')
  assert.equal(finished.winner, 0)
  assert.equal(finished.hand.length, 0)
  assert.equal((await action('get_state', [a])).player.lux, 0)
})

test('Durak creates private rooms, enforces five-seat capacity, and starts six-card hands', async () => {
  const [a, b, c, d, e, f] = await Promise.all(
    Array.from({ length: 6 }, () => player()),
  )
  const { room } = await action('durak_create', [a])
  assert.match(room.code, /^[0-9A-F]{12}$/)
  await assert.rejects(
    action('durak_start', [a, room.membershipId, randomUUID()]),
    /durak_need_players/,
  )
  const bRoom = (await action('durak_join', [b, room.code])).room
  await assert.rejects(
    action('durak_start', [b, bRoom.membershipId, randomUUID()]),
    /durak_host_only/,
  )
  for (const p of [c, d, e]) await action('durak_join', [p, room.code])
  await assert.rejects(action('durak_join', [f, room.code]), /durak_room_full/)
  const started = (
    await action('durak_start', [a, room.membershipId, randomUUID()])
  ).room.match
  assert.equal(started.seats.length, 5)
  assert.ok(started.seats.every((x) => x.count === 6))
  assert.equal(started.deckCount, 6)
  assert.ok(['clubs', 'diamonds', 'hearts', 'spades'].includes(started.trump))
  assert.equal(started.table.length, 0)
})

test('Durak server validates attacks, beats, take, finish and turn ownership', async () => {
  const a = await player(),
    b = await player()
  const { room } = await action('durak_create', [a])
  const joined = (await action('durak_join', [b, room.code])).room
  const matchId = randomUUID()
  await action('durak_start', [a, room.membershipId, matchId])
  // Deterministic legal fixture in the isolated DB, preserving all RPC checks.
  const roomId = (
    await db.query(`select id from public.durak_rooms where code=$1`, [
      room.code,
    ])
  ).rows[0].id
  const board = {
    deck: [{ id: 'deck:6', suit: 'clubs', rank: 6 }],
    trump: 'spades',
    limit: 3,
    variant: 'throw-in',
    hands: [
      [
        { id: 'a:6', suit: 'clubs', rank: 6 },
        { id: 'a:8', suit: 'hearts', rank: 8 },
      ],
      [
        { id: 'b:9', suit: 'clubs', rank: 9 },
        { id: 'b:7', suit: 'spades', rank: 7 },
        { id: 'b:6', suit: 'diamonds', rank: 6 },
      ],
    ],
    table: [],
    attacker: 0,
    defender: 1,
  }
  await db.query(
    `update public.durak_matches set board=$2,version=0 where room_id=$1`,
    [roomId, board],
  )
  await assert.rejects(
    action('durak_move', [b, matchId, 0, 'attack', 'b:9']),
    /durak_wrong_turn/,
  )
  const attacked = (
    await action('durak_move', [a, matchId, 0, 'attack', 'a:6'])
  ).room.match
  await assert.rejects(
    action('durak_move', [a, matchId, 1, 'throw', 'a:8']),
    /durak_bad_card/,
  )
  assert.equal(attacked.table.length, 1)
  await assert.rejects(
    action('durak_move', [a, matchId, 1, 'defend', 'a:8']),
    /durak_wrong_turn/,
  )
  await assert.rejects(
    action('durak_move', [b, matchId, 1, 'defend', 'b:6']),
    /durak_cannot_beat/,
  )
  const defended = (
    await action('durak_move', [b, matchId, 1, 'defend', 'b:9'])
  ).room.match
  assert.equal(defended.table[0].defense.id, 'b:9')
  assert.equal(defended.seats[1].count, 2)
  const stale = (await action('durak_move', [b, matchId, 1, 'defend', 'b:9']))
    .room.match
  assert.deepEqual(stale, defended)
  const finished = (await action('durak_move', [a, matchId, 2, 'finish', null]))
    .room.match
  assert.equal(finished.table.length, 0)
  assert.equal(finished.attacker, 1)
  assert.equal(finished.defender, 0)
  assert.equal(finished.deckCount, 0)

  // The defender can instead take; table cards return to their hand.
  const match2 = randomUUID()
  await db.query(
    `update public.durak_matches set id=$2,board=$3,version=0,loser=null where room_id=$1`,
    [roomId, match2, { ...board, table: [] }],
  )
  await action('durak_move', [a, match2, 0, 'attack', 'a:6'])
  const taken = (await action('durak_move', [b, match2, 1, 'take', null])).room
    .match
  assert.equal(taken.table.length, 0)
  assert.equal(taken.seats[1].count, 4)
  assert.equal(taken.attacker, 0)
  assert.equal(taken.defender, 1)
})

test("social search, friend requests, removal and blocking stay private and consistent", async () => {
  const a = await player(),
    b = await player(),
    c = await player();
  await db.query(`update public.players set username=$2 where telegram_id=$1`, [
    id - 1,
    "luxe_friend",
  ]);
  const search = await action("social_search", [a, "luxe"]);
  assert.ok(search.players.some((x) => x.id === b && x.relation === "none"));
  assert.equal((await action("social_search", [a, "x"])).players.length, 0);
  await action("social_change", [a, "send", b]);
  assert.equal(
    (
      await action("social_search", [
        b,
        (
          await db.query("select public_id from public.players where id=$1", [
            a,
          ])
        ).rows[0].public_id,
      ])
    ).players[0].relation,
    "incoming",
  );
  assert.equal((await action("social_state", [b])).incoming.length, 1);
  await assert.rejects(
    action("social_change", [a, "send", b]),
    /social_request_exists/,
  );
  const accepted = await action("social_change", [b, "accept", a]);
  assert.equal(accepted.friends.length, 1);
  assert.equal((await action("social_state", [a])).friends.length, 1);
  await action("social_change", [a, "remove", b]);
  await action("social_change", [b, "send", a]);
  await action("social_change", [a, "block", b]);
  assert.equal((await action("social_state", [a])).blocked.length, 1);
  assert.equal((await action("social_state", [a])).incoming.length, 0);
  assert.equal(
    (await action("social_search", [a, "luxe"])).players.some(
      (x) => x.id === b,
    ),
    false,
  );
  await assert.rejects(
    action("social_change", [b, "send", a]),
    /social_blocked/,
  );
  await action("social_change", [a, "unblock", b]);
  await action("social_change", [b, "send", c]);
  await action("social_change", [c, "decline", b]);
  assert.equal((await action("social_state", [c])).incoming.length, 0);
  await action("social_change", [b, "send", c]);
  await action("social_change", [b, "cancel", c]);
  assert.equal((await action("social_state", [b])).outgoing.length, 0);
  await assert.rejects(action("social_change", [a, "send", a]), /social_self/);
});

test('public profile returns safe fields and hides blocked or self profiles', async () => {
  const a = await player(), b = await player()
  const profile = (await action('social_profile', [a, b])).profile
  assert.equal(profile.name, 'Тест LUXURY')
  assert.match(profile.publicId, /^LX-/)
  assert.equal(Object.hasOwn(profile, 'lux'), false)
  assert.equal((await action('social_profile', [a, a])).profile, null)
  await action('social_change', [a, 'block', b])
  assert.equal((await action('social_profile', [a, b])).profile, null)
  assert.equal((await action('social_profile', [b, a])).profile, null)
})

test('LUX CARDS foundation keeps collection storage isolated and enforces one original plus separate copies', async () => {
  const p = await player()
  const rarity = (await db.query("select id from public.lux_card_rarities order by sort")).rows
  const series = (await db.query("select id from public.lux_card_series order by sort")).rows
  assert.deepEqual(rarity.map(x => x.id), ['common','uncommon','rare','epic','legendary','mythic','divine'])
  assert.deepEqual(series.map(x => x.id), ['royal_dynasty','legendary_symbols','shadow_elite','eternal_warriors'])
  assert.equal(await scalar("select count(*)::int as value from public.lux_card_cases"), 9)
  const config = await scalar("select value from public.lux_card_config where key='card_case_odds'")
  for (const [id, odds] of Object.entries(config)) {
    assert.equal(odds.reduce((n, x) => n + x, 0), 10000, `${id} odds total`)
  }
  const cardId = 'fixture_card_one'
  await db.query("insert into public.lux_card_catalog(id,series_id,rarity_id,title,subtitle,art_key) values($1,'royal_dynasty','common','KING','THE LAST RULER','fixture/king')", [cardId])
  const original = (await db.query("insert into public.lux_card_collection(player_id,card_id,source) values($1,$2,'case') returning id", [p,cardId])).rows[0].id
  await assert.rejects(db.query("insert into public.lux_card_collection(player_id,card_id,source) values($1,$2,'case')", [p,cardId]), /duplicate key/)
  await db.query("insert into public.lux_card_duplicates(collection_id,player_id,card_id,source) values($1,$2,$3,'case'),($1,$2,$3,'case')", [original,p,cardId])
  assert.equal(await scalar('select count(*)::int as value from public.lux_card_duplicates where player_id=$1', [p]), 2)
  assert.equal(await scalar('select count(*)::int as value from public.player_items where player_id=$1', [p]), 0)
})

test('LUX CARDS launch catalogue defines 112 unique identities across four series and seven rarities', async () => {
  assert.equal(await scalar("select count(*)::int as value from public.lux_card_catalog where id <> 'fixture_card_one'"), 112)
  const matrix = (await db.query("select series_id,rarity_id,count(*)::int as n from public.lux_card_catalog where id <> 'fixture_card_one' group by series_id,rarity_id")).rows
  assert.equal(matrix.length, 28)
  assert.ok(matrix.every(x => x.n === 4))
  assert.equal(await scalar("select count(distinct title)::int as value from public.lux_card_catalog where id <> 'fixture_card_one'"),112)
})

test('LUX CARDS album is server-derived, pin slots are capped at two and owned only', async () => {
  const p = await player()
  const cardId = 'fixture_card_one'
  const original = (await db.query("insert into public.lux_card_collection(player_id,card_id,source) values($1,$2,'case') returning id", [p,cardId])).rows[0].id
  const album = await action('lux_cards_album', [p])
  const entry = album.cards.find(x => x.id === cardId)
  assert.equal(entry.owned, true)
  assert.equal(entry.level, 1)
  assert.equal(album.cards.length, 113) // includes the isolated fixture card created by prior tests
  await action('lux_cards_pin', [p,original,1])
  assert.equal((await action('lux_cards_album',[p])).cards.find(x=>x.id===cardId).pinnedSlot,1)
  await assert.rejects(action('lux_cards_pin',[p,999999,2]),/lux_card_not_owned/)
  await assert.rejects(action('lux_cards_pin',[p,original,3]),/lux_card_bad_slot/)
})

test('LUX CARDS duplicate exchange is atomic, idempotent and cannot consume originals', async () => {
  const p = await player(), request = randomUUID(), cardId='fixture_card_one'
  const original = (await db.query("insert into public.lux_card_collection(player_id,card_id,source) values($1,$2,'case') returning id", [p,cardId])).rows[0].id
  const copies = (await db.query("insert into public.lux_card_duplicates(collection_id,player_id,card_id,source) values($1,$2,$3,'case'),($1,$2,$3,'case') returning id", [original,p,cardId])).rows.map(x=>x.id)
  const first = await action('lux_cards_exchange_duplicates',[p,copies,request])
  const retry = await action('lux_cards_exchange_duplicates',[p,copies,request])
  assert.deepEqual(first,retry)
  assert.equal(first.exchanged,2)
  assert.equal(first.fragments,10)
  assert.equal(await scalar('select count(*)::int as value from public.lux_card_duplicates where player_id=$1',[p]),0)
  assert.equal(await scalar('select count(*)::int as value from public.lux_card_collection where player_id=$1',[p]),1)
  assert.equal(await scalar('select count(*)::int as value from public.lux_card_fragment_ledger where player_id=$1',[p]),1)
})

test('LUX CARDS upgrade uses the current-level table and mutually exclusive payment', async () => {
  const p = await player(), cardId='fixture_card_one'
  const collection = (await db.query("insert into public.lux_card_collection(player_id,card_id,source) values($1,$2,'case') returning id",[p,cardId])).rows[0].id
  const copy=(await db.query("insert into public.lux_card_duplicates(collection_id,player_id,card_id,source) values($1,$2,$3,'case') returning id",[collection,p,cardId])).rows[0].id
  const first=await action('lux_cards_upgrade',[p,collection,'duplicates',randomUUID()])
  assert.equal(first.level,2)
  assert.equal(first.duplicatesSpent,1)
  assert.equal(await scalar('select count(*)::int as value from public.lux_card_duplicates where id=$1',[copy]),0)
  await db.query('insert into public.lux_card_fragment_wallet(player_id,balance) values($1,10)',[p])
  const second=await action('lux_cards_upgrade',[p,collection,'fragments',randomUUID()])
  assert.equal(second.level,3)
  assert.equal(second.fragmentsSpent,10)
  assert.equal(await scalar('select balance as value from public.lux_card_fragment_wallet where player_id=$1',[p]),0)
  assert.equal(await scalar('select count(*)::int as value from public.lux_card_upgrade_history where player_id=$1',[p]),2)
})
