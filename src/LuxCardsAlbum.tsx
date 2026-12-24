import { useEffect, useMemo, useState } from 'react'
import { Icon } from './icons'
import { isDemo, request } from './api'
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

type OwnedCard = { id: string; owned: boolean; collectionId: number | null; level: number; cardXp: number; duplicates: number; pinnedSlot: number | null; acquiredAt: string | null }
type AlbumReply = { cards: (OwnedCard & { id: string; title: string; artKey: string })[]; fragments: number; pity: number; pityReady: boolean }

export function LuxCardsAlbum({ onBack }: { onBack: () => void }) {
  const [series, setSeries] = useState<'all' | LuxCardSeries>('all')
  const [rarity, setRarity] = useState<'all' | LuxCardRarity>('all')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<LuxCard | null>(null)
  const [owned, setOwned] = useState<Record<string, OwnedCard>>({})
  const [loadError, setLoadError] = useState('')
  const [pinBusy, setPinBusy] = useState(false)
  const [upgradeBusy, setUpgradeBusy] = useState(false)
  const [pinned, setPinned] = useState<number | null>(null)
  useEffect(() => {
    if (isDemo) return
    void request<AlbumReply>('lux_cards_album').then((reply) => {
      setOwned(Object.fromEntries(reply.cards.map((item) => [item.id, item])))
    }).catch(() => setLoadError('Не удалось загрузить серверную коллекцию. Обнови раздел.'))
  }, [])
  const ownedCount = Object.values(owned).filter((item) => item.owned).length
  const upgrade = async (payment: 'duplicates' | 'fragments') => {
    const item = selected && owned[selected.id]
    if (!item?.collectionId || upgradeBusy) return
    setUpgradeBusy(true)
    try {
      const result = await request<{ level: number }>('lux_cards_upgrade', {
        collectionId: item.collectionId,
        payment,
        requestId: crypto.randomUUID(),
      })
      setOwned((current) => ({ ...current, [item.id]: { ...current[item.id], level: result.level } }))
    } catch { setLoadError('Не удалось улучшить карточку. Проверь ресурсы и попробуй снова.') }
    finally { setUpgradeBusy(false) }
  }

  const pin = async (slot: number) => {
    const item = selected && owned[selected.id]
    if (!item?.collectionId || pinBusy) return
    setPinBusy(true)
    try {
      await request('lux_cards_pin', { collectionId: item.collectionId, slot })
      setOwned((current) => Object.fromEntries(Object.entries(current).map(([key, value]) => [key, { ...value, pinnedSlot: key === item.id ? slot : value.pinnedSlot === slot ? null : value.pinnedSlot }])))
      setPinned(slot)
    } catch { setLoadError('Не удалось закрепить карточку. Обнови коллекцию.') }
    finally { setPinBusy(false) }
  }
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
        <span className="lux-album-count">{ownedCount} / {LUX_CARDS.length}</span>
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
        <div><span>ОБЩИЙ ПРОГРЕСС</span><b>{Math.floor((ownedCount / LUX_CARDS.length) * 100)}%</b></div>
        <i><b style={{ width: `${(ownedCount / LUX_CARDS.length) * 100}%` }} /></i>
        <small>{isDemo ? 'Демо-каталог · серверный прогресс доступен в Telegram' : loadError || `Фрагменты: ${Object.values(owned).length ? 'серверный баланс загружен' : '…'}`}</small>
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
        {filtered.map((card) => <CardTile key={card.id} card={card} onOpen={() => { setSelected(card); setPinned(owned[card.id]?.pinnedSlot ?? null) }} />)}
      </div>
      {!filtered.length && <div className="lux-album-empty"><span>⌕</span><b>Карточки не найдены</b><small>Измени поиск или фильтры.</small></div>}
      {selected && <div className="glass-overlay" onClick={() => setSelected(null)}><div className="glass-modal lux-card-detail" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}><button className="modal-close" onClick={() => setSelected(null)} aria-label="Закрыть">×</button><div className="lux-detail-art" style={{ '--rarity-tint': rarityTint[selected.rarity] } as React.CSSProperties}><img src={selected.art} alt="" /></div><span className="eyebrow">{LUX_CARD_SERIES[selected.series]} · {LUX_CARD_RARITIES[selected.rarity]}</span><h2>{selected.title}</h2>{owned[selected.id]?.owned ? <><div className="lux-detail-status"><span>УРОВЕНЬ {owned[selected.id].level} · CARD XP {owned[selected.id].cardXp}</span><b>ДУБЛИКАТЫ · {owned[selected.id].duplicates}</b></div><p>Получена {owned[selected.id].acquiredAt ? new Date(owned[selected.id].acquiredAt!).toLocaleDateString('ru-RU') : '—'}. Закрепи карточку в одном из двух профильных слотов.</p><div className="lux-upgrade-actions"><button disabled={upgradeBusy} onClick={() => void upgrade('duplicates')}>Улучшить · дубликаты</button><button disabled={upgradeBusy} onClick={() => void upgrade('fragments')}>Улучшить · фрагменты</button></div><div className="lux-pin-actions"><button disabled={pinBusy} className={pinned === 1 ? 'active' : ''} onClick={() => void pin(1)}>Слот 1</button><button disabled={pinBusy} className={pinned === 2 ? 'active' : ''} onClick={() => void pin(2)}>Слот 2</button></div></> : <><div className="lux-detail-status"><span>КАРТОЧКА НЕ ОТКРЫТА</span><b>ALBUM ENTRY · {selected.id.toUpperCase()}</b></div><p>Иллюстрация, редкость и серия сохраняются при прокачке. Уровень и Card XP появятся после получения карточки сервером.</p></>}</div></div>}
    </section>
  )
}
