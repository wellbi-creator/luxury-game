import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { isDemo, request } from './api'
import { errorText } from './game-api'
import { Icon } from './icons'
type Card = {
  id: string
  suit: 'clubs' | 'diamonds' | 'hearts' | 'spades'
  rank: number
}
type Variant = 'throw-in' | 'transfer'
type Move = 'attack' | 'throw' | 'defend' | 'transfer' | 'take' | 'finish'
type Match = {
  id: string
  version: number
  loser: number | null
  variant: Variant
  limit: number
  trumpCard: Card | null
  mySeat: number
  hand: Card[]
  trump: Card['suit']
  attacker: number
  defender: number
  table: { attack: Card; defense: Card | null }[]
  deckCount: number
  seats: { name: string; count: number; me: boolean }[]
}
type Data = {
  room: null | {
    code: string
    membershipId: string
    capacity: number
    members: { name: string; me: boolean; host: boolean }[]
    match: Match | null
  }
}
const suits = {
  clubs: ['♣', 'Трефы'],
  diamonds: ['♦', 'Бубны'],
  hearts: ['♥', 'Червы'],
  spades: ['♠', 'Пики'],
} as const
const rank = (n: number) =>
  n <= 10
    ? String(n)
    : ({ 11: 'В', 12: 'Д', 13: 'К', 14: 'Т' } as Record<number, string>)[n]
const label = (c: Card) => `${rank(c.rank)} ${suits[c.suit][0]}`
export function Durak({ onBack }: { onBack: () => void }) {
  const [data, setData] = useState<Data | null>(null),
    [code, setCode] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [help, setHelp] = useState(false),
    [variant, setVariant] = useState<Variant>('throw-in'),
    [transferring, setTransferring] = useState(false),
    [leaveConfirm, setLeaveConfirm] = useState(false)
  const mounted = useRef(false),
    flight = useRef<Promise<void> | null>(null),
    command = useRef(false),
    started = useRef<{ key: string; id: string } | null>(null)
  const call = useCallback(
    async (action: string, args: Record<string, unknown> = {}) => {
      if (isDemo || command.current) return
      const background = action === 'durak_lobby'
      if (background && flight.current) return
      if (!background) {
        command.current = true
        setBusy(true)
        setError('')
      }
      try {
        if (flight.current) await flight.current
        const work = (async () => {
          try {
            const result = await request<Data>(action, args)
            if (mounted.current) setData(result)
          } catch (e) {
            if (mounted.current) setError(errorText(e))
          }
        })()
        flight.current = work
        await work
      } finally {
        if (!background) {
          command.current = false
          if (mounted.current) setBusy(false)
        }
        if (flight.current) flight.current = null
      }
    },
    [],
  )
  useEffect(() => {
    mounted.current = true
    void call('durak_lobby')
    const id = setInterval(() => void call('durak_lobby'), 2000)
    return () => {
      mounted.current = false
      clearInterval(id)
    }
  }, [call])
  const room = data?.room,
    m = room?.match,
    seat = m?.mySeat,
    attacker = m?.attacker === seat,
    defender = m?.defender === seat,
    uncovered = m?.table.filter((x) => !x.defense).length ?? 0
  const join = (e: FormEvent) => {
    e.preventDefault()
    void call('durak_join', {
      code: code.trim().toUpperCase().replace(/[\s-]/g, ''),
    })
  }
  const start = () => {
    if (!room) return
    const key = `${room.membershipId}:${m?.id ?? ''}:${variant}`
    if (started.current?.key !== key)
      started.current = { key, id: crypto.randomUUID() }
    void call('durak_start', {
      membershipId: room.membershipId,
      requestId: started.current.id,
      variant,
    })
  }
  const move = (move: Move, cardId: string | null = null) => {
    if (!m) return
    void call('durak_move', {
      matchId: m.id,
      version: m.version,
      move,
      cardId,
    })
  }
  useEffect(() => setTransferring(false), [m?.id, m?.version])
  const target = m?.table.find((p) => !p.defense)?.attack
  const transferTarget =
    m &&
    Array.from(
      { length: m.seats.length - 1 },
      (_, i) => (m.defender + i + 1) % m.seats.length,
    ).find((i) => m.seats[i].count > 0)
  const canTransfer =
    !!m &&
    defender &&
    m.variant === 'transfer' &&
    uncovered > 0 &&
    uncovered === m.table.length &&
    transferTarget != null &&
    m.table.length < Math.min(6, m.seats[transferTarget].count) &&
    m.hand.some((c) => m.table.every((p) => p.attack.rank === c.rank))
  const play = (c: Card): Move | null => {
    if (!m || busy || m.loser !== null) return null
    if (defender && target) {
      if (transferring)
        return canTransfer && m.table.every((p) => p.attack.rank === c.rank)
          ? 'transfer'
          : null
      return (c.suit === target.suit && c.rank > target.rank) ||
        (c.suit === m.trump && target.suit !== m.trump)
        ? 'defend'
        : null
    }
    if (defender || m.table.length >= m.limit) return null
    if (!m.table.length) return attacker ? 'attack' : null
    return m.table.some(
      (p) => p.attack.rank === c.rank || p.defense?.rank === c.rank,
    )
      ? 'throw'
      : null
  }
  const host = room?.members.some((x) => x.me && x.host)
  const variantPicker = (
    <label className="durak-variant">
      Правила стола
      <select
        value={variant}
        onChange={(e) => setVariant(e.target.value as Variant)}
      >
        <option value="throw-in">Подкидной</option>
        <option value="transfer">Переводной</option>
      </select>
    </label>
  )
  return (
    <section className="lux-cards-view durak-view">
      <div className="screen-heading">
        <button
          className="back-btn"
          aria-label="Назад к картам"
          onClick={onBack}
        >
          <Icon name="back" />
        </button>
        <div>
          <span className="eyebrow">LUXURY · CLASSIC TABLE</span>
          <h2>Дурак</h2>
        </div>
        <button
          className="back-btn help-btn"
          aria-label="Правила Дурака"
          onClick={() => setHelp(true)}
        >
          ?
        </button>
      </div>
      {error && (
        <div className="inline-error" role="alert">
          {error}
        </div>
      )}
      {isDemo && (
        <div className="section-intro">
          <span className="eyebrow">ПОДКИДНОЙ И ПЕРЕВОДНОЙ · 2–5 ИГРОКОВ</span>
          <h3>
            Шесть карт.
            <br />
            <em>Без лишнего.</em>
          </h3>
          <p>Создай комнату в Telegram и пригласи друзей по коду.</p>
        </div>
      )}
      {!isDemo && !room && (
        <>
          <div className="section-intro">
            <span className="eyebrow">
              ПОДКИДНОЙ И ПЕРЕВОДНОЙ · 2–5 ИГРОКОВ
            </span>
            <h3>
              Шесть карт.
              <br />
              <em>Без лишнего.</em>
            </h3>
            <p>
              Создай комнату и передай друзьям код. Обычная партия не списывает
              LUX.
            </p>
          </div>
          <div className="lux-room-panel">
            <button
              className="primary-btn"
              disabled={busy}
              onClick={() => void call('durak_create')}
            >
              Создать комнату
            </button>
            <form className="lux-join-form" onSubmit={join}>
              <label htmlFor="durak-code">Код комнаты</label>
              <input
                id="durak-code"
                value={code}
                maxLength={24}
                onChange={(e) => setCode(e.target.value)}
                placeholder="12 знаков"
              />
              <button
                className="outline-btn"
                type="submit"
                disabled={
                  busy || !/^[0-9a-f]{12}$/i.test(code.replace(/[\s-]/g, ''))
                }
              >
                Войти по коду
              </button>
            </form>
          </div>
        </>
      )}
      {room && !m && (
        <div className="lux-room-panel">
          <div className="row-title">
            <h3>Комната</h3>
            <span>
              {room.members.length}/{room.capacity}
            </span>
          </div>
          <div className="lux-room-code">
            <code>{room.code}</code>
            <button
              className="outline-btn"
              onClick={() =>
                void navigator.clipboard
                  .writeText(room.code)
                  .catch(() =>
                    setError('Не удалось скопировать. Выдели код вручную.'),
                  )
              }
            >
              Копировать
            </button>
          </div>
          <ul className="lux-seats">
            {room.members.map((x, i) => (
              <li key={i}>
                <b>
                  {x.name}
                  {x.me ? ' (ты)' : ''}
                </b>
                <small>{x.host ? 'Ведущий' : 'Игрок'}</small>
              </li>
            ))}
          </ul>
          {host ? (
            <>
              {variantPicker}
              <button
                className="primary-btn"
                disabled={busy || room.members.length < 2}
                onClick={start}
              >
                Начать партию
              </button>
            </>
          ) : (
            <p className="muted">Ждём ведущего · нужно 2–5 игроков</p>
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
      {m && (
        <div className="lux-table">
          <div className="row-title">
            <span>
              Козырь {m.trumpCard ? label(m.trumpCard) : suits[m.trump][0]}
            </span>
            <span>Колода {m.deckCount}</span>
          </div>
          <span className="eyebrow">
            {m.variant === 'transfer' ? 'ПЕРЕВОДНОЙ' : 'ПОДКИДНОЙ'}
          </span>
          <ul className="lux-seats">
            {m.seats.map((x, i) => (
              <li key={i} data-turn={i === m.attacker || i === m.defender}>
                <b>
                  {x.name}
                  {x.me ? ' (ты)' : ''}
                </b>
                <small>
                  {x.count} карт ·{' '}
                  {m.loser !== null
                    ? m.loser === i
                      ? 'Дурак'
                      : m.loser === -1
                        ? 'Ничья'
                        : 'Победа'
                    : i === m.attacker
                      ? 'Атакует'
                      : i === m.defender
                        ? 'Защищается'
                        : 'За столом'}
                </small>
              </li>
            ))}
          </ul>
          <p className="lux-turn" role="status">
            {m.loser !== null
              ? m.loser === -1
                ? 'Ничья: никто не остался с картами'
                : m.loser === m.mySeat
                  ? 'Ты остался с картами'
                  : `Ты вышел из игры. Дурак: ${m.seats[m.loser]?.name}`
              : attacker
                ? 'Твоя атака'
                : defender
                  ? target
                    ? `Твоя защита · отбей ${label(target)}`
                    : 'Ты отбился · жди отбоя или подкидывания'
                  : m.hand.length === 0
                    ? 'Ты вышел из игры без карт'
                    : 'Можно подкинуть карту подходящего достоинства'}
          </p>
          <div className="durak-table-cards" aria-label="Карты на столе">
            {m.table.length ? (
              m.table.map((p, i) => (
                <div className="durak-pair" key={i}>
                  <span className="durak-face" data-suit={p.attack.suit}>
                    {label(p.attack)}
                  </span>
                  {p.defense && (
                    <span
                      className="durak-face defense"
                      data-suit={p.defense.suit}
                    >
                      {label(p.defense)}
                    </span>
                  )}
                </div>
              ))
            ) : (
              <p className="muted">Стол свободен</p>
            )}
          </div>
          {m.loser === null && attacker && (
            <div className="durak-actions">
              <button
                className="outline-btn"
                disabled={busy || !m.table.length || uncovered > 0}
                onClick={() => move('finish')}
              >
                Отбой
              </button>
            </div>
          )}
          {m.loser === null && defender && uncovered > 0 && (
            <button
              className="outline-btn"
              disabled={busy}
              onClick={() => move('take')}
            >
              Взять карты
            </button>
          )}
          {canTransfer && (
            <button
              className="outline-btn"
              disabled={busy}
              aria-pressed={transferring}
              onClick={() => setTransferring((v) => !v)}
            >
              {transferring ? 'Отменить перевод' : 'Перевести'}
            </button>
          )}
          {m.loser === null ? (
            <div className="lux-card-hand durak-hand" aria-label="Твои карты">
              {m.hand.map((c) => {
                const next = play(c)
                return (
                  <button
                    key={c.id}
                    className="lux-play-card"
                    data-symbol={
                      c.suit === 'clubs'
                        ? 'sun'
                        : c.suit === 'diamonds'
                          ? 'gem'
                          : c.suit === 'hearts'
                            ? 'moon'
                            : 'crown'
                    }
                    disabled={!next}
                    aria-label={label(c)}
                    onClick={() => next && move(next, c.id)}
                  >
                    <span className="lux-card-mark">{rank(c.rank)}</span>
                    <span className="lux-card-label">{suits[c.suit][0]}</span>
                  </button>
                )
              })}
            </div>
          ) : (
            <div className="lux-room-panel">
              {host && (
                <>
                  {variantPicker}
                  <button
                    type="button"
                    className="primary-btn"
                    disabled={busy || room.members.length < 2}
                    onClick={start}
                  >
                    Сыграть ещё
                  </button>
                </>
              )}
              <button
                type="button"
                className="outline-btn"
                disabled={busy}
                onClick={() => setLeaveConfirm(true)}
              >
                Выйти из комнаты
              </button>
            </div>
          )}

          <p className="muted">
            Подкидывай по достоинству. Бей старшей той же масти или козырем,
            если карта не козырная.
          </p>
        </div>
      )}
      {leaveConfirm && room && (
        <div className="glass-overlay" onClick={() => setLeaveConfirm(false)}>
          <div className="glass-modal room-leave-modal" role="dialog" aria-modal="true" aria-labelledby="durak-leave-title" onClick={(e) => e.stopPropagation()}>
            <span className="eyebrow">ПРИВАТНЫЙ СТОЛ</span>
            <h2 id="durak-leave-title">Выйти из комнаты?</h2>
            <p>Ты покинешь эту комнату. Если передумал, можно остаться за столом.</p>
            <div className="room-leave-actions">
              <button className="outline-btn" onClick={() => setLeaveConfirm(false)}>Остаться</button>
              <button className="primary-btn" disabled={busy} onClick={() => { setLeaveConfirm(false); void call('durak_leave', { membershipId: room.membershipId }) }}>Выйти</button>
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
            aria-label="Правила Дурака"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="modal-close"
              aria-label="Закрыть правила"
              onClick={() => setHelp(false)}
            >
              ×
            </button>
            <h2>Правила Дурака</h2>
            <ul>
              <li>
                2–5 игроков получают по 6 карт. Остаток — колода добора;
                последняя открытая карта задаёт козырь.
              </li>
              <li>
                Атакуй картой. Защитник бьёт старшей картой той же масти или
                козырем.
              </li>
              <li>
                Любой игрок, кроме защитника, может подкинуть карту того же
                достоинства, что уже есть на столе. Лимит — 6 карт, но не
                больше, чем у защитника было в начале атаки.
              </li>
              <li>
                Защитник может взять все карты. Если отбился, атакующий
                завершает атаку; затем игроки добирают до шести, начиная с
                атакующего.
              </li>
              <li>
                После исчерпания колоды игроки без карт выходят из игры.
                Последний с картами — дурак.
              </li>
              <li>
                В переводном режиме до первого отбивания защитник может
                перевести атаку следующему игроку картой того же достоинства,
                если у него достаточно карт для защиты.
              </li>
              <li>
                Таймера нет. Если закрыть приложение, можно вернуться к той же
                партии.
              </li>
            </ul>
          </div>
        </div>
      )}
    </section>
  )
}
