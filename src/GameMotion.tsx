import { useId, useLayoutEffect, useRef } from 'react'
import { Art, rarityColors } from './Art'
import type { Item, Sector } from './game-api'

export function MultiplierChart({
  elapsed,
  growth,
  value,
  phase,
}: {
  elapsed: number
  growth: number
  value: number
  phase: 'ready' | 'live' | 'won' | 'lost'
}) {
  const id = useId()
  const seconds = elapsed / 1000
  const span = Math.max(8, seconds * 1.15)
  const top = Math.max(2, 1 + (value - 1) * 1.18)
  const x = (t: number) => 38 + (t / span) * 264
  const y = (v: number) => 166 - ((v - 1) / (top - 1)) * 112
  const tipX = x(seconds),
    tipY = y(value)
  const points = Array.from({ length: 33 }, (_, i) => {
    const t = (seconds * i) / 32
    return `${x(t).toFixed(2)},${y(i === 32 ? value : Math.min(value, Math.exp(t * growth))).toFixed(2)}`
  })
  const fmt = (n: number) =>
    n.toLocaleString('ru-RU', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  const caption = {
    ready: 'ГОТОВ К СТАРТУ',
    live: 'РАУНД ИДЁТ',
    won: 'ЗАФИКСИРОВАНО',
    lost: 'СРАБОТАЛ ПРЕДЕЛ',
  }[phase]
  return (
    <div className={`mult-stage ${phase}`} data-phase={phase}>
      <div className="mult-readout">
        <span>
          <i />
          {caption}
        </span>
        <b>{fmt(value)}×</b>
      </div>
      <svg className="mult-chart" viewBox="0 0 320 195" aria-hidden="true">
        <defs>
          <linearGradient
            id={id}
            x1="0"
            y1="0"
            x2="0"
            y2="1"
            gradientUnits="objectBoundingBox"
          >
            <stop stopColor="currentColor" stopOpacity=".32" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 1, 2, 3].map((i) => {
          const ly = 166 - i * (112 / 3)
          return (
            <g key={i}>
              <line className="mult-grid" x1="38" x2="302" y1={ly} y2={ly} />
              <text x="33" y={ly + 3} textAnchor="end">
                {(1 + (i * (top - 1)) / 3).toLocaleString('ru-RU', {
                  maximumFractionDigits: 1,
                })}
                ×
              </text>
            </g>
          )
        })}
        {[0, 1, 2, 3, 4].map((i) => {
          const lx = 38 + i * 66
          return (
            <g key={i}>
              <line className="mult-grid" x1={lx} x2={lx} y1="54" y2="166" />
              <text x={lx} y="184" textAnchor="middle">
                {Math.round((span * i) / 4)}с
              </text>
            </g>
          )
        })}
        {phase !== 'ready' && (
          <>
            <polygon
              points={`${points.join(' ')} ${tipX},166 38,166`}
              fill={`url(#${id})`}
            />
            <polyline className="mult-curve" points={points.join(' ')} />
            <line
              className="mult-guide"
              x1={tipX}
              x2={tipX}
              y1={tipY}
              y2="166"
            />
          </>
        )}
        <g transform={`translate(${tipX} ${tipY})`}>
          <circle className="mult-tip" r="4" />
          {phase === 'lost' && (
            <g className="mult-break">
              <circle r="15" />
              <path d="M-20 1h7m26 0h7M1-20v6m0 28v6M-14-14l5 5m18 18 5 5m0-28-5 5m-18 18-5 5" />
            </g>
          )}
        </g>
      </svg>
    </div>
  )
}

// Move presentation only; the prize is supplied by the already completed server call.
export function makeReel(pool: Item[], prize: Item) {
  const other = pool.filter((i) => i.id !== prize.id)
  const sources = other.length ? other : [prize]
  const offset = Math.floor(Math.random() * sources.length)
  return Array.from({ length: 27 }, (_, i) =>
    i === 24 ? prize : sources[(offset + i) % sources.length],
  )
}

export function CaseReel({
  items,
  onFinish,
}: {
  items: Item[]
  onFinish: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const track = ref.current
    const target = track?.children[24] as HTMLElement | undefined
    const first = track?.firstElementChild as HTMLElement | null
    if (!track || !target || !first) return
    const center = (card: HTMLElement) =>
      `translateX(${-card.offsetLeft - card.offsetWidth / 2}px)`
    const end = center(target)
    track.style.transform = end
    if (
      matchMedia('(prefers-reduced-motion: reduce)').matches ||
      !track.animate
    ) {
      onFinish()
      return
    }
    const motion = track.animate(
      [
        {
          transform: center(first),
          offset: 0,
          easing: 'cubic-bezier(.11,.68,.12,1)',
        },
        {
          transform: `translateX(${-target.offsetLeft - target.offsetWidth / 2 + 7}px)`,
          offset: 0.9,
          easing: 'ease-out',
        },
        { transform: end, offset: 1 },
      ],
      3400,
    )
    motion.onfinish = onFinish
    return () => {
      motion.onfinish = null
      motion.cancel()
    }
  }, [items, onFinish])
  return (
    <div className="case-reel" aria-hidden="true">
      <div className="case-reel-pointer" />
      <div className="case-reel-window">
        <div className="case-reel-track" ref={ref}>
          {items.map((item, index) => (
            <div
              key={index}
              data-item={item.id}
              className="case-reel-item"
              style={
                {
                  '--reel-rarity': rarityColors[item.rarity],
                } as React.CSSProperties
              }
            >
              <Art kind={item.shape} color={rarityColors[item.rarity]} />
              <span>{item.name}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export function wheelLabel(s: Sector) {
  if (s.type !== 'item')
    return {
      main: String(s.amount),
      small: s.type.toUpperCase(),
      legend: `${s.amount} ${s.type.toUpperCase()}`,
    }
  return s.id === 'cosmetic'
    ? { main: '✦', small: 'ДЕКОР', legend: 'Косметический предмет' }
    : { main: '◆', small: 'ПРЕДМЕТ', legend: 'Коллекционный предмет' }
}

const palette = [
  ['#543e20', '#261c12', '#ffe4a0'],
  ['#264249', '#131e2a', '#b9ecf7'],
  ['#74512a', '#302016', '#ffe8ad'],
  ['#543852', '#261727', '#f4c7f5'],
  ['#60432a', '#261817', '#ffdda3'],
  ['#2c4259', '#161e30', '#d2e7ff'],
  ['#795526', '#372212', '#fff0bd'],
  ['#463b65', '#20182e', '#e3d3ff'],
]
export const wheelColor = (index: number) => palette[index % palette.length][2]
export function wheelTarget(sectors: Sector[], id: string | null) {
  const index = sectors.findIndex((s) => s.id === id)
  return index < 0 ? null : (-360 * index) / sectors.length
}
const radial = (angle: number, r: number) => {
  const n = (angle * Math.PI) / 180
  return [160 + r * Math.sin(n), 160 - r * Math.cos(n)]
}
export function PrizeWheel({
  sectors,
  angle,
  motion,
  winner,
  onFinish,
}: {
  sectors: Sector[]
  angle: number
  motion: { from: number; to: number } | null
  winner: string | null
  onFinish: () => void
}) {
  const id = useId(),
    ref = useRef<HTMLDivElement>(null)
  const step = 360 / Math.max(sectors.length, 1)
  useLayoutEffect(() => {
    const el = ref.current
    if (!motion || !el) return
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || !el.animate) {
      onFinish()
      return
    }
    const animation = el.animate(
      [
        { transform: `rotate(${motion.from}deg)` },
        { transform: `rotate(${motion.to}deg)` },
      ],
      { duration: 4400, easing: 'cubic-bezier(.13,.75,.11,1)' },
    )
    animation.onfinish = onFinish
    return () => {
      animation.onfinish = null
      animation.cancel()
    }
  }, [motion, onFinish])
  return (
    <div
      className="wheel-board prize-board"
      data-spinning={!!motion}
      aria-hidden="true"
    >
      <div
        className="prize-dial"
        ref={ref}
        style={{ transform: `rotate(${angle}deg)` }}
      >
        <svg viewBox="0 0 320 320" className="prize-disc">
          <defs>
            <linearGradient id={id + 'rim'} x2="1" y2="1">
              <stop stopColor="#f3d996" />
              <stop offset=".35" stopColor="#5a4123" />
              <stop offset=".65" stopColor="#bd9250" />
              <stop offset="1" stopColor="#312318" />
            </linearGradient>
            {sectors.map((s, i) => (
              <radialGradient id={id + i} key={s.id}>
                <stop stopColor={palette[i % palette.length][1]} />
                <stop offset="1" stopColor={palette[i % palette.length][0]} />
              </radialGradient>
            ))}
          </defs>
          <circle
            cx="160"
            cy="160"
            r="156"
            fill="#161416"
            stroke={`url(#${id}rim)`}
            strokeWidth="6"
          />
          {sectors.map((s, i) => {
            const a = i * step
            const from = radial(a - step / 2, 145),
              to = radial(a + step / 2, 145)
            const [tx, ty] = radial(a, 105)
            const label = wheelLabel(s)
            // A stopped dial keeps the reward text upright, even after several turns.
            const facing = (((a + (motion?.from ?? angle)) % 360) + 360) % 360
            const rotation = facing > 90 && facing < 270 ? a - 180 : a
            return (
              <g
                key={s.id}
                data-wheel-sector={s.id}
                data-winner={winner === s.id}
              >
                {sectors.length === 1 ? (
                  <circle
                    className="prize-wedge"
                    cx="160"
                    cy="160"
                    r="145"
                    fill={`url(#${id + i})`}
                  />
                ) : (
                  <path
                    className="prize-wedge"
                    d={`M160 160 L${from.join(' ')} A145 145 0 0 1 ${to.join(' ')} Z`}
                    fill={`url(#${id + i})`}
                  />
                )}
                <g
                  transform={`translate(${tx} ${ty}) rotate(${rotation})`}
                  fill={wheelColor(i)}
                  textAnchor="middle"
                >
                  <text className="prize-number" y="1">
                    {label.main}
                  </text>
                  <text className="prize-unit" y="16">
                    {label.small}
                  </text>
                </g>
              </g>
            )
          })}
          <circle
            cx="160"
            cy="160"
            r="146"
            fill="none"
            stroke="#ebd19d"
            strokeOpacity=".6"
          />
          {Array.from({ length: 32 }, (_, i) => {
            const [cx, cy] = radial((i * 360) / 32, 151)
            return (
              <circle
                key={i}
                cx={cx}
                cy={cy}
                r={i % 4 === 0 ? 1.65 : 0.9}
                fill="#f2d896"
                opacity={i % 4 === 0 ? 0.9 : 0.4}
              />
            )
          })}
        </svg>
      </div>
      <div className="prize-hub">
        <Art kind="coin" />
      </div>
      <div className="prize-pointer" />
    </div>
  )
}
