// Временные векторные иллюстрации режимов (свои, без чужих персонажей и знаков).
import type { ReactNode } from 'react'
import { CaseArt } from './art'

export type Art = 'roulette' | 'coin' | 'multiplier' | 'guess' | 'durak' | 'luxcards' | 'blackjack' | 'cases' | 'upgrade' | 'wheel' | 'gift'

const point = (r: number, deg: number) => `${60 + r * Math.cos((deg * Math.PI) / 180)} ${52 + r * Math.sin((deg * Math.PI) / 180)}`

const Wheel = ({ colors, hub }: { colors: string[]; hub: ReactNode }) => (
  <>
    <circle cx="60" cy="52" r="45" fill="url(#gold)" />
    <circle cx="60" cy="52" r="40" fill="#141216" />
    {Array.from({ length: 12 }, (_, i) => (
      <path key={i} d={`M60 52L${point(38, i * 30)}A38 38 0 0 1 ${point(38, i * 30 + 30)}Z`} fill={colors[i % colors.length]} stroke="#f0d99a" strokeWidth=".6" />
    ))}
    <circle cx="60" cy="52" r="14" fill="url(#gold)" stroke="#fff6d8" />
    {hub}
    <path d="M60 17l-7-13h14z" fill="#fff" stroke="#c9a455" strokeLinejoin="round" />
  </>
)

const PlayCard = ({ x, y, turn, fill = 'url(#paper)', children }: { x: number; y: number; turn: number; fill?: string; children?: ReactNode }) => (
  <g transform={`translate(${x} ${y}) rotate(${turn})`}>
    <rect x="-20" y="-30" width="40" height="60" rx="7" fill={fill} stroke="#fff" strokeOpacity=".75" />
    {children}
  </g>
)

const Pip = ({ suit, color }: { suit: 'spade' | 'heart'; color: string }) => (
  <path fill={color} d={suit === 'heart'
    ? 'M0 12C-14 2-12-9-6-9c3 0 5 2 6 4 1-2 3-4 6-4 6 0 8 11-6 21z'
    : 'M0-11C14 0 12 9 6 9c-2 0-4-1-5-2l3 7h-8l3-7c-1 1-3 2-5 2-6 0-8-9 6-20z'} />
)

const Rank = ({ children, color }: { children: string; color: string }) => (
  <text x="-14" y="-16" fontSize="13" fontWeight="800" fill={color}>{children}</text>
)

const Diamond = ({ size, fill }: { size: number; fill: string }) => (
  <path d={`M0 ${-size}L${size * 0.75} 0 0 ${size} ${-size * 0.75} 0Z`} fill={fill} />
)

const PICTURES: Record<Exclude<Art, 'cases'>, ReactNode> = {
  roulette: <Wheel colors={['#8e1f37', '#17151b']} hub={<circle cx="60" cy="52" r="5" fill="#8e1f37" />} />,
  wheel: <Wheel colors={['#7b4ad0', '#e0b24c', '#1f8f7a']} hub={<path d="M60 43l3 6 6 1-4 5 1 7-6-3-6 3 1-7-4-5 6-1z" fill="#3a2a08" />} />,
  coin: (
    <>
      <ellipse cx="86" cy="68" rx="22" ry="22" fill="#9c7a30" />
      <ellipse cx="84" cy="66" rx="22" ry="22" fill="url(#gold)" />
      <circle cx="52" cy="50" r="38" fill="#8a6a26" />
      <circle cx="49" cy="47" r="38" fill="url(#gold)" stroke="#fff6d8" />
      <circle cx="49" cy="47" r="29" fill="none" stroke="#8a6a26" strokeWidth="2" strokeDasharray="3 4" />
      <g transform="translate(49 47)"><Diamond size={21} fill="#6b4f16" /><Diamond size={11} fill="#fff1c4" /></g>
    </>
  ),
  multiplier: (
    <>
      <path d="M10 88C40 86 66 70 92 26V92H10z" fill="#2fae78" opacity=".22" />
      <path d="M10 88C40 86 66 70 92 26" fill="none" stroke="#5fe0a8" strokeWidth="5" strokeLinecap="round" />
      <path d="M80 28l18-18-3 26z" fill="#b4f5d6" />
      <rect x="10" y="14" width="56" height="28" rx="14" fill="url(#gold)" />
      <text x="38" y="34" textAnchor="middle" fontSize="18" fontWeight="800" fill="#2a1e05">×2.4</text>
    </>
  ),
  guess: (
    <>
      <PlayCard x={30} y={58} turn={-14} fill="url(#violet)"><Diamond size={14} fill="#ffffff55" /></PlayCard>
      <PlayCard x={90} y={58} turn={14} fill="url(#violet)"><Diamond size={14} fill="#ffffff55" /></PlayCard>
      <PlayCard x={60} y={46} turn={0} fill="url(#gold)"><text y="11" textAnchor="middle" fontSize="32" fontWeight="800" fill="#3a2a08">?</text></PlayCard>
    </>
  ),
  durak: (
    <>
      <PlayCard x={32} y={56} turn={-18}><Rank color="#1b1a20">К</Rank><Pip suit="spade" color="#1b1a20" /></PlayCard>
      <PlayCard x={88} y={56} turn={18}><Rank color="#b0203c">Д</Rank><Pip suit="heart" color="#b0203c" /></PlayCard>
      <PlayCard x={60} y={48} turn={0}><Rank color="#1b1a20">Т</Rank><g transform="translate(0 4) scale(1.25)"><Pip suit="spade" color="#1b1a20" /></g></PlayCard>
    </>
  ),
  luxcards: (
    <>
      <PlayCard x={33} y={56} turn={-20} fill="url(#emerald)"><Diamond size={17} fill="#ffffffcc" /></PlayCard>
      <PlayCard x={87} y={56} turn={20} fill="url(#sapphire)"><Diamond size={17} fill="#ffffffcc" /></PlayCard>
      <PlayCard x={60} y={49} turn={0} fill="url(#violet)"><Diamond size={24} fill="url(#gold)" /><Diamond size={12} fill="#2b1650" /></PlayCard>
    </>
  ),
  blackjack: (
    <>
      <PlayCard x={44} y={46} turn={-9}><Rank color="#1b1a20">A</Rank><Pip suit="spade" color="#1b1a20" /></PlayCard>
      <PlayCard x={72} y={50} turn={9}><Rank color="#b0203c">K</Rank><Pip suit="heart" color="#b0203c" /></PlayCard>
      <circle cx="90" cy="76" r="18" fill="url(#gold)" stroke="#fff6d8" />
      <circle cx="90" cy="76" r="13" fill="none" stroke="#6b4f16" strokeDasharray="4 3" />
      <text x="90" y="81" textAnchor="middle" fontSize="13" fontWeight="800" fill="#2a1e05">21</text>
    </>
  ),
  upgrade: (
    <>
      <path d="M38 40h44l14 18-36 40-36-40z" fill="url(#sapphire)" stroke="#e0f0ff" strokeLinejoin="round" />
      <path d="M24 58h72M38 40l8 18 14 40 14-40 8-18M46 58l14-18 14 18" fill="none" stroke="#ffffff99" />
      <path d="M46 22l14-14 14 14M46 34l14-14 14 14" fill="none" stroke="url(#gold)" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  gift: (
    <>
      <rect x="24" y="46" width="72" height="46" rx="8" fill="url(#violet)" />
      <rect x="18" y="32" width="84" height="20" rx="7" fill="url(#violet)" stroke="#e6cdff" />
      <path d="M52 32h16v60H52z" fill="url(#gold)" />
      <path d="M60 32C40 32 32 10 46 10c9 0 14 14 14 22zm0 0c20 0 28-22 14-22-9 0-14 14-14 22z" fill="url(#gold)" />
    </>
  ),
}

const GRADIENTS: [string, string, string][] = [
  ['gold', '#fff1c4', '#c39a42'], ['paper', '#ffffff', '#d9d6e0'], ['violet', '#a26bf0', '#4a2390'],
  ['emerald', '#4fd69d', '#146a4c'], ['sapphire', '#69b6ff', '#1d4f99'],
]

/** Градиенты объявляются один раз на всё приложение */
export const ArtDefs = () => (
  <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
    <defs>
      {GRADIENTS.map(([id, from, to]) => (
        <linearGradient key={id} id={id} x1="0" y1="0" x2="0.6" y2="1">
          <stop offset="0" stopColor={from} /><stop offset="1" stopColor={to} />
        </linearGradient>
      ))}
    </defs>
  </svg>
)

export function GameArt({ art, size = 112 }: { art: Art; size?: number }) {
  if (art === 'cases') return <CaseArt id="legendary" size={size * 0.9} />
  return <svg viewBox="0 0 120 104" width={size} height={size * 0.87} className="game-art" aria-hidden="true">{PICTURES[art]}</svg>
}
