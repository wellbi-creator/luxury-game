import { useCallback, useEffect, useRef, useState } from 'react'
import { call, errorText, isDemo, tg, type State } from './api'
import { CaseArt } from './art'
import { CasesScreen } from './Cases'
import { Daily } from './Daily'
import { Icon, Lux, type IconName } from './icons'

type Tab = 'home' | 'modes' | 'tasks' | 'rating' | 'profile' | 'cases'

const TABS: [Tab, string, IconName][] = [
  ['home', 'Главная', 'home'], ['modes', 'Режимы', 'modes'], ['tasks', 'Задания', 'tasks'],
  ['rating', 'Рейтинг', 'rating'], ['profile', 'Профиль', 'profile'],
]

const REASONS: Record<string, string> = { daily_login: 'Ежедневная награда', level_up: 'Новый уровень', case_open: 'Открытие кейса' }

const MODES: [string, string, number][] = [
  ['Рулетка, монетка, множитель, угадай карту', 'Быстрые мини-игры', 5],
  ['Дурак, LUX CARDS, блэкджек', 'Карточные игры и комнаты', 6],
]

export function App() {
  const [state, setState] = useState<State | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('home')
  const [busy, setBusy] = useState(false)
  const [modal, setModal] = useState(false)
  const offered = useRef('')

  const run = useCallback(async (action: 'state' | 'claim_daily') => {
    setBusy(true)
    setError(null)
    try {
      const next = await call(action)
      setState(next)
      // окно награды показываем один раз за игровой день
      if (action === 'state' && !next.daily.claimedToday && offered.current !== next.daily.resetsAt) {
        offered.current = next.daily.resetsAt
        setModal(true)
      }
      if (next.claimed) tg?.HapticFeedback?.notificationOccurred('success')
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    tg?.ready()
    tg?.expand()
    tg?.setHeaderColor?.('#0b0b0d')
    tg?.setBackgroundColor?.('#0b0b0d')
    void run('state')
    // при возврате в приложение обновляем данные: мог начаться новый игровой день
    const onVisible = () => { if (!document.hidden) void run('state') }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [run])

  const go = (next: Tab) => {
    setTab(next)
    window.scrollTo(0, 0)
    tg?.HapticFeedback?.selectionChanged()
  }

  if (!state) {
    return (
      <main className="splash">
        <Backdrop />
        <h1 className="logo">LUXURY</h1>
        {error ? (
          <>
            <p role="alert">{error}</p>
            <button className="gold" disabled={busy} onClick={() => run('state')}>Повторить</button>
          </>
        ) : <div className="loader" aria-label="Загрузка" />}
      </main>
    )
  }

  const { player, daily, history } = state
  const claim = () => run('claim_daily')
  // кейсы открываются из «Режимов», поэтому подсвечиваем их
  const navIndex = TABS.findIndex(([id]) => id === (tab === 'cases' ? 'modes' : tab))
  const avatar = player.photoUrl
    ? <img className="avatar" src={player.photoUrl} alt="" />
    : <div className="avatar">{player.firstName.slice(0, 1)}</div>

  return (
    <>
      <Backdrop />
      <main>
        {isDemo && <p className="demo">Демо: 2000 LUX для пробы, данные не сохраняются</p>}
        {error && <p className="demo" role="alert">{error}</p>}
        <header>
          {avatar}
          <div className="who">
            <b>{player.firstName}</b>
            <span className="muted">{player.publicId}</span>
          </div>
          <div className="balance glass"><Lux /><b>{player.lux.toLocaleString('ru-RU')}</b></div>
        </header>

        {tab === 'home' && (
          <>
            <section className="card glass hero">
              <div className="row"><h2>Уровень {player.level}</h2><span className="muted">{player.xp} / {player.xpNext} XP</span></div>
              <div className="bar"><i style={{ width: `${Math.min(100, (player.xp / player.xpNext) * 100)}%` }} /></div>
              <div className="row"><span className="muted">Рейтинг</span><b>{player.rating}</b></div>
            </section>
            <section className="card glass">
              <h2>Ежедневная награда</h2>
              <Daily daily={daily} busy={busy} onClaim={claim} />
            </section>
            <CasesBanner onClick={() => go('cases')} />
            <section>
              <h2>Скоро</h2>
              {MODES.map(([title, sub, stage]) => <Soon key={title} title={title} sub={sub} stage={stage} />)}
            </section>
          </>
        )}
        {tab === 'cases' && <CasesScreen lux={player.lux} onState={setState} onBack={() => go('home')} />}
        {tab === 'modes' && <section><h2>Режимы</h2><CasesBanner onClick={() => go('cases')} />{MODES.map(([title, sub, stage]) => <Soon key={title} title={title} sub={sub} stage={stage} />)}</section>}
        {tab === 'tasks' && <section><h2>Задания</h2><Soon title="Задания и достижения" sub="Ежедневные, еженедельные и особые" stage={7} /></section>}
        {tab === 'rating' && <section><h2>Рейтинг</h2><Soon title="Таблицы лидеров" sub={`Ваш стартовый рейтинг: ${player.rating}`} stage={8} /></section>}
        {tab === 'profile' && (
          <>
            <section className="card glass">
              <h2>LUXURY ID</h2>
              <div className="row"><span className="muted">Номер</span><b>{player.publicId}</b></div>
              {player.username && <div className="row"><span className="muted">Telegram</span><b>@{player.username}</b></div>}
              <div className="row"><span className="muted">Уровень</span><b>{player.level}</b></div>
              <div className="row"><span className="muted">В игре с</span><b>{new Date(player.createdAt).toLocaleDateString('ru-RU')}</b></div>
            </section>
            <section className="card glass">
              <h2>История LUX</h2>
              {history.length === 0 && <p className="muted">Пока нет операций. Заберите награду на главной.</p>}
              {history.map((h, i) => (
                <div className="row" key={i}>
                  <span>{REASONS[h.reason] ?? h.reason}<small className="muted">{new Date(h.at).toLocaleString('ru-RU')}</small></span>
                  <b className="plus">{h.amount > 0 ? '+' : ''}{h.amount}</b>
                </div>
              ))}
            </section>
          </>
        )}
      </main>

      <nav className="glass">
        <i style={{ transform: `translateX(${navIndex * 100}%)` }} />
        {TABS.map(([id, label, icon], i) => (
          <button key={id} className={i === navIndex ? 'on' : ''} aria-current={i === navIndex ? 'page' : undefined}
            onClick={() => go(id)}>
            <Icon name={icon} />{label}
          </button>
        ))}
      </nav>

      {modal && (
        <div className="veil" onClick={() => setModal(false)}>
          <div className="modal card glass" role="dialog" aria-modal="true" aria-label="Ежедневная награда" onClick={(e) => e.stopPropagation()}>
            <h2>Ежедневная награда</h2>
            <Daily daily={daily} busy={busy} onClaim={claim} />
            <button className="ghost" onClick={() => setModal(false)}>{daily.claimedToday ? 'Отлично' : 'Позже'}</button>
          </div>
        </div>
      )}
    </>
  )
}

const Soon = ({ title, sub, stage }: { title: string; sub: string; stage: number }) => (
  <div className="card glass soon">
    <div><b>{title}</b><span className="muted">{sub}</span></div>
    <em>этап {stage}</em>
  </div>
)

const Backdrop = () => <div className="backdrop" aria-hidden="true"><i /><i /><i /></div>

const CasesBanner = ({ onClick }: { onClick: () => void }) => (
  <button className="banner glass" onClick={onClick}>
    <div><b>Кейсы</b><span className="muted">31 коллекционный предмет</span><em>Открыть</em></div>
    <CaseArt id="legendary" size={118} />
  </button>
)
