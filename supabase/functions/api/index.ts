// Единая серверная функция игры. Клиент присылает только действие —
// все начисления и проверки выполняет база данных.
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { verifyInitData } from './auth.ts'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  })

const db = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  {
    auth: { persistSession: false },
  },
)

type Body = Record<string, unknown>
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const uuid = (v: unknown) => typeof v === 'string' && UUID.test(v)
const text = (v: unknown, max = 64) =>
  typeof v === 'string' && v.length >= 1 && v.length <= max
const id = (v: unknown) => Number.isSafeInteger(v) && (v as number) > 0

// действие -> [функция базы, её аргументы или null, если запрос неверный]
const ACTIONS: Record<string, [string, (b: Body) => Body | null]> = {
  state: ['get_state', () => ({})],
  claim_daily: ['claim_daily', () => ({})],
  cases: ['get_cases', () => ({})],
  open_case: [
    'open_case',
    (b) =>
      text(b.caseId) && uuid(b.requestId)
        ? { p_case: b.caseId, p_request: b.requestId }
        : null,
  ],
  rotate_seed: [
    'rotate_seed',
    (b) => (text(b.clientSeed) ? { p_client_seed: b.clientSeed } : null),
  ],
  mini: ['mini_state', (b) => (text(b.game) ? { p_game: b.game } : null)],
  play: [
    'play_mini',
    (b) =>
      text(b.game) && text(b.choice) && uuid(b.requestId)
        ? { p_game: b.game, p_choice: b.choice, p_request: b.requestId }
        : null,
  ],
  mult_start: [
    'mult_start',
    (b) => (uuid(b.requestId) ? { p_request: b.requestId } : null),
  ],
  mult_check: [
    'mult_update',
    (b) => (id(b.roundId) ? { p_round: b.roundId, p_stop: false } : null),
  ],
  mult_stop: [
    'mult_update',
    (b) => (id(b.roundId) ? { p_round: b.roundId, p_stop: true } : null),
  ],
  wheel: ['get_wheel', () => ({})],
  wheel_spin: [
    'spin_wheel',
    (b) => (uuid(b.requestId) ? { p_request: b.requestId } : null),
  ],
  blackjack: ['blackjack_info', () => ({})],
  blackjack_start: [
    'blackjack_start',
    (b) => (uuid(b.requestId) ? { p_request: b.requestId } : null),
  ],
  blackjack_hit: [
    'blackjack_hit',
    (b) =>
      id(b.roundId) && uuid(b.requestId)
        ? { p_round: b.roundId, p_request: b.requestId }
        : null,
  ],
  blackjack_stand: [
    'blackjack_stand',
    (b) =>
      id(b.roundId) && uuid(b.requestId)
        ? { p_round: b.roundId, p_request: b.requestId }
        : null,
  ],
  lux_card_lobby: ['lux_card_lobby', () => ({})],
  lux_card_create: ['lux_card_create', () => ({})],
  lux_card_join: [
    'lux_card_join',
    (b) =>
      typeof b.code === 'string' && /^[0-9A-F]{12}$/.test(b.code)
        ? { p_code: b.code }
        : null,
  ],
  lux_card_leave: [
    'lux_card_leave',
    (b) => (uuid(b.membershipId) ? { p_membership: b.membershipId } : null),
  ],
  lux_card_start: [
    'lux_card_start',
    (b) =>
      uuid(b.membershipId) && uuid(b.requestId)
        ? { p_membership: b.membershipId, p_request: b.requestId }
        : null,
  ],
  lux_card_move: [
    'lux_card_move',
    (b) =>
      uuid(b.matchId) &&
      Number.isSafeInteger(b.version) &&
      (b.version as number) >= 0 &&
      (b.version as number) <= 2147483647 &&
      (b.cardId === null || text(b.cardId, 24)) &&
      (b.symbol === null || text(b.symbol, 8))
        ? {
            p_match: b.matchId,
            p_version: b.version,
            p_card: b.cardId,
            p_symbol: b.symbol,
          }
        : null,
  ],
  durak_lobby: ['durak_lobby', () => ({})],
  durak_create: ['durak_create', () => ({})],
  durak_join: [
    'durak_join',
    (b) =>
      typeof b.code === 'string' && /^[0-9A-F]{12}$/.test(b.code)
        ? { p_code: b.code }
        : null,
  ],
  durak_leave: [
    'durak_leave',
    (b) => (uuid(b.membershipId) ? { p_membership: b.membershipId } : null),
  ],
  durak_start: [
    'durak_start',
    (b) =>
      uuid(b.membershipId) &&
      uuid(b.requestId) &&
      (b.variant === 'throw-in' || b.variant === 'transfer')
        ? {
            p_membership: b.membershipId,
            p_request: b.requestId,
            p_variant: b.variant,
          }
        : null,
  ],
  durak_move: [
    'durak_move',
    (b) =>
      uuid(b.matchId) &&
      Number.isInteger(b.version) &&
      (b.version as number) >= 0 &&
      (b.version as number) <= 2147483647 &&
      ((['attack', 'throw', 'defend', 'transfer'].includes(String(b.move)) &&
        typeof b.cardId === 'string' &&
        /^(clubs|diamonds|hearts|spades):(6|7|8|9|10|11|12|13|14)$/.test(
          b.cardId,
        )) ||
        ((b.move === 'take' || b.move === 'finish') && b.cardId === null))
        ? {
            p_match: b.matchId,
            p_version: b.version,
            p_action: b.move,
            p_card: b.cardId,
          }
        : null,
  ],
  inventory: ['get_inventory', () => ({})],
  lux_cards_album: ['lux_cards_album', () => ({})],
  lux_cards_pin: [
    'lux_cards_pin',
    (b) => id(b.collectionId) && (b.slot === 1 || b.slot === 2)
      ? { p_collection: b.collectionId, p_slot: b.slot } : null,
  ],
  lux_cards_upgrade: [
    'lux_cards_upgrade',
    (b) => id(b.collectionId) && (b.payment === 'duplicates' || b.payment === 'fragments') && uuid(b.requestId)
      ? { p_collection: b.collectionId, p_payment: b.payment, p_request: b.requestId } : null,
  ],
  lux_cards_exchange: [
    'lux_cards_exchange_duplicates',
    (b) => Array.isArray(b.duplicateIds) && b.duplicateIds.length >= 1 && b.duplicateIds.length <= 100 && b.duplicateIds.every(id) && uuid(b.requestId)
      ? { p_duplicate_ids: b.duplicateIds, p_request: b.requestId } : null,
  ],
  tasks: ['get_tasks', () => ({})],
  claim_task: [
    'claim_task',
    (b) => (text(b.taskId) ? { p_task: b.taskId } : null),
  ],
  social_state: ['social_state', () => ({})],
  social_profile: ['social_profile', b => (uuid(b.targetId) ? { p_target: b.targetId } : null)],
  social_search: [
    'social_search',
    (b) => (text(b.query, 48) && b.query.trim().length >= 2 ? { p_query: b.query.trim() } : null),
  ],
  social_change: [
    'social_change',
    (b) => uuid(b.targetId) && ['send','accept','decline','cancel','remove','block','unblock'].includes(String(b.change))
      ? { p_action: b.change, p_target: b.targetId } : null,
  ],
  upgrade: [
    'upgrade_item',
    (b) =>
      id(b.targetId) &&
      Array.isArray(b.materialIds) &&
      b.materialIds.length === 2 &&
      b.materialIds.every(id) &&
      uuid(b.requestId)
        ? {
            p_target: b.targetId,
            p_materials: b.materialIds,
            p_request: b.requestId,
          }
        : null,
  ],
}
const KNOWN_ERRORS = [
  'insufficient_lux',
  'daily_used',
  'case_not_found',
  'lux_card_bad_slot', 'lux_card_not_owned', 'lux_card_bad_request', 'lux_card_bad_duplicates', 'lux_card_max_level', 'lux_card_insufficient_duplicates', 'lux_card_insufficient_fragments',
  'wheel_used',
  'daily_required',
  'round_active',
  'round_not_found',
  'bad_materials',
  'max_level',
  'bad_choice',
  'task_not_found',
  'task_not_complete',
  'lux_room_already_joined',
  'lux_room_not_found',
  'lux_room_full',
  'lux_room_bad_code',
  'lux_room_in_match',
  'lux_card_illegal',
  'lux_card_host_only',
  'lux_card_need_players',
  'lux_card_not_turn',
  'durak_bad_code',
  'durak_already_joined',
  'durak_room_not_found',
  'durak_match_active',
  'durak_room_full',
  'durak_host_only',
  'durak_need_players',
  'durak_wrong_turn',
  'durak_need_defense',
  'durak_table_full',
  'durak_bad_card',
  'durak_cannot_beat',
  'durak_cannot_transfer',
  'durak_bad_action',
  'social_self', 'social_player_not_found', 'social_blocked', 'social_already_friends',
  'social_incoming_exists', 'social_request_exists', 'social_request_missing',
  'social_not_friends', 'social_not_blocked', 'social_bad_action',
]

async function rpc<T>(name: string, args: Body): Promise<T> {
  const { data, error } = await db.rpc(name, args)
  if (error) throw new Error(`${name}: ${error.message}`)
  return data as T
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  const botToken = Deno.env.get('TELEGRAM_BOT_TOKEN')
  if (!botToken) return json({ error: 'bot_token_missing' }, 503)

  const header = req.headers.get('authorization') ?? ''
  const user = header.startsWith('tma ')
    ? await verifyInitData(header.slice(4), botToken)
    : null
  if (!user) return json({ error: 'unauthorized' }, 401)

  let body: Body
  try {
    body = (await req.json()) ?? {}
  } catch {
    return json({ error: 'bad_request' }, 400)
  }
  const { action } = body
  if (typeof action !== 'string' || !Object.hasOwn(ACTIONS, action))
    return json({ error: 'unknown_action' }, 400)
  const [fn, toArgs] = ACTIONS[action]
  const args = toArgs(body)
  if (!args) return json({ error: 'bad_request' }, 400)

  try {
    const playerId = await rpc<string>('upsert_player', {
      p_telegram_id: user.id,
      p_first_name: user.first_name,
      p_last_name: user.last_name ?? null,
      p_username: user.username ?? null,
      p_photo_url: user.photo_url ?? null,
      p_language_code: user.language_code ?? null,
    })
    const { data: player, error } = await db
      .from('players')
      .select('is_banned')
      .eq('id', playerId)
      .single()
    if (error) throw new Error(error.message)
    if (player.is_banned) return json({ error: 'banned' }, 403)

    return json(await rpc(fn, { p_player: playerId, ...args }))
  } catch (e) {
    const known = KNOWN_ERRORS.find(
      (code) => e instanceof Error && e.message.includes(code),
    )
    if (known) return json({ error: known }, 409)
    console.error(e)
    return json({ error: 'server_error' }, 500)
  }
})
