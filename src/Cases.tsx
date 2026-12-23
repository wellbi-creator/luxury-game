import { useEffect, useRef, useState } from 'react'
import { call, errorText, newRequestId, tg, type Case, type Cases, type Item, type State } from './api'
import { CaseArt, ItemArt, RARITY } from './art'
import { computeOpening, RARITIES, sha256Hex, type Rarity } from './fair'
import { Lux } from './icons'

type View = 'cases' | 'collection' | 'fair'
const VIEWS: [View, string][] = [['cases', 'Кейсы'], ['collection', 'Коллекция'], ['fair', 'Честность']]
const percent = (weight: number) => `${(weight / 100).toLocaleString('ru-RU')}%`

export function CasesScreen({ lux, onState, onBack }: { lux: number; onState: (s: State) => void; onBack: () => void }) {
  const [data, setData] = useState<Cases | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [view, setView] = useState<View>('cases')
  const [selected, setSelected] = useState<string | null>(null)

  const load = () => {
    setError(null)
    call('cases').then(setData, (e) => setError(errorText(e)))
  }
  useEffect(load, [])

  const box = data?.cases.find((c) => c.id === selected)

  return (
    <>
      <button className="back" onClick={onBack}>‹ Назад</button>
      <div className="segment glass" role="tablist">
        <i style={{ transform: `translateX(${VIEWS.findIndex(([v]) => v === view) * 100}%)` }} />
        {VIEWS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={view === id} onClick={() => setView(id)}>{label}</button>
        ))}
      </div>

      {error && <div className="card glass center"><p role="alert">{error}</p><button className="ghost" onClick={load}>Повторить</button></div>}
      {!data && !error && <div className="loader center-block" aria-label="Загрузка" />}

      {data && view === 'cases' && (
        <div className="grid2">
          {data.cases.map((c) => (
            <button key={c.id} className="case glass" onClick={() => setSelected(c.id)}>
              <CaseArt id={c.id} />
              <b>{c.name}</b>
              <span className="price">
                {c.price ? <><Lux size={14} />{c.price.toLocaleString('ru-RU')}</> : c.usedToday ? 'Открыт' : 'Бесплатно'}
              </span>
            </button>
          ))}
        </div>
      )}
      {data && view === 'collection' && <Collection data={data} />}
      {data && view === 'fair' && <Fair data={data} onData={setData} />}

      {data && box && (
        <CaseSheet box={box} data={data} lux={lux} onClose={() => setSelected(null)}
          onOpened={(next, state) => { setData(next); onState(state) }} />
      )}
    </>
  )
}

const ItemTile = ({ item, count, locked }: { item: Item; count?: number; locked?: boolean }) => (
  <div className={locked ? 'item locked' : 'item'} style={{ '--tint': RARITY[item.rarity].color } as React.CSSProperties}>
    <ItemArt shape={item.shape} rarity={item.rarity} size={50} />
    <span>{item.name}</span>
    <small style={{ color: RARITY[item.rarity].light }}>{RARITY[item.rarity].label}</small>
    {count && count > 1 ? <em>×{count}</em> : null}
  </div>
)

function Collection({ data }: { data: Cases }) {
  const have = data.items.filter((i) => data.owned[i.id]).length
  const sorted = [...data.items].sort((a, b) => RARITIES.indexOf(b.rarity) - RARITIES.indexOf(a.rarity))
  return (
    <>
      <div className="card glass">
        <div className="row"><b>Собрано {have} из {data.items.length}</b><span className="muted">открыто кейсов: {data.opened}</span></div>
        <div className="bar"><i style={{ width: `${(have / data.items.length) * 100}%` }} /></div>
      </div>
      <div className="grid3">
        {sorted.map((i) => <ItemTile key={i.id} item={i} count={data.owned[i.id]} locked={!data.owned[i.id]} />)}
      </div>
    </>
  )
}

function CaseSheet({ box, data, lux, onClose, onOpened }: {
  box: Case; data: Cases; lux: number; onClose: () => void; onOpened: (c: Cases, s: State) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [reel, setReel] = useState<{ strip: Item[]; next: Cases; state: State; id: number } | null>(null)
  const [done, setDone] = useState(false)
  // один и тот же id при повторе после сбоя связи — сервер не спишет LUX дважды
  const requestId = useRef<string | null>(null)
  const pool = data.items.filter((i) => i.set === box.set && (box.odds[i.rarity] ?? 0) > 0)
  const blocked = box.price === 0 ? box.usedToday : lux < box.price

  const open = async () => {
    setBusy(true)
    setError(null)
    setDone(false)
    requestId.current ??= newRequestId()
    try {
      const res = await call('open_case', { caseId: box.id, requestId: requestId.current })
      requestId.current = null
      const won = data.items.find((i) => i.id === res.opening.itemId)!
      const strip = Array.from({ length: 38 }, (_, n) => (n === 32 ? won : randomItem(box, pool)))
      setReel({ strip, next: res.cases, state: res.state, id: Date.now() })
      tg?.HapticFeedback?.impactOccurred?.('medium')
    } catch (e) {
      setError(errorText(e))
      setBusy(false)
    }
  }

  const finish = () => {
    if (!reel) return
    setDone(true)
    setBusy(false)
    onOpened(reel.next, reel.state)
    tg?.HapticFeedback?.notificationOccurred('success')
  }

  const won = reel?.strip[32]
  const spinning = reel !== null && !done

  return (
    <div className="veil" onClick={spinning ? undefined : onClose}>
      <div className="sheet glass" role="dialog" aria-modal="true" aria-label={`Кейс ${box.name}`} onClick={(e) => e.stopPropagation()}>
        {done && won ? (
          <div className="result" style={{ '--tint': RARITY[won.rarity].color } as React.CSSProperties}>
            <div className="halo"><ItemArt shape={won.shape} rarity={won.rarity} size={132} /></div>
            <small style={{ color: RARITY[won.rarity].light }}>{RARITY[won.rarity].label} · {won.kind}</small>
            <h2>{won.name}</h2>
            <p className="muted">Добавлено в коллекцию</p>
          </div>
        ) : reel ? (
          <Reel key={reel.id} strip={reel.strip} onEnd={finish} />
        ) : (
          <>
            <div className="center">
              <CaseArt id={box.id} size={150} />
              <h2>{box.name}</h2>
              <p className="muted">{box.description}</p>
            </div>
            <div className="chips">
              {RARITIES.filter((r) => box.odds[r]).map((r) => (
                <span key={r} style={{ '--tint': RARITY[r].color } as React.CSSProperties}>
                  {RARITY[r].label} <b>{percent(box.odds[r]!)}</b>
                </span>
              ))}
            </div>
            <div className="strip">{pool.map((i) => <ItemTile key={i.id} item={i} count={data.owned[i.id]} />)}</div>
          </>
        )}
        {error && <p className="demo" role="alert">{error}</p>}
        {!spinning && (
          <>
            <button className="gold" disabled={busy || blocked} onClick={open}>
              {box.price === 0
                ? box.usedToday ? 'Вернитесь завтра' : 'Открыть бесплатно'
                : lux < box.price ? `Не хватает ${(box.price - lux).toLocaleString('ru-RU')} LUX`
                : `${done ? 'Ещё раз' : 'Открыть'} за ${box.price.toLocaleString('ru-RU')} LUX`}
            </button>
            <button className="ghost" onClick={onClose}>Закрыть</button>
          </>
        )}
      </div>
    </div>
  )
}

// Предметы ленты выбираются с теми же шансами, что и настоящий результат.
function randomItem(box: Case, pool: Item[]) {
  let roll = Math.random() * 10000
  const rarity = RARITIES.find((r: Rarity) => (roll -= box.odds[r] ?? 0) < 0)
  const same = pool.filter((i) => i.rarity === rarity)
  return same[Math.floor(Math.random() * same.length)] ?? pool[0]
}

function Reel({ strip, onEnd }: { strip: Item[]; onEnd: () => void }) {
  const [go, setGo] = useState(false)
  const ended = useRef(false)
  const end = () => { if (!ended.current) { ended.current = true; onEnd() } }
  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const start = setTimeout(() => setGo(true), 60)
    const fallback = setTimeout(end, reduced ? 100 : 5200)
    return () => { clearTimeout(start); clearTimeout(fallback) }
  }, [])
  return (
    <div className="reel-box">
      <p className="muted center">Открываем…</p>
      <div className="reel">
        <div className="track" onTransitionEnd={(e) => { if (e.propertyName === 'transform') end() }}
          style={{ transform: go ? 'translateX(calc(50% - 3246px))' : 'translateX(0)' }}>
          {strip.map((item, i) => <ItemTile key={i} item={item} />)}
        </div>
      </div>
      <button className="ghost" onClick={end}>Пропустить</button>
    </div>
  )
}

function Fair({ data, onData }: { data: Cases; onData: (c: Cases) => void }) {
  const { fair } = data
  const [seed, setSeed] = useState(fair.clientSeed)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [check, setCheck] = useState<{ hash: boolean; ok: number; total: number } | null>(null)

  useEffect(() => {
    const r = fair.revealed
    if (!r) return
    void (async () => {
      let ok = 0
      for (const o of r.openings) {
        const c = await computeOpening(r.serverSeed, r.clientSeed, o.nonce, o.odds, o.pool)
        if (c.roll === o.roll && c.itemId === o.itemId) ok++
      }
      setCheck({ hash: (await sha256Hex(r.serverSeed)) === r.serverSeedHash, ok, total: r.openings.length })
    })()
  }, [fair.revealed])

  const rotate = async () => {
    setBusy(true)
    setError(null)
    try {
      onData(await call('rotate_seed', { clientSeed: seed.trim() || 'luxury' }))
    } catch (e) {
      setError(errorText(e))
    }
    setBusy(false)
  }

  return (
    <>
      <div className="card glass">
        <h2>Как это проверить</h2>
        <p className="muted">Результат считается из секрета сервера, вашей фразы и номера открытия. Отпечаток секрета виден заранее, поэтому подменить его нельзя. Смените секрет — прежний раскроется, и приложение пересчитает ваши открытия.</p>
        <label>Отпечаток секрета (SHA-256)<code>{fair.serverSeedHash}</code></label>
        <label>Номер следующего открытия<code>{fair.nonce}</code></label>
        <label>Ваша фраза<input value={seed} maxLength={64} onChange={(e) => setSeed(e.target.value)} /></label>
        {error && <p className="demo" role="alert">{error}</p>}
        <button className="gold" disabled={busy} onClick={rotate}>Раскрыть и сменить секрет</button>
      </div>
      {fair.revealed && (
        <div className="card glass">
          <h2>Раскрытый секрет</h2>
          <code>{fair.revealed.serverSeed}</code>
          {check && (
            <>
              <div className="row"><span>Отпечаток</span><b>{check.hash ? 'совпадает ✓' : 'НЕ совпадает'}</b></div>
              <div className="row"><span>Открытия</span><b>{check.total ? `${check.ok} из ${check.total} совпали` : 'не было'}</b></div>
            </>
          )}
        </div>
      )}
    </>
  )
}
