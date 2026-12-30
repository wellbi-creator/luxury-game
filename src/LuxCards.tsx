import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { isDemo, request } from './api'
import { errorText } from './game-api'
import { Icon } from './icons'

const symbols = {
  sun: ['☀', 'Солнце'],
  moon: ['☾', 'Луна'],
  gem: ['◆', 'Алмаз'],
  crown: ['♛', 'Корона'],
} as const
const kinds = {
  skip: ['‖', 'Пропуск'],
  reverse: ['↺', 'Разворот'],
  plus2: ['+2', 'Две карты'],
  wild: ['✦', 'Смена символа'],
} as const
type Symbol = keyof typeof symbols
type Card = {
  id: string
  symbol: Symbol | null
  kind: keyof typeof kinds | 'number'
  number: number | null
}
type Member = { name: string; me: boolean; returnBy: string | null }
type Match = {
  id: string
  version: number
  dueAt: string
  winner: number | null
  lastAction: string
  turn: number
  direction: 1 | -1
  mySeat: number
  hand: Card[]
  top: Card
  symbol: Symbol
  seats: (Member & { count: number })[]
}
type Lobby = {
  serverNow: string
  room: null | {
    code: string
    membershipId: string
    capacity: number
    members: (Member & { host: boolean })[]
    match: Match | null
  }
}
const allowed = (c: Card, match: Match) =>
  c.kind === 'wild' ||
  c.symbol === match.symbol ||
  (c.kind === 'number' &&
    match.top.kind === 'number' &&
    c.number === match.top.number)
const cardLabel = (c: Card) =>
  `${c.kind === 'number' ? c.number : kinds[c.kind][1]}${c.symbol ? ` · ${symbols[c.symbol][1]}` : ''}`

function CardFace({ card }: { card: Card }) {
  return (
    <>
      <span className="lux-card-corner">
        {card.symbol ? symbols[card.symbol][0] : '✦'}
      </span>
      <span className="lux-card-mark">
        {card.kind === 'number' ? card.number : kinds[card.kind][0]}
      </span>
      <span className="lux-card-label">
        {card.kind === 'number'
          ? symbols[card.symbol!][1]
          : kinds[card.kind][1]}
      </span>
    </>
  )
}

export function LuxCards({ onBack }: { onBack: () => void }) {
  const [data, setData] = useState<Lobby | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [fetchError, setFetchError] = useState('')
  const [copied, setCopied] = useState(false)
  const [help, setHelp] = useState(false)
  const [leaveConfirm, setLeaveConfirm] = useState(false)
  const [wild, setWild] = useState<{
    cardId: string
    matchId: string
    version: number
  } | null>(null)
  const [time, setTime] = useState(Date.now())
  const offset = useRef(0)
  const mounted = useRef(false)
  const flight = useRef<Promise<boolean> | null>(null)
  const command = useRef(false)
  const hasRoom = useRef(false)
  const startId = useRef<{ membershipId: string; requestId: string } | null>(
    null,
  )

  const query = useCallback(
    async (action: string, args: Record<string, unknown> = {}) => {
      if (isDemo || command.current) return false
      const background = action === 'lux_card_lobby'
      if (background && flight.current) return false
      if (!background) {
        command.current = true
        setBusy(true)
        setError('')
      }
      try {
        if (flight.current) await flight.current
        if (!mounted.current) return false
        const work = (async () => {
          try {
            const next = await request<Lobby>(action, args)
            if (!mounted.current) return false
            offset.current = Date.parse(next.serverNow) - Date.now()
            setTime(Date.now() + offset.current)
            hasRoom.current = !!next.room
            setData(next)
            setFetchError('')
            return true
          } catch (e) {
            if (mounted.current)
              (background ? setFetchError : setError)(errorText(e))
            return false
          }
        })()
        flight.current = work
        try {
          return await work
        } finally {
          if (flight.current === work) flight.current = null
        }
      } finally {
        if (!background) {
          command.current = false
          if (mounted.current) setBusy(false)
        }
      }
    },
    [],
  )

  useEffect(() => {
    mounted.current = true
    const refresh = () => {
      if (!document.hidden) void query('lux_card_lobby')
    }
    refresh()
    const poll = window.setInterval(() => {
      if (hasRoom.current) refresh()
    }, 2000)
    const ticker = window.setInterval(
      () => setTime(Date.now() + offset.current),
      250,
    )
    document.addEventListener('visibilitychange', refresh)
    return () => {
      mounted.current = false
      clearInterval(poll)
      clearInterval(ticker)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [query])

  const room = data?.room
  const match = room?.match
  const active = !!match && match.winner === null
  const seconds = active
    ? Math.min(
        30,
        Math.max(0, Math.ceil((Date.parse(match.dueAt) - time) / 1000)),
      )
    : 0
  const myTurn = active && match.turn === match.mySeat
  const canPlay = myTurn && !busy && !fetchError && seconds > 0
  const selectedWild =
    wild && match?.id === wild.matchId && match.version === wild.version
      ? wild
      : null
  const isHost = room?.members.some((m) => m.me && m.host)
  const move = (cardId: string | null, symbol: Symbol | null = null) => {
    if (!match || !canPlay) return
    void query('lux_card_move', {
      matchId: match.id,
      version: match.version,
      cardId,
      symbol,
    })
  }
  const start = async () => {
    if (!room || busy || active) return
    if (startId.current?.membershipId !== room.membershipId)
      startId.current = {
        membershipId: room.membershipId,
        requestId: crypto.randomUUID(),
      }
    if (await query('lux_card_start', startId.current)) startId.current = null
  }
  const join = (e: FormEvent) => {
    e.preventDefault()
    const canonical = code.trim().toUpperCase().replace(/[-\s]/g, '')
    if (!/^[0-9A-F]{12}$/.test(canonical)) {
      setError('Введи код комнаты из 12 знаков.')
      return
    }
    void query('lux_card_join', { code: canonical })
  }
  const copy = async () => {
    if (!room) return
    try {
      await navigator.clipboard.writeText(room.code)
      setCopied(true)
    } catch {
      setCopied(false)
      setError('Не удалось скопировать. Код можно выделить вручную.')
    }
  }
  const presence = (member: Member) => {
    if (member.me || !member.returnBy) return null
    const remaining = Math.ceil((Date.parse(member.returnBy) - time) / 1000)
    return remaining > 48
      ? null
      : remaining > 0
        ? `Возврат: ${remaining} с`
        : 'Не в сети'
  }

  return (
    <section className="lux-cards-view">
      <div className="screen-heading">
        <button
          className="back-btn"
          aria-label="Назад к картам"
          onClick={onBack}
        >
          <Icon name="back" />
        </button>
        <div>
          <span className="eyebrow">NEXORA · PRIVATE CLUB</span>
          <h2>NEXORA CARDS</h2>
        </div>
        <button
          className="back-btn help-btn"
          aria-label="Правила NEXORA CARDS"
          onClick={() => setHelp(true)}
        >
          ?
        </button>
      </div>
      {(error || fetchError) && (
        <div className="inline-error" role="alert">
          {error || fetchError}{' '}
          {fetchError && (
            <button onClick={() => void query('lux_card_lobby')}>
              Повторить
            </button>
          )}
        </div>
      )}
      {isDemo && (
        <div className="section-intro">
          <span className="eyebrow">ПРИВАТНЫЕ ПАРТИИ · 2–4 ИГРОКА</span>
          <h3>
            Четыре символа.
            <br />
            <em>Один победитель.</em>
          </h3>
          <p>
            Чтобы создать комнату или войти по коду, открой NEXORA в Telegram.
          </p>
        </div>
      )}
      {!isDemo && !data && !fetchError && (
        <p role="status" className="muted">
          Подключаемся к серверу…
        </p>
      )}
      {data && !room && (
        <>
          <div className="section-intro">
            <span className="eyebrow">ПРИВАТНЫЕ ПАРТИИ · 2–4 ИГРОКА</span>
            <h3>
              Четыре символа.
              <br />
              <em>Один победитель.</em>
            </h3>
            <p>
              Создай комнату и передай код друзьям. Партии без ставок и списаний
              LUX.
            </p>
          </div>
          <div className="lux-room-panel">
            <button
              className="primary-btn"
              disabled={busy}
              onClick={() => void query('lux_card_create')}
            >
              Создать комнату
            </button>
            <form className="lux-join-form" onSubmit={join}>
              <label htmlFor="lux-room-code">Код комнаты</label>
              <input
                id="lux-room-code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="12 знаков"
                maxLength={24}
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
              />
              <button
                className="outline-btn"
                disabled={busy || !code.trim()}
                type="submit"
              >
                Войти по коду
              </button>
            </form>
          </div>
        </>
      )}
      {room && !active && (
        <div className="lux-room-panel">
          <div className="row-title">
            <h3>Приватная комната</h3>
            <span>
              {room.members.length}/{room.capacity}
            </span>
          </div>
          <div className="lux-room-code">
            <code>{room.code}</code>
            <button className="outline-btn" onClick={() => void copy()}>
              {copied ? 'Скопировано' : 'Копировать код'}
            </button>
          </div>
          <ul className="lux-seats">
            {room.members.map((m, i) => (
              <li key={i}>
                <b>
                  {m.name}
                  {m.me ? ' (ты)' : ''}
                </b>
                <small>{m.host ? 'Ведущий' : (presence(m) ?? 'Игрок')}</small>
              </li>
            ))}
          </ul>
          {isHost ? (
            <button
              className="primary-btn"
              disabled={busy || room.members.length < 2}
              onClick={() => void start()}
            >
              {match ? 'Новая партия' : 'Начать партию'}
            </button>
          ) : (
            <p className="muted">Ведущий запускает партию.</p>
          )}
          <button
            className="outline-btn"
            disabled={busy}
            onClick={() => setLeaveConfirm(true)}
          >
            Выйти из комнаты
          </button>
        </div>
      )}
      {match && (
        <div className="lux-table">
          <ul className="lux-seats" aria-label="Игроки">
            {match.seats.map((m, i) => (
              <li key={i} data-turn={active && i === match.turn}>
                <b>
                  {m.name}
                  {m.me ? ' (ты)' : ''}
                </b>
                <small>
                  {m.count} карт ·{' '}
                  {presence(m) ??
                    (i === match.turn && active
                      ? 'Ходит'
                      : i === match.winner
                        ? 'Победитель'
                        : 'За столом')}
                </small>
              </li>
            ))}
          </ul>
          <div className="lux-table-center">
            <div
              className="lux-play-card top"
              data-symbol={match.top.symbol ?? 'wild'}
              aria-label={`Верхняя карта: ${cardLabel(match.top)}`}
            >
              <CardFace card={match.top} />
            </div>
            <div>
              <span className="eyebrow">АКТИВНЫЙ СИМВОЛ</span>
              <p className="lux-symbol">{symbols[match.symbol].join(' ')}</p>
              {active && (
                <p className="muted">
                  Порядок {match.direction === 1 ? '↻' : '↺'}
                </p>
              )}
            </div>
          </div>
          <p className="lux-turn" role="status">
            {active
              ? myTurn
                ? 'Твой ход'
                : 'Ход соперника'
              : match.winner === match.mySeat
                ? 'Ты победил!'
                : `Победитель: ${match.seats[match.winner!].name}`}
          </p>
          {active && (
            <p className="muted">
              До конца хода: <b>{seconds} с</b>
              {match.lastAction === 'timeout'
                ? ' · Предыдущий ход пропущен по времени'
                : ''}
            </p>
          )}
          <div className="lux-card-hand lux-card-hand-fan" aria-label="Твои карты">
            {match.hand.map((c) => (
              <button
                className="lux-play-card"
                type="button"
                data-symbol={c.symbol ?? 'wild'}
                key={c.id}
                aria-label={cardLabel(c)}
                disabled={!canPlay || !allowed(c, match)}
                onClick={() =>
                  c.kind === 'wild'
                    ? setWild({
                        cardId: c.id,
                        matchId: match.id,
                        version: match.version,
                      })
                    : move(c.id)
                }
              >
                <CardFace card={c} />
              </button>
            ))}
          </div>
          {selectedWild && active && (
            <div className="lux-wild">
              <p>Выбери символ</p>
              {(Object.keys(symbols) as Symbol[]).map((s) => (
                <button
                  key={s}
                  className="outline-btn"
                  disabled={!canPlay}
                  onClick={() => move(selectedWild.cardId, s)}
                >
                  {symbols[s].join(' ')}
                </button>
              ))}
              <button className="outline-btn" onClick={() => setWild(null)}>
                Отмена
              </button>
            </div>
          )}
          {active && (
            <button
              className="outline-btn"
              disabled={!canPlay}
              onClick={() => move(null)}
            >
              Взять карту и передать ход
            </button>
          )}
        </div>
      )}
      {leaveConfirm && room && (
        <div className="glass-overlay" onClick={() => setLeaveConfirm(false)}>
          <div className="glass-modal room-leave-modal" role="dialog" aria-modal="true" aria-labelledby="lux-leave-title" onClick={(e) => e.stopPropagation()}>
            <span className="eyebrow">ПРИВАТНЫЙ СТОЛ</span>
            <h2 id="lux-leave-title">Выйти из комнаты?</h2>
            <p>Ты покинешь эту комнату. Если передумал, можно остаться за столом.</p>
            <div className="room-leave-actions">
              <button className="outline-btn" onClick={() => setLeaveConfirm(false)}>Остаться</button>
              <button className="primary-btn" disabled={busy} onClick={() => { setLeaveConfirm(false); void query('lux_card_leave', { membershipId: room.membershipId }) }}>Выйти</button>
            </div>
          </div>
        </div>
      )}
      {help && (
        <div className="glass-overlay" onClick={() => setHelp(false)}>
          <div
            className="glass-modal lux-card-rules"
            role="dialog"
            aria-modal="true"
            aria-label="Правила NEXORA CARDS"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="modal-close"
              aria-label="Закрыть правила"
              onClick={() => setHelp(false)}
            >
              ×
            </button>
            <h2>Правила NEXORA CARDS</h2>
            <ul>
              <li>
                Играют 2–4 человека. В начале у каждого 7 карт. Побеждает тот,
                кто первым сбросит все карты.
              </li>
              <li>
                Сыграй карту по совпадающему символу или числу. Если не играешь
                — возьми одну карту и передай ход.
              </li>
              <li>
                <b>‖ Пропуск:</b> следующий игрок не ходит. <b>↺ Разворот:</b>{' '}
                меняет порядок ходов; вдвоём работает как пропуск.
              </li>
              <li>
                <b>+2:</b> следующий берёт две карты и пропускает ход;
                складывать «+2» нельзя. <b>✦ Смена символа:</b> выбери любой из
                четырёх символов.
              </li>
              <li>
                На ход 30 секунд. По истечении времени сервер выдаёт карту и
                передаёт ход. Если связь пропала, место остаётся за тобой:
                первые 60 секунд показывается окно возврата, технического
                поражения нет.
              </li>
              <li>
                Можно закрыть экран и вернуться к партии. Покинуть комнату можно
                после её окончания. Ставок нет.
              </li>
            </ul>
          </div>
        </div>
      )}
    </section>
  )
}
