// Временная векторная графика предметов и кейсов.
import { useId } from 'react'
import type { Rarity } from './fair'

export const RARITY: Record<Rarity, { label: string; color: string; light: string }> = {
  common: { label: 'Common', color: '#8e8c97', light: '#e3e2e8' },
  uncommon: { label: 'Uncommon', color: '#2fae78', light: '#b4f5d6' },
  rare: { label: 'Rare', color: '#2f7fe0', light: '#bfe0ff' },
  epic: { label: 'Epic', color: '#8f4be0', light: '#e6cdff' },
  legendary: { label: 'Legendary', color: '#d49a1f', light: '#ffeeb8' },
}

const SHAPES: Record<string, [outer: string, detail: string]> = {
  gem: ['M20 9h24l12 15-24 32L8 24z', 'M8 24h48M20 9l-4 15 16 32 16-32-4-15M16 24l16-15 16 15'],
  coin: ['M32 6a26 26 0 1 1 0 52 26 26 0 0 1 0-52z', 'M32 13a19 19 0 1 1 0 38 19 19 0 0 1 0-38zM32 21l11 11-11 11-11-11z'],
  frame: ['M14 7h36a7 7 0 0 1 7 7v36a7 7 0 0 1-7 7H14a7 7 0 0 1-7-7V14a7 7 0 0 1 7-7zM19 17a2 2 0 0 0-2 2v26a2 2 0 0 0 2 2h26a2 2 0 0 0 2-2V19a2 2 0 0 0-2-2z', 'M12 12h1M51 12h1M12 52h1M51 52h1'],
  card: ['M19 6h26a6 6 0 0 1 6 6v40a6 6 0 0 1-6 6H19a6 6 0 0 1-6-6V12a6 6 0 0 1 6-6z', 'M19 12h26v40H19zM32 22l8 10-8 10-8-10z'],
  shield: ['M32 6l23 8v17c0 14-9 22-23 28C18 53 9 45 9 31V14z', 'M32 14l15 5v12c0 9-5 15-15 20-10-5-15-11-15-20V19zM32 23v19M24 31h16'],
  star: ['M32 4l7 18 19-4-13 14 13 14-19-4-7 18-7-18-19 4 13-14L6 18l19 4z', 'M32 23l8 9-8 9-8-9z'],
  crown: ['M9 47L6 17l15 13L32 9l11 21 15-13-3 30zM9 51h46v7H9z', 'M32 30l6 7-6 7-6-7zM16 41h2M46 41h2'],
  banner: ['M13 7h38v51L32 46 13 58z', 'M20 15h24M32 21l8 9-8 9-8-9z'],
}

export function ItemArt({ shape, rarity, size = 56 }: { shape: string; rarity: Rarity; size?: number }) {
  const id = useId()
  const [outer, detail] = SHAPES[shape] ?? SHAPES.gem
  const { color, light } = RARITY[rarity]
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={light} />
          <stop offset=".55" stopColor={color} />
          <stop offset="1" stopColor={light} />
        </linearGradient>
      </defs>
      <path d={outer} fill={`url(#${id})`} fillRule="evenodd" stroke="#ffffffaa" strokeWidth="1" strokeLinejoin="round" />
      <path d={detail} fill="none" stroke="#ffffffcc" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

const CASE_COLORS: Record<string, [string, string]> = {
  daily: ['#d8fff0', '#3f9c86'], standard: ['#f6e3ad', '#9a7a34'], premium: ['#ffd9a0', '#b4621c'],
  rare: ['#c4e1ff', '#255fb0'], seasonal: ['#eafaff', '#4f9fc4'], epic: ['#e8d0ff', '#6a2fb0'], legendary: ['#fff3c4', '#c58a0c'],
}

export function CaseArt({ id: caseId, size = 92 }: { id: string; size?: number }) {
  const id = useId()
  const [light, deep] = CASE_COLORS[caseId] ?? CASE_COLORS.standard
  return (
    <svg viewBox="0 0 100 90" width={size} height={size * 0.9} aria-hidden="true" className="case-art">
      <defs>
        <linearGradient id={`${id}a`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={light} /><stop offset="1" stopColor={deep} /></linearGradient>
        <linearGradient id={`${id}b`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={deep} /><stop offset="1" stopColor="#141216" /></linearGradient>
      </defs>
      <ellipse cx="50" cy="83" rx="36" ry="5" fill={deep} opacity=".35" />
      <path d="M12 38h76v36a8 8 0 0 1-8 8H20a8 8 0 0 1-8-8z" fill={`url(#${id}b)`} stroke={light} strokeOpacity=".7" />
      <path d="M12 38V28C12 17 22 10 34 10h32c12 0 22 7 22 18v10z" fill={`url(#${id}a)`} stroke="#fff" strokeOpacity=".6" />
      <path d="M20 24c3-6 9-8 17-8h16" fill="none" stroke="#fff" strokeOpacity=".8" strokeWidth="3" strokeLinecap="round" />
      <path d="M26 11v71M74 11v71" stroke={light} strokeOpacity=".55" strokeWidth="3" />
      <path d="M50 28l12 12-12 14-12-14z" fill={light} stroke="#fff" />
      <path d="M50 34l6 6-6 7-6-7z" fill={deep} />
    </svg>
  )
}
