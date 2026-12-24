import { useCallback, useEffect, useRef, useState } from 'react'
import type { State } from './api'
import { Icon, Lux } from './icons'
import { Art, rarityColors } from './Art'
import { LuxCards } from './LuxCards'
import { Durak } from './Durak'
import {
  CaseReel,
  makeReel,
  MultiplierChart,
  PrizeWheel,
  wheelColor,
  wheelLabel,
  wheelTarget,
} from './GameMotion'
import {
  gameApi,
  requestId,
  clearRequest,
  errorText,
  isDemo,
  type Cases,
  type Case,
  type Game,
  type Inventory,
  type Item,
  type Mini,
  type Round,
  type Wheel,
} from './game-api'

type Props = { onBack: () => void; onState: (s: State) => void }
type Screen =
  | 'hub'
  | 'cards'
  | 'blackjack'
  | 'luxCards'
  | 'durak'
  | 'rouletteHub'
  | 'cases'
  | 'inventory'
  | 'wheel'
  | 'roulette'
  | 'coin'
  | 'guess'
  | 'multiplier'
const modes: {
  id: Screen
  name: string
  desc: string
  kind: string
  tag: string
}[] = [
  {
    id: 'cases',
    name: 'Коллекция кейсов',
    desc: 'Предметы с честным выпадением',
    kind: 'case',
    tag: '7 кейсов',
  },
  {
    id: 'roulette',
    name: 'Игровая рулетка',
    desc: 'Выбери цвет и доверься удаче',
    kind: 'wheel',
    tag: 'МИНИ-ИГРА',
  },
  {
    id: 'coin',
    name: 'Монетка',
    desc: 'Орёл или решка?',
    kind: 'coin',
    tag: 'МИНИ-ИГРА',
  },
  {
    id: 'guess',
    name: 'Угадай масть',
    desc: 'Попробуй предсказать карту',
    kind: 'card',
    tag: '36 КАРТ',
  },
  {
    id: 'multiplier',
    name: 'Множитель',
    desc: 'Поймай свой момент остановки',
    kind: 'multiplier',
    tag: 'REAL-TIME',
  },
  {
    id: 'wheel',
    name: 'Колесо удачи',
    desc: 'Ежедневный шанс на награду',
    kind: 'wheel',
    tag: '1 РАЗ В ДЕНЬ',
  },
  {
    id: 'inventory',
    name: 'Моя коллекция',
    desc: 'Все собранные предметы',
    kind: 'gem',
    tag: 'ИНВЕНТАРЬ',
  },
]
const titleFor: Record<Screen, string> = {
  hub: 'Режимы',
  cards: 'Карты',
  blackjack: 'Blackjack',
  luxCards: 'LUX CARDS',
  durak: 'Дурак',
  rouletteHub: 'Рулетка',
  cases: 'Кейсы',
  inventory: 'Коллекция',
  wheel: 'Колесо удачи',
  roulette: 'Игровая рулетка',
  coin: 'Монетка',
  guess: 'Угадай карту',
  multiplier: 'Множитель',
}
const choices: Record<
  'roulette' | 'coin' | 'guess',
  { id: string; name: string; art: string }[]
> = {
  roulette: [
    { id: 'ruby', name: 'Рубин', art: 'gem' },
    { id: 'onyx', name: 'Оникс', art: 'shield' },
    { id: 'gold', name: 'Золото', art: 'coin' },
  ],
  coin: [
    { id: 'heads', name: 'Орёл', art: 'crown' },
    { id: 'tails', name: 'Решка', art: 'coin' },
  ],
  guess: [
    { id: 'spade', name: 'Пики', art: 'shield' },
    { id: 'heart', name: 'Червы', art: 'star' },
    { id: 'diamond', name: 'Бубны', art: 'gem' },
    { id: 'club', name: 'Трефы', art: 'case' },
  ],
}
const format = (n: number) => n.toLocaleString('ru-RU')
const rarityName: Record<string, string> = {
  common: 'Обычный',
  uncommon: 'Необычный',
  rare: 'Редкий',
  epic: 'Эпический',
  legendary: 'Легендарный',
  mythic: 'Мифический',
}
function itemFor(data: { items: Item[] }, id: string | null | undefined) {
  return data.items.find((x) => x.id === id)
}
function MiniScene({
  screen,
  mini,
  onState,
  onExit,
}: {
  screen: Screen
  mini: Mini | null
  onState: (s: State) => void
  onExit: () => void
}) {
  const [choice, setChoice] = useState(''),
    [round, setRound] = useState<Round | null>(null),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState(''),
    [help, setHelp] = useState(false),
    [clock, setClock] = useState(0)
  const activeRef = useRef(false)
  const pollingRef = useRef(false)
  const command = useRef(0)
  const clockOrigin = useRef(0)
  const [currentMini, setCurrentMini] = useState(mini)
  const acceptRound = useCallback((next: Round | null) => {
    const now = performance.now()
    clockOrigin.current = now - Math.max(0, next?.elapsedMs ?? 0)
    setClock(now)
    setRound(next)
  }, [])
  useEffect(() => {
    setCurrentMini(mini)
    acceptRound(mini?.active ?? null)
    setChoice('')
    setErr('')
  }, [screen, mini, acceptRound])
  useEffect(() => {
    if (screen !== 'multiplier' || !round?.active) return
    let frame = 0
    let previous = 0
    const tick = (now: number) => {
      if (now - previous >= 30) {
        previous = now
        setClock(now)
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [screen, round?.active, round?.id])
  const game = screen as Game
  const gameChoices = game === 'multiplier' ? [] : choices[game]
  const growth = Math.max(0.001, round?.growth ?? 0.12)
  const elapsed = round?.active
    ? Math.max(0, clock - clockOrigin.current)
    : (Math.log(Math.max(1, Number(round?.result) / 100 || 1)) / growth) * 1000
  const mult = round?.active
    ? Math.min(30, Math.floor(100 * Math.exp((elapsed / 1000) * growth)) / 100)
    : Math.max(1, Number(round?.result) / 100 || 1)
  const sync = useCallback(
    (response: { round: Round; mini: Mini; state: State }) => {
      acceptRound(response.round)
      setCurrentMini(response.mini)
      onState(response.state)
    },
    [onState, acceptRound],
  )
  const doPlay = async () => {
    if (!choice || busy || activeRef.current || !currentMini || isDemo) return
    activeRef.current = true
    setBusy(true)
    setErr('')
    const key = `play-${game}`
    try {
      sync(await gameApi.play(game, choice, requestId(key)))
      clearRequest(key)
    } catch (e) {
      setErr(errorText(e))
    } finally {
      activeRef.current = false
      setBusy(false)
    }
  }
  const start = async () => {
    if (busy || activeRef.current || !currentMini || isDemo) return
    activeRef.current = true
    setBusy(true)
    setErr('')
    try {
      const v = await gameApi.start(requestId('mult-start'))
      sync(v)
      clearRequest('mult-start')
    } catch (e) {
      setErr(errorText(e))
    } finally {
      activeRef.current = false
      setBusy(false)
    }
  }
  const stop = async () => {
    if (!round?.active || activeRef.current) return
    activeRef.current = true
    command.current++
    setBusy(true)
    setErr('')
    try {
      const v = await gameApi.stop(round.id)
      sync(v)
      if (!v.round.active) clearRequest('mult-start')
    } catch (e) {
      setErr(errorText(e))
    } finally {
      activeRef.current = false
      setBusy(false)
    }
  }
  useEffect(() => {
    if (screen !== 'multiplier' || !round?.active) return
    const roundId = round.id
    let dead = false
    const t = window.setInterval(async () => {
      if (activeRef.current || pollingRef.current) return
      pollingRef.current = true
      const seq = command.current
      try {
        const v = await gameApi.check(roundId)
        if (dead || seq !== command.current) return
        if (!v.round.active) {
          sync(v)
          clearRequest('mult-start')
        }
        setErr('')
      } catch (e) {
        if (!dead && seq === command.current) setErr(errorText(e))
      } finally {
        pollingRef.current = false
      }
    }, 750)
    return () => {
      dead = true
      clearInterval(t)
    }
  }, [screen, round?.active, round?.id, sync])
  const rules: Record<string, string[]> = {
    roulette: [
      'Три сектора: рубин, оникс и золото.',
      'Выбери цвет — сервер определит номер и результат.',
      'Один из 13 результатов — золотой; чётные остальные числа — оникс, нечётные — рубин.',
    ],
    coin: [
      'Выбери орла или решку.',
      'Сторона определяется сервером независимо от анимации.',
      'Раунд награждает XP при доступном дневном лимите; LUX за обычные раунды не начисляются.',
    ],
    guess: [
      'Предскажи масть карты до открытия.',
      'В колоде 36 карт — по 9 каждой масти.',
      'Результат приходит с сервера; XP начисляется в пределах дневного лимита.',
    ],
    multiplier: [
      'Запусти раунд и наблюдай за ростом множителя.',
      'Нажми «Зафиксировать», чтобы остановиться.',
      'Скрытый предел вычислен сервером; если он достигнут раньше — раунд проигран.',
      'Текущая анимация только показывает время, итог решает сервер.',
    ],
  }
  return (
    <>
      <div className="screen-heading">
        <button className="back-btn" onClick={onExit}>
          <Icon name="back" />
        </button>
        <div>
          <span className="eyebrow">LUXURY · GAME MODE</span>
          <h2>{titleFor[screen]}</h2>
        </div>
        <button
          className="help-btn"
          onClick={() => setHelp(true)}
          aria-label="Правила"
        >
          ?
        </button>
      </div>
      <div className="game-wash" />
      {screen === 'multiplier' ? (
        <div className="game-card">
          <MultiplierChart
            elapsed={
              round?.active
                ? Math.min(elapsed, (Math.log(30) / growth) * 1000)
                : elapsed
            }
            growth={growth}
            value={mult}
            phase={
              !round
                ? 'ready'
                : round.active
                  ? 'live'
                  : round.win
                    ? 'won'
                    : 'lost'
            }
          />
          {round && !round.active && (
            <div
              className={'result-banner ' + (round.win ? 'success' : 'failure')}
            >
              <b>{round.win ? 'Раунд зафиксирован' : 'Множитель сорвался'}</b>
              <span>
                {round.win
                  ? 'Сервер подтвердил остановку'
                  : 'Предел был достигнут раньше остановки'}
                {round.xp > 0 ? ` · +${round.xp} XP` : ''}
              </span>
            </div>
          )}
          {err && <p className="inline-error">{err}</p>}
          <button
            className={'primary-btn ' + (round?.active ? 'stop-btn' : '')}
            disabled={busy || isDemo || !currentMini}
            onClick={() => (round?.active ? void stop() : void start())}
          >
            {isDemo
              ? 'Открой в Telegram'
              : busy
                ? 'Синхронизация…'
                : round?.active
                  ? 'Зафиксировать'
                  : round && !round.active
                    ? 'Ещё раунд'
                    : 'Запустить множитель'}
            <span>
              {round?.active
                ? `${mult.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}× сейчас`
                : 'Результат решает сервер'}
            </span>
          </button>
          <div className="game-foot">
            <span>НАГРАДНЫХ РАУНДОВ СЕГОДНЯ</span>
            <b>
              {currentMini?.rewardsLeft ?? 0} <i>/ 10</i>
            </b>
          </div>
        </div>
      ) : (
        <>
          <div className="table-stage">
            <div className="table-glow" />
            <div
              className={`game-orbit ${round && !round.active ? 'revealed' : ''}`}
            >
              <Art
                kind={
                  screen === 'coin'
                    ? 'coin'
                    : screen === 'guess'
                      ? 'card'
                      : 'wheel'
                }
                color={round?.win ? '#d6b56d' : '#83a9e3'}
              />
              {round && !round.active && (
                <div className="round-reveal">
                  <span>РЕЗУЛЬТАТ РАУНДА</span>
                  <b>
                    {screen === 'coin'
                      ? round.result === 'heads'
                        ? 'Орёл'
                        : 'Решка'
                      : screen === 'roulette'
                        ? `${round.result === '0' ? '00' : String(Number(round.result)).padStart(2, '0')} · ${round.result === '0' ? 'Золото' : Number(round.result) % 2 ? 'Рубин' : 'Оникс'}`
                        : (['Пики', 'Червы', 'Бубны', 'Трефы'][
                            Math.floor(Number(round.result) / 9)
                          ] ?? 'Карта')}
                  </b>
                  <em>{round.win ? 'ПОПАЛ В ЦЕЛЬ' : 'В ЭТОТ РАЗ МИМО'}</em>
                </div>
              )}
            </div>
            {round && !round.active && (
              <div
                className={
                  'result-banner ' + (round.win ? 'success' : 'failure')
                }
              >
                <b>{round.win ? 'Красиво сыграно' : 'Попробуй ещё раз'}</b>
                <span>
                  {round.xp > 0
                    ? `+${round.xp} XP · ${currentMini?.rewardsLeft ?? 0} наградных раундов осталось`
                    : 'Раунд подтверждён сервером'}
                </span>
              </div>
            )}
          </div>
          <div className="choice-title">
            <div>
              <b>ТВОЙ ВЫБОР</b>
              <span>Результат задаёт сервер</span>
            </div>
            <span className="server-pill">
              <i /> LIVE
            </span>
          </div>
          <div className={'choice-grid ' + (game === 'guess' ? 'four' : '')}>
            {gameChoices.map((c) => (
              <button
                key={c.id}
                onClick={() => setChoice(c.id)}
                className={`choice-card ${choice === c.id ? 'selected' : ''} ${round?.choice === c.id ? 'last-choice' : ''}`}
              >
                <Art
                  kind={c.art}
                  color={choice === c.id ? '#f0d99a' : '#d6b56d'}
                />
                <b>{c.name}</b>
              </button>
            ))}
          </div>
          {err && <p className="inline-error">{err}</p>}
          <button
            className="primary-btn"
            disabled={!choice || busy || isDemo || !currentMini}
            onClick={() => void doPlay()}
          >
            {isDemo
              ? 'Открой в Telegram'
              : busy
                ? 'Результат уже на пути…'
                : round && !round.active
                  ? 'Сыграть ещё раз'
                  : 'Запустить раунд'}
            <span>
              {currentMini?.rewardsLeft ?? 0} наградных раундов сегодня
            </span>
          </button>
        </>
      )}
      <section className="mini-history">
        <div className="row-title">
          <h3>Последние раунды</h3>
          <span>{currentMini?.history.length ?? 0} из 10</span>
        </div>
        {!currentMini?.history.length ? (
          <p className="muted">
            Тут появятся подтверждённые сервером результаты.
          </p>
        ) : (
          currentMini.history.slice(0, 4).map((r) => (
            <div className="history-row" key={r.id}>
              <i className={r.win ? 'history-win' : 'history-lose'}>
                {r.win ? '✦' : '·'}
              </i>
              <span>
                {r.choice
                  ? `Выбор: ${gameChoices.find((x) => x.id === r.choice)?.name ?? r.choice}`
                  : 'Раунд множителя'}
              </span>
              <b>{r.xp ? `+${r.xp} XP` : r.win ? 'Успех' : 'Неудача'}</b>
            </div>
          ))
        )}
      </section>
      {help && (
        <div className="glass-overlay" onClick={() => setHelp(false)}>
          <div
            className="glass-modal help-modal"
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
          >
            <button className="modal-close" onClick={() => setHelp(false)}>
              ×
            </button>
            <span className="eyebrow">ПРАВИЛА · LUXURY</span>
            <h2>Как играть</h2>
            {rules[screen]?.map((s, i) => (
              <div className="rule-row" key={i}>
                <span>{String(i + 1).padStart(2, '0')}</span>
                <p>{s}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  )
}
function ItemTile({
  item,
  owned,
  rarity,
  caption,
  onClick,
}: {
  item: Item
  owned?: number
  rarity?: string
  caption?: string
  onClick?: () => void
}) {
  return (
    <button
      className="item-tile"
      onClick={onClick}
      style={
        {
          '--rarity':
            rarityColors[
              (rarity ?? item.rarity) as keyof typeof rarityColors
            ] ?? '#d6b56d',
        } as React.CSSProperties
      }
    >
      <span className="item-art-wrap">
        <Art
          kind={item.shape}
          color={
            rarityColors[
              (rarity ?? item.rarity) as keyof typeof rarityColors
            ] ?? '#d6b56d'
          }
        />
        {owned != null && owned > 0 && <em>×{owned}</em>}
      </span>
      <b>{item.name}</b>
      <span className="item-sub">
        {caption ?? rarityName[rarity ?? item.rarity] ?? item.rarity}
      </span>
    </button>
  )
}
function CaseDetail({
  c,
  data,
  onClose,
  onCollection,
  onState,
}: {
  c: Case
  data: Cases
  onClose: () => void
  onCollection: () => void
  onState: (s: State) => void
}) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [result, setResult] = useState<Item | null>(null)
  const [recorded, setRecorded] = useState(false)
  const [reel, setReel] = useState<{ items: Item[]; prize: Item } | null>(null)
  const lock = useRef(false)
  const reveal = useCallback(() => {
    if (!reel) return
    setResult(reel.prize)
    setReel(null)
    setBusy(false)
    lock.current = false
  }, [reel])
  const run = async () => {
    if (lock.current || isDemo || recorded) return
    lock.current = true
    setBusy(true)
    setErr('')
    try {
      const r = await gameApi.open(c.id, requestId('case-' + c.id))
      const item =
        itemFor(r.cases, r.opening.itemId) ?? itemFor(data, r.opening.itemId)
      setRecorded(true)
      onState(r.state)
      clearRequest('case-' + c.id)
      if (item) {
        const pool = r.cases.items.filter(
          (i) => i.set === c.set && (c.odds[i.rarity] ?? 0) > 0,
        )
        setReel({ items: makeReel(pool, item), prize: item })
        return
      }
      setErr('Сервер подтвердил открытие. Проверьте награду в коллекции.')
      lock.current = false
    } catch (e) {
      setErr(errorText(e))
      lock.current = false
    }
    setBusy(false)
  }
  return (
    <div
      className="glass-overlay"
      onClick={() => {
        if (!lock.current) onClose()
      }}
    >
      <div
        className="glass-modal case-modal"
        role="dialog"
        aria-modal="true"
        aria-label={c.name}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          className="modal-close"
          onClick={onClose}
          disabled={busy}
          aria-label="Закрыть кейс"
        >
          ×
        </button>
        {reel ? (
          <>
            <span className="eyebrow">LUXURY · РАСПАКОВКА</span>
            <h2>{c.name}</h2>
            <CaseReel items={reel.items} onFinish={reveal} />
            <p className="muted" role="status">
              Прокручиваем ленту предметов…
            </p>
            <button className="outline-btn case-reel-skip" onClick={reveal}>
              Пропустить анимацию
            </button>
          </>
        ) : result ? (
          <>
            <span className="eyebrow">СЕРВЕРНЫЙ РЕЗУЛЬТАТ · КОЛЛЕКЦИЯ</span>
            <div className="result-art">
              <Art kind={result.shape} color={rarityColors[result.rarity]} />
            </div>
            <span
              className="rarity-label"
              style={{ color: rarityColors[result.rarity] }}
            >
              {rarityName[result.rarity]}
            </span>
            <h2>{result.name}</h2>
            <p className="muted">Предмет уже сохранён в коллекции</p>
            <button className="primary-btn" onClick={onCollection}>
              В коллекцию
            </button>
          </>
        ) : recorded ? (
          <>
            <h2>Кейс открыт</h2>
            <p className="muted" role="status">
              {err}
            </p>
            <button className="primary-btn" onClick={onCollection}>
              В коллекцию
            </button>
          </>
        ) : (
          <>
            <span className="eyebrow">
              {c.set === 'winter' ? 'WINTER EDITION' : 'LUXURY · COLLECTION'}
            </span>
            <div className="case-detail-art">
              <Art
                kind="case"
                color={c.set === 'winter' ? '#9cc9fa' : '#d6b56d'}
              />
            </div>
            <h2>{c.name}</h2>
            <p className="muted">{c.description}</p>
            <div className="rarity-chances">
              {Object.entries(c.odds)
                .filter(([, v]) => Number(v) > 0)
                .map(([r, n]) => (
                  <div key={r}>
                    <i
                      style={{
                        background:
                          rarityColors[r as keyof typeof rarityColors],
                      }}
                    />
                    <span>{rarityName[r] ?? r}</span>
                    <b>
                      {(Number(n) / 100).toLocaleString('ru-RU', {
                        maximumFractionDigits: 2,
                      })}
                      %
                    </b>
                  </div>
                ))}
            </div>
            {err && <div className="inline-error">{err}</div>}
            <button
              className="primary-btn"
              disabled={busy || c.usedToday || isDemo}
              onClick={() => void run()}
            >
              {isDemo ? (
                'Открой в Telegram'
              ) : c.usedToday ? (
                'Daily уже получен сегодня'
              ) : busy ? (
                'Результат определяется…'
              ) : c.price ? (
                <>
                  Открыть за {format(c.price)} <Lux />
                </>
              ) : (
                'Открыть бесплатно'
              )}
              <span>Предмет выдаётся сервером до анимации</span>
            </button>
          </>
        )}
      </div>
    </div>
  )
}
function CaseScreen({
  onBack,
  onState,
}: {
  onBack: () => void
  onState: (s: State) => void
}) {
  const [data, setData] = useState<Cases | null>(null),
    [err, setErr] = useState(''),
    [active, setActive] = useState<Case | null>(null),
    [tab, setTab] = useState<'cases' | 'inventory'>('cases'),
    [filter, setFilter] = useState('all'),
    [selected, setSelected] = useState<Item | null>(null)
  const load = useCallback(async () => {
    try {
      const d = await gameApi.cases()
      setData(d)
      setErr('')
    } catch (e) {
      setErr(errorText(e))
    }
  }, [])
  useEffect(() => {
    if (!isDemo) void load()
  }, [load])
  const inv = useCallback(async () => {
    try {
      const x = await gameApi.inventory()
      setInvData(x)
    } catch (e) {
      setErr(errorText(e))
    }
  }, [])
  const [invData, setInvData] = useState<Inventory | null>(null)
  useEffect(() => {
    if (tab === 'inventory') void inv()
  }, [tab, inv])
  return (
    <>
      <div className="screen-heading">
        <button className="back-btn" onClick={onBack}>
          <Icon name="back" />
        </button>
        <div>
          <span className="eyebrow">LUXURY · COLLECTION</span>
          <h2>{tab === 'cases' ? 'Кейсы' : 'Инвентарь'}</h2>
        </div>
        <div className="header-count">
          {tab === 'cases'
            ? (data?.opened ?? '—')
            : (invData?.inventory.length ?? '—')}
          <span>{tab === 'cases' ? 'открытий' : 'предметов'}</span>
        </div>
      </div>
      <div className="segmented">
        <button
          className={tab === 'cases' ? 'active' : ''}
          onClick={() => setTab('cases')}
        >
          КЕЙСЫ
        </button>
        <button
          className={tab === 'inventory' ? 'active' : ''}
          onClick={() => setTab('inventory')}
        >
          МОЯ КОЛЛЕКЦИЯ
        </button>
      </div>
      {err && (
        <div className="inline-error">
          {err}{' '}
          <button onClick={() => (tab === 'cases' ? void load() : void inv())}>
            Повторить
          </button>
        </div>
      )}
      {tab === 'cases' ? (
        <>
          <button
            className="feature-case"
            disabled={!data?.cases.some((c) => c.id === 'seasonal')}
            onClick={() =>
              data?.cases.find((c) => c.id === 'seasonal') &&
              setActive(data.cases.find((c) => c.id === 'seasonal')!)
            }
          >
            <div className="feature-copy">
              <span className="eyebrow">ОГРАНИЧЕННАЯ СЕРИЯ · WINTER</span>
              <h3>
                Зимняя
                <br />
                коллекция
              </h3>
              <span className="feature-link">
                Сезонные предметы <b>↗</b>
              </span>
            </div>
            <Art kind="case" color="#a6d0f9" />
            <span className="season-chip">SEASONAL</span>
          </button>
          <div className="row-title">
            <h3>Выбери свой кейс</h3>
            <span>вероятности внутри</span>
          </div>
          <div className="case-grid">
            {data?.cases.map((c, i) => (
              <button
                key={c.id}
                className={`case-card case-${c.id}`}
                onClick={() => setActive(c)}
              >
                <div className="case-art-box">
                  <Art
                    kind={c.price === 0 ? 'gift' : 'case'}
                    color={
                      c.set === 'winter'
                        ? '#9cc9fa'
                        : [
                            '#d0b679',
                            '#a7b3c5',
                            '#7aa9dc',
                            '#ba96eb',
                            '#f0cd82',
                          ][i % 5]
                    }
                  />
                  {c.usedToday && <span className="used-chip">ПОЛУЧЕН</span>}
                </div>
                <div className="case-info">
                  <b>{c.name}</b>
                  <span>
                    {c.set === 'winter' ? 'Сезонная коллекция' : c.description}
                  </span>
                  <div className="case-price">
                    {c.price === 0 ? (
                      <em>FREE · 1 / ДЕНЬ</em>
                    ) : (
                      <>
                        <Lux size={15} />
                        <b>{format(c.price)}</b>
                      </>
                    )}
                  </div>
                </div>
                <span className="case-arrow">↗</span>
              </button>
            ))}
          </div>
          <div className="glass-note">
            <i>✦</i>
            <span>
              Шанс каждого предмета задан сервером. Анимация покажет уже
              определённый результат.
            </span>
          </div>
          {data?.recent?.length ? (
            <>
              <div className="row-title">
                <h3>Недавние открытия</h3>
              </div>
              <div className="recent-strip">
                {data.recent.slice(0, 5).map((r, i) => {
                  const item = itemFor(data, r.itemId)
                  return item ? (
                    <div key={`${r.itemId}-${i}`} className="recent-item">
                      <Art
                        kind={item.shape}
                        color={rarityColors[item.rarity]}
                      />
                      <span>{item.name}</span>
                    </div>
                  ) : null
                })}
              </div>
            </>
          ) : null}
        </>
      ) : (
        <>
          <div className="filter-chips">
            {['all', 'common', 'uncommon', 'rare', 'epic', 'legendary'].map(
              (f) => (
                <button
                  key={f}
                  className={filter === f ? 'on' : ''}
                  onClick={() => setFilter(f)}
                >
                  {f === 'all' ? 'Все' : rarityName[f]}
                </button>
              ),
            )}
          </div>
          <div className="inventory-grid">
            {invData?.inventory
              .filter((x) => filter === 'all' || x.rarity === filter)
              .map((x) => {
                const item = itemFor(invData, x.itemId)
                return item ? (
                  <ItemTile
                    key={x.id}
                    item={item}
                    rarity={x.rarity}
                    onClick={() => setSelected(item)}
                  />
                ) : null
              })}
          </div>
          {invData && !invData.inventory.length && (
            <div className="empty-collection">
              <Art kind="gem" />
              <b>Коллекция начинается здесь</b>
              <span>Открой первый кейс и найди свой предмет.</span>
              <button className="outline-btn" onClick={() => setTab('cases')}>
                Смотреть кейсы
              </button>
            </div>
          )}
        </>
      )}
      {selected && (
        <div className="glass-overlay" onClick={() => setSelected(null)}>
          <div
            className="glass-modal item-detail"
            onClick={(e) => e.stopPropagation()}
          >
            <button className="modal-close" onClick={() => setSelected(null)}>
              ×
            </button>
            <Art kind={selected.shape} color={rarityColors[selected.rarity]} />
            <h2>{selected.name}</h2>
            <p>
              {selected.kind} · {rarityName[selected.rarity]}
            </p>
          </div>
        </div>
      )}
      {active && data && (
        <CaseDetail
          c={active}
          data={data}
          onClose={() => {
            setActive(null)
            void load()
          }}
          onCollection={() => {
            setActive(null)
            setTab('inventory')
            void load()
            void inv()
          }}
          onState={onState}
        />
      )}
    </>
  )
}
function InventoryScreen({
  onBack,
  onOpenCases,
}: {
  onBack: () => void
  onOpenCases: () => void
}) {
  const [data, setData] = useState<Inventory | null>(null),
    [err, setErr] = useState(''),
    [filter, setFilter] = useState('all'),
    [selected, setSelected] = useState<Item | null>(null)
  const load = useCallback(async () => {
    try {
      setData(await gameApi.inventory())
    } catch (e) {
      setErr(errorText(e))
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])
  const owned = new Map<string, number>()
  data?.inventory.forEach((x) =>
    owned.set(x.itemId, (owned.get(x.itemId) ?? 0) + 1),
  )
  return (
    <>
      <div className="screen-heading">
        <button className="back-btn" onClick={onBack}>
          <Icon name="back" />
        </button>
        <div>
          <span className="eyebrow">LUXURY · COLLECTION</span>
          <h2>Инвентарь</h2>
        </div>
        <div className="header-count">
          {data?.inventory.length ?? '—'}
          <span>экземпляров</span>
        </div>
      </div>
      {err && (
        <p className="inline-error">
          {err}
          <button onClick={() => void load()}>Повторить</button>
        </p>
      )}
      <div className="collection-stats">
        <div>
          <b>{data?.inventory.length ?? 0}</b>
          <span>ПРЕДМЕТОВ</span>
        </div>
        <div>
          <b>{owned.size}</b>
          <span>УНИКАЛЬНЫХ</span>
        </div>
        <div>
          <b>{data?.items.length ?? 31}</b>
          <span>В КАТАЛОГЕ</span>
        </div>
      </div>
      <div className="filter-chips">
        {['all', 'common', 'uncommon', 'rare', 'epic', 'legendary'].map((f) => (
          <button
            key={f}
            className={filter === f ? 'on' : ''}
            onClick={() => setFilter(f)}
          >
            {f === 'all' ? 'Все' : rarityName[f]}
          </button>
        ))}
      </div>
      <div className="inventory-grid">
        {data?.inventory
          .filter((x) => filter === 'all' || x.rarity === filter)
          .map((x) => {
            const item = itemFor(data, x.itemId)
            return item ? (
              <ItemTile
                key={x.id}
                item={item}
                rarity={x.rarity}
                caption={x.level > 1 ? `Уровень ${x.level}` : undefined}
                onClick={() => setSelected(item)}
              />
            ) : null
          })}
      </div>
      {data && !data.inventory.length && (
        <div className="empty-collection">
          <Art kind="gem" />
          <b>Коллекция начинается здесь</b>
          <span>Открой кейс, чтобы получить первый предмет.</span>
          <button className="outline-btn" onClick={onOpenCases}>
            Выбрать кейс
          </button>
        </div>
      )}
      {selected && data && (
        <div className="glass-overlay" onClick={() => setSelected(null)}>
          <div
            className="glass-modal item-detail"
            onClick={(e) => e.stopPropagation()}
          >
            <button className="modal-close" onClick={() => setSelected(null)}>
              ×
            </button>
            <Art kind={selected.shape} color={rarityColors[selected.rarity]} />
            <span
              className="rarity-label"
              style={{ color: rarityColors[selected.rarity] }}
            >
              {rarityName[selected.rarity]}
            </span>
            <h2>{selected.name}</h2>
            <p>
              {selected.kind} ·{' '}
              {selected.set === 'winter' ? 'Winter edition' : 'Core collection'}
            </p>
            <button className="outline-btn" onClick={() => setSelected(null)}>
              Закрыть
            </button>
          </div>
        </div>
      )}
    </>
  )
}
function WheelScreen({
  onBack,
  onState,
}: {
  onBack: () => void
  onState: (s: State) => void
}) {
  const [data, setData] = useState<Wheel | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [result, setResult] = useState<Round | null>(null)
  const [angle, setAngle] = useState(0)
  const [spinMotion, setSpinMotion] = useState<{
    from: number
    to: number
    round: Round
  } | null>(null)
  const lock = useRef(false)
  const load = useCallback(async () => {
    try {
      const next = await gameApi.wheel()
      setData(next)
      setResult(next.today)
      setAngle(wheelTarget(next.sectors, next.today?.result ?? null) ?? 0)
      setErr('')
    } catch (e) {
      setErr(errorText(e))
    }
  }, [])
  useEffect(() => {
    if (!isDemo) void load()
  }, [load])
  const reveal = useCallback(() => {
    if (!spinMotion) return
    setResult(spinMotion.round)
    setSpinMotion(null)
    setBusy(false)
    lock.current = false
  }, [spinMotion])
  const spin = async () => {
    if (lock.current || !data?.dailyClaimed || data.today || isDemo) return
    lock.current = true
    setBusy(true)
    setErr('')
    try {
      const r = await gameApi.spin(requestId('wheel-spin'))
      const target = wheelTarget(r.wheel.sectors, r.round.result)
      setData(r.wheel)
      onState(r.state)
      clearRequest('wheel-spin')
      if (target !== null) {
        const delta = (((target - angle) % 360) + 360) % 360
        const to = angle + 360 * 5 + delta
        setAngle(to)
        setSpinMotion({ from: angle, to, round: r.round })
        return
      }
      setResult(r.round)
    } catch (e) {
      setErr(errorText(e))
    }
    lock.current = false
    setBusy(false)
  }
  return (
    <>
      <div className="screen-heading">
        <button className="back-btn" onClick={onBack}>
          <Icon name="back" />
        </button>
        <div>
          <span className="eyebrow">DAILY · LUXURY</span>
          <h2>Колесо удачи</h2>
        </div>
        <span className="daily-label">ОДИН РАЗ В ДЕНЬ</span>
      </div>
      <div className="wheel-intro">
        <span>Награда, определённая сервером</span>
        <b>Сегодняшняя попытка</b>
        <p>
          Получи daily-награду и запусти колесо. Возможны LUX, XP и
          коллекционные предметы.
        </p>
      </div>
      <PrizeWheel
        sectors={data?.sectors ?? []}
        angle={angle}
        motion={spinMotion}
        winner={result?.result ?? null}
        onFinish={reveal}
      />
      {result && (
        <div className="result-banner success" role="status">
          <b>
            {result.itemId && data
              ? (itemFor(data, result.itemId)?.name ?? 'Коллекционный предмет')
              : result.lux
                ? `+${result.lux} LUX`
                : `+${result.xp} XP`}
          </b>
          <span>Награда уже начислена сервером</span>
        </div>
      )}
      {err && (
        <div className="inline-error">
          {err}
          <button onClick={() => void load()}>Обновить</button>
        </div>
      )}
      <button
        className="primary-btn"
        disabled={busy || !data?.dailyClaimed || data?.today != null || isDemo}
        onClick={() => void spin()}
      >
        {isDemo
          ? 'Открой в Telegram'
          : busy
            ? spinMotion
              ? 'Колесо вращается…'
              : 'Получаем результат…'
            : data?.today
              ? 'Попытка использована'
              : data?.dailyClaimed
                ? 'Вращать колесо'
                : 'Сначала получи Daily-награду'}
        <span>
          {data?.today && !busy
            ? 'Следующая попытка — завтра'
            : 'Бесплатная попытка · без ставок'}
        </span>
      </button>
      {spinMotion && (
        <button className="outline-btn wheel-skip" onClick={reveal}>
          Пропустить анимацию
        </button>
      )}
      {!!data?.sectors.length && (
        <div className="wheel-odds">
          <div className="row-title">
            <h3>Секторы и шансы</h3>
          </div>
          <div className="wheel-legend">
            {data.sectors.map((s, i) => (
              <div
                className="wheel-prize"
                data-winner={result?.result === s.id}
                key={s.id}
              >
                <i style={{ backgroundColor: wheelColor(i) }} />
                <span>{wheelLabel(s).legend}</span>
                <b>{(s.weight / 100).toLocaleString('ru-RU')}%</b>
              </div>
            ))}
          </div>
          <p>Секторы одинаковы по размеру. Реальные шансы указаны в списке.</p>
        </div>
      )}
    </>
  )
}
function BlackjackScene({ onBack, onState }: Props) {
  const [round, setRound] = useState<
    import('./game-api').BlackjackRound | null
  >(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const sync = (response: import('./game-api').BlackjackResponse) => {
    setRound(response.round)
    onState(response.state)
  }
  const load = useCallback(async () => {
    if (isDemo) return
    try {
      sync(await gameApi.blackjack())
    } catch (e) {
      setErr(errorText(e))
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])
  const start = async () => {
    if (busy || isDemo) return
    setBusy(true)
    setErr('')
    try {
      sync(await gameApi.blackjackStart(requestId('blackjack-start')))
      clearRequest('blackjack-start')
    } catch (e) {
      setErr(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const move = async (kind: 'hit' | 'stand') => {
    if (!round || !round.active || busy || isDemo) return
    setBusy(true)
    setErr('')
    const key = `blackjack-${kind}-${round.id}`
    try {
      const request = requestId(key)
      sync(
        kind === 'hit'
          ? await gameApi.blackjackHit(round.id, request)
          : await gameApi.blackjackStand(round.id, request),
      )
      clearRequest(key)
    } catch (e) {
      setErr(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const suit: Record<string, string> = {
    spades: '♠',
    hearts: '♥',
    diamonds: '♦',
    clubs: '♣',
  }
  const card = (c: import('./game-api').BlackjackCard, i: number) => (
    <div
      className={`bj-card ${c.suit === 'hearts' || c.suit === 'diamonds' ? 'red' : ''} ${c.hidden ? 'hidden' : ''}`}
      key={`${c.rank}-${c.suit}-${i}`}
    >
      {c.hidden ? (
        'L'
      ) : (
        <>
          <b>{c.rank}</b>
          <span>{suit[c.suit] ?? c.suit}</span>
        </>
      )}
    </div>
  )
  return (
    <section className="blackjack-view">
      <div className="screen-heading">
        <button className="back-btn" onClick={onBack}>
          <Icon name="back" />
        </button>
        <div>
          <span className="eyebrow">LUXURY · TABLE 21</span>
          <h2>Blackjack</h2>
        </div>
        <span className="online-pill">
          <i /> SERVER
        </span>
      </div>
      <div className="blackjack-table">
        <div className="bj-table-mark">21</div>
        <span className="eyebrow">ПРОТИВ ДИЛЕРА · БЕЗ СТАВОК</span>
        {!round ? (
          <div className="bj-welcome">
            <h3>
              Твоя рука.
              <br />
              <em>Твой ход.</em>
            </h3>
            <p>
              Сервер раздаёт уникальную колоду и проверяет каждый ход. LUX не
              списывается.
            </p>
            <button
              className="primary-btn"
              disabled={isDemo || busy}
              onClick={() => void start()}
            >
              {isDemo
                ? 'Открой в Telegram'
                : busy
                  ? 'Раздаём…'
                  : 'Начать партию'}
            </button>
          </div>
        ) : (
          <>
            <div className="bj-hand dealer">
              <div className="bj-hand-title">
                <span>ДИЛЕР</span>
                <b>{round.dealerTotal ?? '—'}</b>
              </div>
              <div className="bj-cards dealer-cards">{round.dealerCards.map(card)}</div>
            </div>
            <div className="bj-divider">
              <i />{' '}
              <span>
                {round.active
                  ? 'ТВОЙ ХОД'
                  : round.status === 'blackjack'
                    ? 'BLACKJACK'
                    : round.status === 'push'
                      ? 'НИЧЬЯ'
                      : round.status === 'won'
                        ? 'ТЫ ВЫИГРАЛ'
                        : 'РАУНД ЗАВЕРШЁН'}
              </span>{' '}
              <i />
            </div>
            <div className="bj-hand player">
              <div className="bj-hand-title">
                <span>ТВОЯ РУКА</span>
                <b>{round.playerTotal}</b>
              </div>
              <div className="bj-cards player-cards">{round.playerCards.map(card)}</div>
            </div>
            {round.active ? (
              <div className="bj-actions">
                <button
                  className="outline-btn"
                  disabled={busy || isDemo}
                  onClick={() => void move('hit')}
                >
                  Взять карту
                </button>
                <button
                  className="primary-btn"
                  disabled={busy || isDemo}
                  onClick={() => void move('stand')}
                >
                  Хватит
                </button>
              </div>
            ) : (
              <button
                className="outline-btn bj-new"
                disabled={busy || isDemo}
                onClick={() => void start()}
              >
                Новая партия
              </button>
            )}
          </>
        )}
      </div>
      {err && (
        <div className="inline-error" role="alert">
          {err}
        </div>
      )}
      <div className="glass-note">
        <i>◈</i>
        <span>
          Туз считается за 11 или 1. Дилер берёт до 17. Итог, колода и проверка
          ходов определяются сервером.
        </span>
      </div>
    </section>
  )
}

function CardsHub({
  onBack,
  onBlackjack,
  onLuxCards,
  onDurak,
}: {
  onBack: () => void
  onBlackjack: () => void
  onLuxCards: () => void
  onDurak: () => void
}) {
  const cards = [
    {
      icon: '♠',
      name: 'Дурак',
      desc: 'Подкидной и переводной для 2–5 игроков.',
      tag: 'ГОТОВО · 2–5 ИГРОКОВ',
      tone: 'blue',
    },
    {
      icon: '♣',
      name: 'Blackjack',
      desc: 'Карточная партия против дилера с серверным расчётом.',
      tag: 'ГОТОВО · SOLO',
      tone: 'gold',
    },
    {
      icon: '✦',
      name: 'LUX CARDS',
      desc: 'Собственная игра на сброс карт в стиле LUXURY.',
      tag: 'ПРИВАТНЫЕ ПАРТИИ · 2–4',
      tone: 'violet',
    },
  ]
  return (
    <section className="mode-section cards-section">
      <div className="screen-heading">
        <button className="back-btn" onClick={onBack}>
          <Icon name="back" />
        </button>
        <div>
          <span className="eyebrow">LUXURY · CARDS</span>
          <h2>Карты</h2>
        </div>
        <span className="online-pill">
          <i /> КАРТОЧНЫЙ КЛУБ
        </span>
      </div>
      <div className="section-intro">
        <span className="eyebrow">КАРТОЧНЫЕ МИНИ-ИГРЫ</span>
        <h3>
          Три стола.
          <br />
          <em>Один стиль.</em>
        </h3>
        <p>
          Сыграй против дилера, собери друзей за приватными столами LUX CARDS
          или сыграй в Дурака.
        </p>
      </div>
      <div className="card-games-list">
        {cards.map((c) => (
          <button
            className={`card-game-card ${c.tone} is-ready`}
            key={c.name}
            onClick={
              c.name === 'Blackjack'
                ? onBlackjack
                : c.name === 'Дурак'
                  ? onDurak
                  : c.name === 'LUX CARDS'
                    ? onLuxCards
                    : undefined
            }
          >
            <div className="card-game-mark">{c.icon}</div>
            <div>
              <span className="eyebrow">{c.tag}</span>
              <h3>{c.name}</h3>
              <p>{c.desc}</p>
            </div>
            <span className="roadmap-dot">↗</span>
          </button>
        ))}
      </div>
      <div className="glass-note">
        <i>◈</i>
        <span>
          Сервер проверяет ходы и определяет результат. Партии без ставок и
          списаний LUX.
        </span>
      </div>
    </section>
  )
}
function RouletteHub({
  onBack,
  onOpen,
}: {
  onBack: () => void
  onOpen: (screen: 'roulette' | 'wheel') => void
}) {
  return (
    <section className="mode-section roulette-section">
      <div className="screen-heading">
        <button className="back-btn" onClick={onBack}>
          <Icon name="back" />
        </button>
        <div>
          <span className="eyebrow">LUXURY · ROULETTE</span>
          <h2>Рулетка</h2>
        </div>
        <span className="online-pill">
          <i /> 2 РЕЖИМА
        </span>
      </div>
      <div className="section-intro">
        <span className="eyebrow">ДВА РАЗНЫХ ШАНСА</span>
        <h3>
          Рулетка —<br />
          <em>по своим правилам.</em>
        </h3>
        <p>
          Игровая рулетка и бесплатное ежедневное Колесо удачи — отдельные
          механики с разными правилами.
        </p>
      </div>
      <div className="roulette-games-list">
        <button
          className="roulette-game-card"
          onClick={() => onOpen('roulette')}
        >
          <div className="roulette-art red">◉</div>
          <div>
            <span className="eyebrow">МИНИ-ИГРА · БЕЗ LUX</span>
            <h3>Игровая рулетка</h3>
            <p>Выбери цвет: рубин, оникс или золото.</p>
          </div>
          <b>↗</b>
        </button>
        <button
          className="roulette-game-card daily-wheel"
          onClick={() => onOpen('wheel')}
        >
          <div className="roulette-art gold">✦</div>
          <div>
            <span className="eyebrow">DAILY · 1 РАЗ В ДЕНЬ</span>
            <h3>Колесо удачи</h3>
            <p>Бесплатная попытка после Daily Login.</p>
          </div>
          <b>↗</b>
        </button>
      </div>
    </section>
  )
}

export function Game({ onBack, onState }: Props) {
  const [screen, setScreen] = useState<Screen>('hub'),
    [mini, setMini] = useState<Mini | null>(null)
  const [loadError, setLoadError] = useState('')
  const loadSeq = useRef(0)
  const go = async (s: Screen) => {
    const seq = ++loadSeq.current
    setLoadError('')
    if (['roulette', 'coin', 'guess', 'multiplier'].includes(s)) {
      setMini(null)
      setScreen(s)
      try {
        const response = await gameApi.mini(s as Game)
        if (seq === loadSeq.current) setMini(response)
      } catch (e) {
        if (seq === loadSeq.current) setLoadError(errorText(e))
      }
    } else setScreen(s)
  }
  const back = () => {
    loadSeq.current++
    setScreen('hub')
  }
  return (
    <div className="game-view">
      {screen === 'hub' ? (
        <>
          <div className="screen-heading">
            <button className="back-btn" onClick={onBack}>
              <Icon name="back" />
            </button>
            <div>
              <span className="eyebrow">LUXURY · ARCADE</span>
              <h2>Игровой зал</h2>
            </div>
            <span className="online-pill">
              <i /> ОТКРЫТ
            </span>
          </div>
          <div className="hub-hero">
            <div className="hub-hero-copy">
              <span className="eyebrow">ТВОЯ СЛЕДУЮЩАЯ ИСТОРИЯ</span>
              <h3>
                Играй.
                <br />
                Собирай.
                <br />
                <em>Поднимайся.</em>
              </h3>
              <p>Каждый результат — решение сервера. Каждый трофей — твой.</p>
            </div>
            <Art kind="crown" />
          </div>
          <div className="row-title">
            <h3>Игровые разделы</h3>
            <span>всё по местам</span>
          </div>
          <div className="mode-list">
            <button
              className="mode-card mode-feature"
              onClick={() => void go('cards')}
            >
              <div className="mode-art card-stack-art">♠</div>
              <div className="mode-copy">
                <span className="eyebrow">CARDS · 3 СТОЛА</span>
                <b>Карты</b>
                <span>Дурак · Blackjack · LUX CARDS</span>
              </div>
              <span className="mode-go">↗</span>
            </button>
            <button
              className="mode-card mode-feature"
              onClick={() => void go('rouletteHub')}
            >
              <div className="mode-art roulette-stack-art">◉</div>
              <div className="mode-copy">
                <span className="eyebrow">ROULETTE · 2 РЕЖИМА</span>
                <b>Рулетка</b>
                <span>Игровая рулетка · Daily Wheel</span>
              </div>
              <span className="mode-go">↗</span>
            </button>
            <button
              className="mode-card mode-wheel"
              onClick={() => void go('wheel')}
            >
              <div className="mode-art roulette-stack-art">✦</div>
              <div className="mode-copy">
                <span className="eyebrow">DAILY · 1 РАЗ В ДЕНЬ</span>
                <b>Колесо удачи</b>
                <span>Бесплатная попытка после Daily Login</span>
              </div>
              <span className="mode-go">↗</span>
            </button>
            {modes
              .filter((m) => !['inventory', 'roulette', 'wheel'].includes(m.id))
              .map((m, i) => (
                <button
                  key={m.id}
                  className={`mode-card mode-${m.id}`}
                  onClick={() => void go(m.id)}
                >
                  <div className="mode-art">
                    <Art
                      kind={m.kind}
                      color={i === 2 ? '#e4c477' : '#d6b56d'}
                    />
                  </div>
                  <div className="mode-copy">
                    <span className="eyebrow">{m.tag}</span>
                    <b>{m.name}</b>
                    <span>{m.desc}</span>
                  </div>
                  <span className="mode-go">↗</span>
                </button>
              ))}
          </div>
          <div className="glass-note">
            <i>◈</i>
            <span>
              LUX — виртуальная валюта без денежной ценности. Мини-игры не
              списывают LUX.
            </span>
          </div>
        </>
      ) : screen === 'durak' ? (
        <Durak onBack={() => void go('cards')} />
      ) : screen === 'luxCards' ? (
        <LuxCards onBack={() => void go('cards')} />
      ) : screen === 'blackjack' ? (
        <BlackjackScene onBack={back} onState={onState} />
      ) : screen === 'cards' ? (
        <CardsHub
          onBack={back}
          onBlackjack={() => void go('blackjack')}
          onLuxCards={() => void go('luxCards')}
          onDurak={() => void go('durak')}
        />
      ) : screen === 'rouletteHub' ? (
        <RouletteHub onBack={back} onOpen={(next) => void go(next)} />
      ) : screen === 'cases' ? (
        <CaseScreen onBack={back} onState={onState} />
      ) : screen === 'inventory' ? (
        <InventoryScreen onBack={back} onOpenCases={() => setScreen('cases')} />
      ) : screen === 'wheel' ? (
        <WheelScreen onBack={back} onState={onState} />
      ) : (
        <>
          {loadError && (
            <div className="inline-error">
              {loadError}
              <button onClick={() => void go(screen)}>Повторить</button>
            </div>
          )}
          <MiniScene
            key={screen}
            screen={screen}
            mini={mini}
            onState={onState}
            onExit={back}
          />
        </>
      )}
    </div>
  )
}
