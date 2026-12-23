import { useId } from 'react'
import type { Rarity } from './game-api'
export const rarityColors: Record<Rarity, string> = {
  common: '#a9a9ae',
  uncommon: '#77c2a0',
  rare: '#80bafb',
  epic: '#bd91f2',
  legendary: '#efc56f',
  mythic: '#f18baa',
}
export type ArtKind =
  | 'case'
  | 'coin'
  | 'card'
  | 'crown'
  | 'gem'
  | 'frame'
  | 'shield'
  | 'star'
  | 'banner'
  | 'wheel'
  | 'multiplier'
  | 'rooms'
  | 'gift'
  | 'upgrade'
export function Art({
  kind = 'gem',
  color = '#d6b56d',
  className = '',
}: {
  kind?: string
  color?: string
  className?: string
}) {
  const id = useId().replace(/:/g, '')
  const g = `url(#${id}g)`,
    d = `url(#${id}d)`,
    l = `url(#${id}l)`
  const fill = {
    fill: g,
    stroke: '#fff4cf',
    strokeOpacity: 0.5,
    strokeWidth: 1.2,
    strokeLinejoin: 'round' as const,
  }
  return (
    <svg
      className={'art ' + className}
      viewBox="0 0 180 150"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={id + 'g'} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#fff9e6" />
          <stop offset=".25" stopColor={color} />
          <stop offset=".65" stopColor="#3c3028" />
          <stop offset="1" stopColor={color} />
        </linearGradient>
        <linearGradient id={id + 'd'} x2=".8" y2="1">
          <stop stopColor="#35343d" />
          <stop offset="1" stopColor="#0b0b0d" />
        </linearGradient>
        <linearGradient id={id + 'l'} x2="0" y2="1">
          <stop stopColor={color} stopOpacity=".9" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
        <radialGradient id={id + 'h'}>
          <stop stopColor={color} stopOpacity=".25" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="90" cy="112" rx="80" ry="34" fill={`url(#${id}h)`} />
      <g stroke={color} opacity=".23" fill="none">
        <ellipse cx="90" cy="117" rx="65" ry="17" />
        <ellipse cx="90" cy="117" rx="76" ry="23" strokeDasharray="3 7" />
      </g>
      <g strokeLinecap="round" strokeLinejoin="round">
        {kind === 'case' || kind === 'gift' ? (
          <>
            <path d="M26 61 85 34 153 53 94 82Z" {...fill} />
            <path d="M26 61 94 82 94 123 26 100Z" fill={d} stroke={color} />
            <path d="M94 82 153 53 153 95 94 123Z" fill={g} stroke={color} />
            <path
              d="M31 70 88 88 88 114 31 96Z"
              fill="#16171a"
              stroke={color}
              strokeOpacity=".7"
            />
            <path
              d="M101 86 147 64 147 91 101 114Z"
              fill="#1f1b1a"
              stroke={color}
            />
            <path
              d="M41 54 100 72 109 68 50 50M72 40 132 59"
              stroke="#fff4d5"
              strokeWidth="2"
              opacity=".75"
            />
            <path d="M64 74 77 78 77 91 64 87Z" {...fill} />
            <path d="m63 42 21 -10 18 5 -19 10z" fill={d} stroke={color} />
            <path
              d="M36 58 26 61V100L34 103M144 50 153 53V95L144 99"
              stroke={color}
              strokeWidth="4"
            />
            <path d="M94 83v39" stroke="#fff1c8" strokeWidth="2" />
            {kind === 'gift' && (
              <path
                d="M88 64c-45-24-11-34 2-3 15-35 45-17 1 4M90 64v54"
                fill="none"
                stroke={color}
                strokeWidth="5"
              />
            )}
          </>
        ) : null}
        {kind === 'coin' || kind === 'wheel' ? (
          <g transform="rotate(-13 90 75)">
            <circle
              cx="94"
              cy="80"
              r="53"
              fill="#574322"
              stroke={color}
              strokeWidth="2"
            />
            <circle cx="90" cy="75" r="53" {...fill} />
            <circle
              cx="90"
              cy="75"
              r="45"
              fill={d}
              stroke={color}
              strokeWidth="2"
            />
            <circle
              cx="90"
              cy="75"
              r="38"
              fill="none"
              stroke={color}
              strokeDasharray="2 5"
            />
            {kind === 'wheel' ? (
              Array.from({ length: 8 }, (_, i) => (
                <path
                  key={i}
                  d="M90 75 90 37A38 38 0 0 1 117 48Z"
                  transform={`rotate(${i * 45} 90 75)`}
                  fill={i % 2 ? d : g}
                  stroke={color}
                />
              ))
            ) : (
              <>
                <path d="m90 43 31 32-31 32-31-32z" {...fill} />
                <path d="m90 57 17 18-17 18-17-18z" fill={d} />
                <path d="m90 65 10 10-10 10-10-10z" fill={g} />
              </>
            )}
          </g>
        ) : null}
        {kind === 'card' || kind === 'rooms' ? (
          <>
            <g transform="rotate(-20 70 75)">
              <rect
                x="39"
                y="23"
                width="65"
                height="104"
                rx="9"
                fill={d}
                stroke={color}
                strokeWidth="2"
              />
              <rect
                x="45"
                y="29"
                width="53"
                height="92"
                rx="6"
                fill="none"
                stroke={color}
              />
              <path d="m72 44 20 31-20 31-20-31z" fill={g} />
            </g>
            <g transform="rotate(16 111 75)">
              <rect x="79" y="21" width="65" height="104" rx="9" {...fill} />
              <rect
                x="84"
                y="26"
                width="55"
                height="94"
                rx="5"
                fill="#151518"
                stroke={color}
              />
              <path
                d="M111 48c-10 15-26 24-19 35 6 9 16 4 19-1-1 8-3 10-7 12h14c-4-3-6-6-7-12 5 6 15 9 20 0 6-13-8-20-20-34"
                fill={g}
              />
              <text x="92" y="44" fill={color} fontSize="12">
                L
              </text>
            </g>
          </>
        ) : null}
        {kind === 'crown' ? (
          <>
            <path
              d="M35 48 61 69 89 29 119 69 145 48 132 109 48 109Z"
              {...fill}
            />
            <path
              d="M44 97h91l-4 17H48Z"
              fill={d}
              stroke={color}
              strokeWidth="3"
            />
            <path d="m90 49 17 28-17 14-17-14z" fill={d} stroke={color} />
            {[35, 89, 145].map((x, i) => (
              <circle
                key={x}
                cx={x}
                cy={i === 1 ? 29 : 48}
                r="6"
                fill={g}
                stroke="#fff4cf"
              />
            ))}
          </>
        ) : null}
        {kind === 'gem' || kind === 'upgrade' ? (
          <>
            <path d="m49 35 82 0 23 34-64 61-64-61z" {...fill} />
            <path
              d="m49 35 16 34 25-34 25 34 16-34M26 69h128M65 69l25 61 25-61M90 35v95"
              fill="none"
              stroke="#fff5db"
              strokeOpacity=".7"
            />
            <path d="m65 69 25-34 25 34-25 61z" fill={color} opacity=".24" />
            {kind === 'upgrade' && (
              <path
                d="M37 44V21h22M37 21l17 17M143 101v20h-21"
                stroke={color}
                fill="none"
                strokeWidth="3"
              />
            )}
          </>
        ) : null}
        {kind === 'frame' || kind === 'banner' ? (
          <>
            <rect
              x="30"
              y="32"
              width="120"
              height="90"
              rx="16"
              fill={g}
              stroke={color}
            />
            <rect
              x="38"
              y="40"
              width="104"
              height="74"
              rx="11"
              fill={d}
              stroke="#e8d8ae"
            />
            <path d="m43 101 40-43 25 26 14-13 15 32z" fill={l} />
            <circle cx="117" cy="59" r="9" fill={g} />
            <path
              d="M30 50V32h21M129 122h21v-21"
              stroke={color}
              strokeWidth="4"
              fill="none"
            />
          </>
        ) : null}
        {kind === 'shield' || kind === 'star' ? (
          <>
            <path
              d={
                kind === 'shield'
                  ? 'M90 25 139 43v40c-8 22-25 35-49 47-24-12-41-25-49-47V43Z'
                  : 'M90 20 107 56 148 61 118 90 125 130 90 111 55 130 62 90 32 61 73 56Z'
              }
              {...fill}
            />
            <path d="m90 49 27 27-27 31-27-31z" fill={d} stroke={color} />
            <path d="m90 61 15 15-15 17-15-17z" fill={g} />
          </>
        ) : null}
        {kind === 'multiplier' ? (
          <>
            <path
              d="M33 115V35M33 115h118M45 99l29-21 22 4 43-45v23m0-23h-24"
              stroke={color}
              strokeWidth="5"
              fill="none"
            />
            <path d="M45 99l29-21 22 4 43-45v78H45Z" fill={l} />
            <circle cx="139" cy="37" r="5" fill="#fff4d5" />
          </>
        ) : null}
      </g>
      <g fill="#f7edcf">
        <path d="m145 22 2 7 7 2-7 2-2 7-2-7-7-2 7-2z" opacity=".8" />
        <circle cx="25" cy="38" r="1.7" opacity=".7" />
        <circle cx="158" cy="112" r="1.4" opacity=".7" />
      </g>
    </svg>
  )
}
