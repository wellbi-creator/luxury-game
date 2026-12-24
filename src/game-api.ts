import { ApiError, isDemo, request, type State } from './api'
export type Rarity =
  'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'mythic'
export type Item = {
  id: string
  name: string
  kind: string
  shape: string
  rarity: Rarity
  set: string
}
export type Case = {
  id: string
  name: string
  description: string
  price: number
  set: string
  odds: Partial<Record<Rarity, number>>
  usedToday: boolean
}
export type Cases = {
  cases: Case[]
  items: Item[]
  owned: Record<string, number>
  levels: Record<string, number>
  opened: number
  recent: { caseId: string; itemId: string; at: string }[]
  fair: { serverSeedHash: string; clientSeed: string; nonce: number }
}
export type Inventory = {
  items: Item[]
  inventory: { id: number; itemId: string; rarity: Rarity; level: number }[]
  history: { itemId: string; from: Rarity; to: Rarity; at: string }[]
}
export type Game = 'roulette' | 'coin' | 'guess' | 'multiplier'
export type BlackjackCard = {
  rank: string
  suit: string
  value: number
  hidden?: boolean
}
export type BlackjackRound = {
  id: number
  game: 'blackjack'
  status: 'active' | 'blackjack' | 'won' | 'lost' | 'push'
  result: string | null
  active: boolean
  playerCards: BlackjackCard[]
  dealerCards: BlackjackCard[]
  playerTotal: number
  dealerTotal: number | null
  at: string
}
export type BlackjackResponse = { round: BlackjackRound | null; state: State }
export type Round = {
  id: number
  game: Game | 'wheel'
  choice: string | null
  result: string | null
  win: boolean | null
  xp: number
  lux: number
  itemId: string | null
  at: string
  active: boolean
  limit: number | null
  growth: number | null
  elapsedMs: number | null
}
export type Mini = {
  game: Game
  xpPerRound: number
  rewardsLeft: number
  history: Round[]
  active: Round | null
}
export type Sector = {
  id: string
  type: 'lux' | 'xp' | 'item'
  amount?: number
  weight: number
}
export type Wheel = {
  sectors: Sector[]
  dailyClaimed: boolean
  today: Round | null
  resetsAt: string
  items: Item[]
}
export type GameResponse = { round: Round; mini: Mini; state: State }
export type OpenResponse = {
  opening: { caseId: string; itemId: string }
  cases: Cases
  state: State
}
export type SpinResponse = { round: Round; wheel: Wheel; state: State }
export const gameApi = {
  cases: () => request<Cases>('cases'),
  inventory: () => request<Inventory>('inventory'),
  mini: (game: Game) => request<Mini>('mini', { game }),
  wheel: () => request<Wheel>('wheel'),
  open: (caseId: string, requestId: string) =>
    request<OpenResponse>('open_case', { caseId, requestId }),
  play: (game: Game, choice: string, requestId: string) =>
    request<GameResponse>('play', { game, choice, requestId }),
  start: (requestId: string) =>
    request<GameResponse>('mult_start', { requestId }),
  check: (roundId: number) => request<GameResponse>('mult_check', { roundId }),
  stop: (roundId: number) => request<GameResponse>('mult_stop', { roundId }),
  spin: (requestId: string) =>
    request<SpinResponse>('wheel_spin', { requestId }),
  blackjack: () => request<BlackjackResponse>('blackjack'),
  blackjackStart: (requestId: string) =>
    request<BlackjackResponse>('blackjack_start', { requestId }),
  blackjackHit: (roundId: number, requestId: string) =>
    request<BlackjackResponse>('blackjack_hit', { roundId, requestId }),
  blackjackStand: (roundId: number, requestId: string) =>
    request<BlackjackResponse>('blackjack_stand', { roundId, requestId }),
}
export const errors: Record<string, string> = {
  network: 'Нет связи с сервером. Проверьте интернет.',
  server_error: 'Сервер временно недоступен.',
  bot_token_missing: 'Игра ещё не подключена к боту.',
  unauthorized: 'Откройте игру заново из Telegram.',
  banned: 'Аккаунт заблокирован.',
  insufficient_lux: 'Недостаточно LUX.',
  daily_used: 'Daily-кейс уже получен сегодня.',
  wheel_used: 'Колесо уже запущено сегодня.',
  daily_required: 'Сначала получите ежедневную награду.',
  round_active: 'Раунд уже идёт.',
  round_not_found: 'Раунд не найден. Обновите экран.',
  bad_choice: 'Выберите доступный вариант.',
  telegram_required: 'Для этой операции откройте LUXURY в Telegram.',
  task_not_found: 'Задание больше недоступно.',
  task_not_complete: 'Сначала выполни условие задания.',
  lux_room_already_joined: 'Сначала выйди из своей комнаты.',
  lux_room_not_found: 'Комната не найдена. Проверь код.',
  lux_room_full: 'В комнате уже четыре игрока.',
  lux_room_bad_code: 'Введи код комнаты из 12 знаков.',
  lux_room_in_match:
    'Партия уже идёт. Войти или выйти можно после её окончания.',
  lux_card_illegal: 'Эту карту нельзя сыграть.',
  lux_card_host_only: 'Начать партию может только ведущий.',
  lux_card_need_players: 'Для партии нужны минимум два игрока.',
  lux_card_not_turn: 'Сейчас ход другого игрока.',
  durak_room_full: 'В комнате уже пять игроков.',
  durak_room_not_found: 'Комната не найдена.',
  durak_already_joined: 'Сначала выйди из своей комнаты.',
  durak_match_active: 'Партия уже началась.',
  durak_host_only: 'Начать партию может только ведущий.',
  durak_need_players: 'Для партии нужны минимум два игрока.',
  durak_wrong_turn: 'Сейчас не твой ход.',
  durak_need_defense: 'Сначала заверши защиту.',
  durak_table_full: 'На столе уже достаточно карт.',
  durak_bad_card: 'Эту карту нельзя сыграть.',
  durak_cannot_beat: 'Этой картой нельзя отбиться.',
  durak_cannot_transfer: 'Эту атаку нельзя перевести.',
  durak_bad_code: 'Проверь код комнаты.',
  social_self: 'Нельзя добавить себя в друзья.',
  social_player_not_found: 'Игрок не найден.',
  social_blocked: 'Сначала сними блокировку между игроками.',
  social_already_friends: 'Вы уже друзья.',
  social_incoming_exists: 'У тебя уже есть входящая заявка от этого игрока.',
  social_request_exists: 'Заявка уже отправлена.',
  social_request_missing: 'Эта заявка уже недоступна.',
  social_not_friends: 'Этого игрока нет в списке друзей.',
  social_not_blocked: 'Этот игрок не заблокирован.',
  social_bad_action: 'Действие недоступно.',
}
export const errorText = (e: unknown) =>
  errors[e instanceof ApiError ? e.code : ''] ??
  'Не удалось выполнить действие. Попробуйте ещё раз.'
export const isUnavailable = (e: unknown) =>
  e instanceof ApiError && ['network', 'server_error'].includes(e.code)
// Сохраняем ID незавершённого запроса до получения ответа, в том числе при смене экрана.
const pending = new Map<string, string>()
export function requestId(key: string) {
  let value = pending.get(key)
  try {
    value = localStorage.getItem('luxury.pending.' + key) ?? value
  } catch {}
  if (!value) {
    value = crypto.randomUUID()
    pending.set(key, value)
    try {
      localStorage.setItem('luxury.pending.' + key, value)
    } catch {}
  }
  return value
}
export function clearRequest(key: string) {
  pending.delete(key)
  try {
    localStorage.removeItem('luxury.pending.' + key)
  } catch {}
}
export { isDemo }
