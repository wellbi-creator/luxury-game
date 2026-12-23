import { useEffect, useState } from 'react'
import type { State } from './api'
import { Icon, Lux } from './icons'

function useCountdown(until: string) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(t)
  }, [])
  const min = Math.max(0, Math.ceil((Date.parse(until) - now) / 60_000))
  return `${Math.floor(min / 60)} ч ${min % 60} мин`
}

export function Daily({ daily, busy, onClaim }: { daily: State['daily']; busy: boolean; onClaim: () => void }) {
  const left = useCountdown(daily.resetsAt)
  return (
    <>
      <p className="muted">Дней подряд: {daily.streak}</p>
      <ol className="days">
        {daily.rewards.map((reward, i) => {
          const n = i + 1
          const done = n < daily.day || (n === daily.day && daily.claimedToday)
          const current = n === daily.day && !daily.claimedToday
          return (
            <li key={n} className={done ? 'day done' : current ? 'day current' : 'day'}>
              <span>День {n}</span>
              {done ? <Icon name="check" /> : <Lux size={22} />}
              <b>{reward}</b>
            </li>
          )
        })}
      </ol>
      {daily.claimedToday ? (
        <p className="muted center">Получено. Следующая награда через {left}</p>
      ) : (
        <button className="gold" disabled={busy} onClick={onClaim}>
          {busy ? 'Получаем…' : `Забрать ${daily.rewards[daily.day - 1]} LUX и ${daily.xp} XP`}
        </button>
      )}
    </>
  )
}
