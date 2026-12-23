// Связь с сервером. Вне Telegram (обычный браузер) включается демо-режим:
// данные живут только в памяти страницы и никуда не отправляются.
export type State = {
  player: {
    publicId: string
    firstName: string
    username: string | null
    photoUrl: string | null
    lux: number
    level: number
    xp: number
    xpNext: number
    rating: number
    createdAt: string
  }
  daily: {
    claimedToday: boolean
    day: number
    streak: number
    rewards: number[]
    xp: number
    resetsAt: string
  }
  history: { amount: number; reason: string; at: string }[]
  claimed?: { lux: number; xp: number; day: number } | null
}

type Action = 'state' | 'claim_daily'

type TelegramWebApp = {
  initData: string
  ready(): void
  expand(): void
  BackButton?: {
    show(): void
    hide(): void
    onClick(fn: () => void): void
    offClick(fn: () => void): void
  }
  setHeaderColor?(color: string): void
  setBackgroundColor?(color: string): void
  HapticFeedback?: {
    notificationOccurred(type: 'success' | 'error'): void
    selectionChanged(): void
  }
}

export const tg = (
  window as unknown as { Telegram?: { WebApp?: TelegramWebApp } }
).Telegram?.WebApp
export const isDemo = !tg?.initData

const API_URL = 'https://xifwobtogzadyxlcbeao.supabase.co/functions/v1/api'

export class ApiError extends Error {
  constructor(public code: string) {
    super(code)
  }
}

export async function call(action: Action): Promise<State> {
  if (isDemo) return demo(action)
  return request<State>(action)
}

export async function request<T>(
  action: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  if (isDemo) throw new ApiError('telegram_required')
  let res: Response
  try {
    res = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `tma ${tg!.initData}`,
      },
      body: JSON.stringify({ action, ...args }),
    })
  } catch {
    throw new ApiError('network')
  }
  const body = await res.json().catch(() => null)
  if (!res.ok || !body) throw new ApiError(body?.error ?? 'server_error')
  return body as T
}

const demoState: State = {
  player: {
    publicId: 'LX-DEMO0000',
    firstName: 'Гость',
    username: null,
    photoUrl: null,
    lux: 0,
    level: 1,
    xp: 0,
    xpNext: 100,
    rating: 1000,
    createdAt: new Date().toISOString(),
  },
  daily: {
    claimedToday: false,
    day: 1,
    streak: 0,
    rewards: [50, 50, 60, 60, 75, 75, 150],
    xp: 10,
    resetsAt: new Date(Date.now() + 8 * 3600_000).toISOString(),
  },
  history: [],
}

function demo(action: Action): State {
  if (action === 'claim_daily' && !demoState.daily.claimedToday) {
    const { player, daily } = demoState
    const lux = daily.rewards[daily.day - 1]
    daily.claimedToday = true
    daily.streak = 1
    player.lux += lux
    player.xp += daily.xp
    demoState.history.unshift({
      amount: lux,
      reason: 'daily_login',
      at: new Date().toISOString(),
    })
    return {
      ...structuredClone(demoState),
      claimed: { lux, xp: daily.xp, day: daily.day },
    }
  }
  return structuredClone(demoState)
}
