// Связь с сервером. Вне Telegram (обычный браузер) включается демо-режим:
// данные живут только в памяти страницы и никуда не отправляются.
import { demo } from './demo'
import type { Rarity } from './fair'

export type State = {
  player: {
    publicId: string; firstName: string; username: string | null; photoUrl: string | null
    lux: number; level: number; xp: number; xpNext: number; rating: number; createdAt: string
  }
  daily: {
    claimedToday: boolean; day: number; streak: number
    rewards: number[]; xp: number; resetsAt: string
  }
  history: { amount: number; reason: string; at: string }[]
  claimed?: { lux: number; xp: number; day: number } | null
}

export type Item = { id: string; name: string; kind: string; shape: string; rarity: Rarity; set: string }
export type Case = {
  id: string; name: string; description: string; price: number; set: string
  odds: Partial<Record<Rarity, number>>; usedToday: boolean
}
export type Cases = {
  cases: Case[]
  items: Item[]
  owned: Record<string, number>
  opened: number
  recent: { caseId: string; itemId: string; at: string }[]
  fair: {
    serverSeedHash: string; clientSeed: string; nonce: number
    revealed: null | {
      serverSeed: string; serverSeedHash: string; clientSeed: string
      openings: {
        nonce: number; caseId: string; itemId: string; roll: number
        pool: string[]; odds: Partial<Record<Rarity, number>>
      }[]
    }
  }
}
export type Opened = { opening: { caseId: string; itemId: string }; cases: Cases; state: State }

export type Requests = {
  state: [Record<string, never>, State]
  claim_daily: [Record<string, never>, State]
  cases: [Record<string, never>, Cases]
  open_case: [{ caseId: string; requestId: string }, Opened]
  rotate_seed: [{ clientSeed: string }, Cases]
}
export type Action = keyof Requests

type TelegramWebApp = {
  initData: string
  ready(): void
  expand(): void
  setHeaderColor?(color: string): void
  setBackgroundColor?(color: string): void
  HapticFeedback?: {
    notificationOccurred(type: 'success' | 'error'): void
    selectionChanged(): void
    impactOccurred?(style: 'light' | 'medium' | 'heavy'): void
  }
}

export const tg = (window as unknown as { Telegram?: { WebApp?: TelegramWebApp } }).Telegram?.WebApp
export const isDemo = !tg?.initData

const API_URL = 'https://xifwobtogzadyxlcbeao.supabase.co/functions/v1/api'

export class ApiError extends Error {
  constructor(public code: string) { super(code) }
}

export async function call<A extends Action>(action: A, params?: Requests[A][0]): Promise<Requests[A][1]> {
  if (isDemo) return demo(action, params) as Promise<Requests[A][1]>
  let res: Response
  try {
    res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `tma ${tg!.initData}` },
      body: JSON.stringify({ action, ...params }),
    })
  } catch {
    throw new ApiError('network')
  }
  const body = await res.json().catch(() => null)
  if (!res.ok || !body) throw new ApiError(body?.error ?? 'server_error')
  return body as Requests[A][1]
}

/** UUID для защиты от повторного списания (randomUUID есть не во всех WebView) */
export function newRequestId() {
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

export const errorText = (e: unknown) =>
  ({
    bot_token_missing: 'Игра ещё не подключена к боту.',
    unauthorized: 'Не удалось подтвердить вход. Закройте игру и откройте снова из Telegram.',
    banned: 'Аккаунт заблокирован.',
    network: 'Нет связи с сервером.',
    insufficient_lux: 'Не хватает LUX.',
    daily_used: 'Daily-кейс сегодня уже открыт.',
  })[e instanceof ApiError ? e.code : ''] ?? 'Ошибка сервера. Попробуйте ещё раз.'
