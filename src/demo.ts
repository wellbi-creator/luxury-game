// Демо-режим (обычный браузер): всё в памяти страницы. Каталог повторяет миграцию.
import type { Action, Case, Cases, Item, Requests, State } from './api'
import { computeOpening, sha256Hex, type Rarity } from './fair'

const items: Item[] = [
  { id: 'c01', name: 'Бронзовый жетон', kind: 'Жетон', shape: 'coin', rarity: 'common', set: 'core' },
  { id: 'c02', name: 'Графитовая рамка', kind: 'Рамка', shape: 'frame', rarity: 'common', set: 'core' },
  { id: 'c03', name: 'Матовая рубашка', kind: 'Рубашка карт', shape: 'card', rarity: 'common', set: 'core' },
  { id: 'c04', name: 'Медный герб', kind: 'Эмблема', shape: 'shield', rarity: 'common', set: 'core' },
  { id: 'c05', name: 'Дымчатый кварц', kind: 'Самоцвет', shape: 'gem', rarity: 'common', set: 'core' },
  { id: 'c06', name: 'Тихая звезда', kind: 'Значок', shape: 'star', rarity: 'common', set: 'core' },
  { id: 'c07', name: 'Уголь и латунь', kind: 'Баннер', shape: 'banner', rarity: 'common', set: 'core' },
  { id: 'u01', name: 'Серебряный жетон', kind: 'Жетон', shape: 'coin', rarity: 'uncommon', set: 'core' },
  { id: 'u02', name: 'Нефритовый герб', kind: 'Эмблема', shape: 'shield', rarity: 'uncommon', set: 'core' },
  { id: 'u03', name: 'Изумрудная грань', kind: 'Самоцвет', shape: 'gem', rarity: 'uncommon', set: 'core' },
  { id: 'u04', name: 'Мятная рубашка', kind: 'Рубашка карт', shape: 'card', rarity: 'uncommon', set: 'core' },
  { id: 'u05', name: 'Лесной баннер', kind: 'Баннер', shape: 'banner', rarity: 'uncommon', set: 'core' },
  { id: 'r01', name: 'Сапфировая грань', kind: 'Самоцвет', shape: 'gem', rarity: 'rare', set: 'core' },
  { id: 'r02', name: 'Лазурная рамка', kind: 'Рамка', shape: 'frame', rarity: 'rare', set: 'core' },
  { id: 'r03', name: 'Ночной герб', kind: 'Эмблема', shape: 'shield', rarity: 'rare', set: 'core' },
  { id: 'r04', name: 'Полярная звезда', kind: 'Значок', shape: 'star', rarity: 'rare', set: 'core' },
  { id: 'e01', name: 'Аметистовая корона', kind: 'Корона', shape: 'crown', rarity: 'epic', set: 'core' },
  { id: 'e02', name: 'Бархатная рубашка', kind: 'Рубашка карт', shape: 'card', rarity: 'epic', set: 'core' },
  { id: 'e03', name: 'Сумеречная рамка', kind: 'Рамка', shape: 'frame', rarity: 'epic', set: 'core' },
  { id: 'l01', name: 'Золотая корона LUXURY', kind: 'Корона', shape: 'crown', rarity: 'legendary', set: 'core' },
  { id: 'l02', name: 'Солнечный бриллиант', kind: 'Самоцвет', shape: 'gem', rarity: 'legendary', set: 'core' },
  { id: 'w01', name: 'Снежный жетон', kind: 'Жетон', shape: 'coin', rarity: 'common', set: 'winter' },
  { id: 'w02', name: 'Иней на стекле', kind: 'Рамка', shape: 'frame', rarity: 'common', set: 'winter' },
  { id: 'w03', name: 'Зимняя рубашка', kind: 'Рубашка карт', shape: 'card', rarity: 'common', set: 'winter' },
  { id: 'w04', name: 'Еловый знак', kind: 'Значок', shape: 'star', rarity: 'uncommon', set: 'winter' },
  { id: 'w05', name: 'Ледяной герб', kind: 'Эмблема', shape: 'shield', rarity: 'uncommon', set: 'winter' },
  { id: 'w06', name: 'Вьюга', kind: 'Баннер', shape: 'banner', rarity: 'uncommon', set: 'winter' },
  { id: 'w07', name: 'Ледяной кристалл', kind: 'Самоцвет', shape: 'gem', rarity: 'rare', set: 'winter' },
  { id: 'w08', name: 'Северное сияние', kind: 'Баннер', shape: 'banner', rarity: 'rare', set: 'winter' },
  { id: 'w09', name: 'Морозная корона', kind: 'Корона', shape: 'crown', rarity: 'epic', set: 'winter' },
  { id: 'w10', name: 'Звезда декабря', kind: 'Значок', shape: 'star', rarity: 'legendary', set: 'winter' },
]

const cases: Case[] = [
  { id: 'daily', name: 'Daily', description: 'Бесплатно раз в день', price: 0, set: 'core', usedToday: false, odds: { common: 7500, uncommon: 2000, rare: 450, epic: 45, legendary: 5 } },
  { id: 'standard', name: 'Standard', description: 'Базовая коллекция', price: 100, set: 'core', usedToday: false, odds: { common: 6500, uncommon: 2500, rare: 800, epic: 180, legendary: 20 } },
  { id: 'premium', name: 'Premium', description: 'Шанс редких предметов выше', price: 300, set: 'core', usedToday: false, odds: { common: 3500, uncommon: 3500, rare: 2000, epic: 800, legendary: 200 } },
  { id: 'rare', name: 'Rare', description: 'Упор на Rare и выше', price: 600, set: 'core', usedToday: false, odds: { common: 1500, uncommon: 3000, rare: 3700, epic: 1400, legendary: 400 } },
  { id: 'seasonal', name: 'Seasonal', description: 'Зимняя коллекция', price: 800, set: 'winter', usedToday: false, odds: { common: 1000, uncommon: 3000, rare: 4000, epic: 1600, legendary: 400 } },
  { id: 'epic', name: 'Epic', description: 'Без Common', price: 1000, set: 'core', usedToday: false, odds: { common: 0, uncommon: 2000, rare: 4500, epic: 2800, legendary: 700 } },
  { id: 'legendary', name: 'Legendary', description: 'Только Rare, Epic и Legendary', price: 1800, set: 'core', usedToday: false, odds: { common: 0, uncommon: 0, rare: 4500, epic: 4200, legendary: 1300 } },
]

const state: State = {
  player: {
    publicId: 'LX-DEMO0000', firstName: 'Гость', username: null, photoUrl: null,
    lux: 2000, level: 1, xp: 0, xpNext: 100, rating: 1000, createdAt: new Date().toISOString(),
  },
  daily: {
    claimedToday: false, day: 1, streak: 0, rewards: [50, 50, 60, 60, 75, 75, 150], xp: 10,
    resetsAt: new Date(Date.now() + 8 * 3600_000).toISOString(),
  },
  history: [],
}

const randomSeed = () => [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, '0')).join('')
let serverSeed = randomSeed()
const data: Cases = {
  cases, items, owned: {}, opened: 0, recent: [],
  fair: { serverSeedHash: '', clientSeed: 'demo', nonce: 0, revealed: null },
}
let openings: NonNullable<Cases['fair']['revealed']>['openings'] = []

const log = (amount: number, reason: string) => state.history.unshift({ amount, reason, at: new Date().toISOString() })
const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v))

export async function demo(action: Action, params?: unknown): Promise<unknown> {
  data.fair.serverSeedHash = await sha256Hex(serverSeed)
  const { player, daily } = state
  switch (action) {
    case 'state':
      return copy(state)
    case 'claim_daily': {
      if (daily.claimedToday) return copy(state)
      const lux = daily.rewards[daily.day - 1]
      Object.assign(daily, { claimedToday: true, streak: 1 })
      player.lux += lux
      player.xp += daily.xp
      log(lux, 'daily_login')
      return { ...copy(state), claimed: { lux, xp: daily.xp, day: daily.day } }
    }
    case 'cases':
      return copy(data)
    case 'open_case': {
      const { caseId } = params as Requests['open_case'][0]
      const box = data.cases.find((c) => c.id === caseId)!
      const pools = (r: Rarity) => items.filter((i) => i.set === box.set && i.rarity === r).map((i) => i.id)
      const nonce = data.fair.nonce++
      const probe = await computeOpening(serverSeed, data.fair.clientSeed, nonce, box.odds, ['x'])
      const pool = pools(probe.rarity!)
      const { roll, itemId } = await computeOpening(serverSeed, data.fair.clientSeed, nonce, box.odds, pool)
      player.lux -= box.price
      if (box.price) log(-box.price, 'case_open')
      else box.usedToday = true
      data.owned[itemId] = (data.owned[itemId] ?? 0) + 1
      data.opened++
      data.recent.unshift({ caseId, itemId, at: new Date().toISOString() })
      openings.unshift({ nonce, caseId, itemId, roll, pool, odds: box.odds })
      return copy({ opening: { caseId, itemId }, cases: data, state })
    }
    case 'rotate_seed': {
      data.fair.revealed = {
        serverSeed, serverSeedHash: data.fair.serverSeedHash, clientSeed: data.fair.clientSeed, openings: openings.slice(0, 20),
      }
      serverSeed = randomSeed()
      openings = []
      data.fair = { ...data.fair, clientSeed: (params as Requests['rotate_seed'][0]).clientSeed, nonce: 0, serverSeedHash: await sha256Hex(serverSeed) }
      return copy(data)
    }
  }
}
