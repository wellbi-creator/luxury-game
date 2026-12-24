import { useMemo, useState } from 'react'
import { Icon } from './icons'
import { isDemo } from './api'
import {
  LUX_CARD_RARITIES,
  LUX_CARD_SERIES,
  LUX_CARDS,
  type LuxCard,
  type LuxCardRarity,
  type LuxCardSeries,
} from './lux-cards-catalog'

const rarityOrder: LuxCardRarity[] = [
  'common',
  'uncommon',
  'rare',
  'epic',
  'legendary',
  'mythic',
  'divine',
]
const seriesOrder: LuxCardSeries[] = [
  'royal_dynasty',
  'legendary_symbols',
  'shadow_elite',
  'eternal_warriors',
]
const rarityTint: Record<LuxCardRarity, string> = {
  common: '#b9bdc5',
  uncommon: '#63c79a',
  rare: '#75aef0',
  epic: '#b995e9',
  legendary: '#e4b968',
  mythic: '#e58cab',
  divine: '#f1dfb1',
}

function CardTile({ card, onOpen }: { card: LuxCard; onOpen: () => void }) {
  return (
    <button
      className="lux-album-tile"
      style={{ '--rarity-tint': rarityTint[card.rarity] } as React.CSSProperties}
      onClick={onOpen}
      aria-label={`${card.title}, ${LUX_CARD_RARITIES[card.rarity]}`}
    >
      <div className="lux-album-art">
        <img src={card.art} alt="" loading="lazy" />
        <span className="lux-album-lock">◇</span>
      </div>
      <div className="lux-album-tile-copy">
        <strong>{card.title}</strong>
        <span>{LUX_CARD_RARITIES[card.rarity]}</span>
      </div>
    </button>
  )
}

function CardModal({ card, onClose }: { card: LuxCard; onClose: () => void }) {
  return (
    <div className="glass-overlay" onClick={onClose}>
      <div
        className="glass-modal lux-card-detail"
        role="dialog"
        aria-modal="true"
        onClick={(event) => event.stopPropagation()}
      >
        <button className="modal-close" onClick={onClose} aria-label="Закрыть">
          ×
        </button>
        <div className="lux-detail-art" style={{ '--rarity-tint': rarityTint[card.rarity] } as React.CSSProperties}>
          <img src={card.art} alt="" />
        </div>
        <span className="eyebrow">{LUX_CARD_SERIES[card.series]} · {LUX_CARD_RARITIES[card.rarity]}</span>
        <h2>{card.title}</h2>
        <div className="lux-detail-status">
          <span>КАРТОЧКА НЕ ОТКРЫТА</span>
          <b>ALBUM ENTRY · {card.id.toUpperCase()}</b>
        </div>
        <p>Иллюстрация, редкость и серия сохраняются при прокачке. Уровень и Card XP появятся после получения карточки сервером.</p>
      </div>
    </div>
  )
}

export function LuxCardsAlbum({ onBack }: { onBack: () => void }) {
  const [series, setSeries] = useState<'all' | LuxCardSeries>('all')
  const [rarity, setRarity] = useState<'all' | LuxCardRarity>('all')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<LuxCard | null>(null)
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return LUX_CARDS.filter((card) =>
      (series === 'all' || card.series === series) &&
      (rarity === 'all' || card.rarity === rarity) &&
      (!needle || card.title.toLowerCase().includes(needle)),
    )
  }, [query, rarity, series])

  return (
    <section className="lux-album-view">
      <div className="screen-heading lux-album-heading">
        <button className="back-btn" aria-label="Назад" onClick={onBack}>
          <Icon name="back" />
        </button>
        <div>
          <span className="eyebrow">LUXURY · COLLECTION</span>
          <h2>LUX CARDS</h2>
        </div>
        <span className="lux-album-count">0 / {LUX_CARDS.length}</span>
      </div>

      <section className="lux-album-hero">
        <div>
          <span className="eyebrow">THE PRIVATE ALBUM</span>
          <h1>Собери свою<br /><em>историю.</em></h1>
          <p>112 косметических карточек в четырёх сериях. Каждая редкость — отдельный материал и характер.</p>
        </div>
        <div className="lux-album-seal">L<br /><small>CARDS</small></div>
      </section>

      <div className="lux-album-progress">
        <div><span>ОБЩИЙ ПРОГРЕСС</span><b>0%</b></div>
        <i><b style={{ width: '0%' }} /></i>
        <small>{isDemo ? 'Демо-каталог · прогресс привяжется к серверной коллекции' : 'Коллекция синхронизируется с сервером'}</small>
      </div>

      <label className="lux-album-search">
        <span>⌕</span>
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Поиск по названию" />
        {query && <button type="button" onClick={() => setQuery('')} aria-label="Очистить">×</button>}
      </label>
      <div className="lux-album-filters">
        <select value={series} onChange={(event) => setSeries(event.target.value as 'all' | LuxCardSeries)} aria-label="Серия">
          <option value="all">Все серии</option>
          {seriesOrder.map((item) => <option value={item} key={item}>{LUX_CARD_SERIES[item]}</option>)}
        </select>
        <select value={rarity} onChange={(event) => setRarity(event.target.value as 'all' | LuxCardRarity)} aria-label="Редкость">
          <option value="all">Все редкости</option>
          {rarityOrder.map((item) => <option value={item} key={item}>{LUX_CARD_RARITIES[item]}</option>)}
        </select>
      </div>

      <div className="lux-album-series-list">
        {series === 'all' && seriesOrder.map((item) => {
          const count = LUX_CARDS.filter((card) => card.series === item).length
          return <button key={item} className="lux-series-pill" onClick={() => setSeries(item)}><span>{LUX_CARD_SERIES[item]}</span><b>{count}</b></button>
        })}
      </div>

      <div className="lux-album-grid">
        {filtered.map((card) => <CardTile key={card.id} card={card} onOpen={() => setSelected(card)} />)}
      </div>
      {!filtered.length && <div className="lux-album-empty"><span>⌕</span><b>Карточки не найдены</b><small>Измени поиск или фильтры.</small></div>}
      {selected && <CardModal card={selected} onClose={() => setSelected(null)} />}
    </section>
  )
}
