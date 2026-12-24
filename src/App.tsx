import { useCallback, useEffect, useState } from 'react'
import { call, isDemo, tg, type State } from './api'
import { Daily } from './Daily'
import { Icon, Lux } from './icons'
import { Game } from './Game'
import { errorText } from './game-api'
import { taskApi, type Task } from './task-api'
import { gameApi, type Inventory } from './game-api'
import { Art, rarityColors } from './Art'
import { FriendsPanel } from './Friends'
import { LuxCardsAlbum } from './LuxCardsAlbum'
import './styles.css'
type Tab = 'home' | 'modes' | 'cards' | 'tasks' | 'rating' | 'profile'
const TABS: [Tab, string, 'home' | 'modes' | 'cards' | 'tasks' | 'rating' | 'profile'][] =
  [
    ['home', 'Главная', 'home'],
    ['modes', 'Режимы', 'modes'],
    ['cards', 'Карты', 'cards'],
    ['tasks', 'Задания', 'tasks'],
    ['rating', 'Рейтинг', 'rating'],
    ['profile', 'Профиль', 'profile'],
  ]
const reasons: Record<string, string> = {
  daily_login: 'Ежедневная награда',
  level_up: 'Новый уровень',
  wheel: 'Колесо удачи',
}
export function TaskPanel({
  tasks,
  error,
  busy,
  onClaim,
}: {
  tasks: Task[] | null
  error: string
  busy: string | null
  onClaim: (task: Task) => void
}) {
  if (isDemo)
    return (
      <section className="tasks-view">
        <div className="tasks-hero">
          <span className="coming-art">✦</span>
          <span className="eyebrow">QUESTS · SERVER MODE</span>
          <h2>
            Задания, которые
            <br />
            <em>двигают игру.</em>
          </h2>
          <p>
            Открой LUXURY из Telegram — прогресс считается только по
            подтверждённым сервером действиям.
          </p>
          <button className="outline-btn" disabled>
            Открой в Telegram
          </button>
        </div>
      </section>
    )
  return (
    <section className="tasks-view">
      <div className="tasks-heading">
        <div>
          <span className="eyebrow">QUESTS · LUXURY</span>
          <h2>Твои задания</h2>
          <p>
            Дневные вехи по кейсам и мини-играм. Бесплатное колесо — семь дней.
            Прогресс считает сервер.
          </p>
        </div>
        <span className="task-reset">
          СБРОС
          <br />
          ПО СЕРВЕРУ
        </span>
      </div>
      {error && (
        <div className="inline-error" role="alert">
          {error}
        </div>
      )}
      <div className="task-list">
        {tasks ? (
          tasks.map((t) => (
            <article
              className={`task-card ${t.claimed ? 'claimed' : ''}`}
              key={t.id}
            >
              <div className="task-icon">
                {t.claimed
                  ? '✓'
                  : t.id === 'daily-login'
                    ? '◒'
                    : t.id === 'mini-three'
                      ? '✦'
                      : '◆'}
              </div>
              <div className="task-main">
                <span className="eyebrow">
                  {t.kind.toUpperCase()} · {t.progress}/{t.target}
                </span>
                <h3>{t.title}</h3>
                <p>{t.description}</p>
                <div className="task-progress">
                  <i
                    style={{
                      width: `${Math.min(100, (t.progress / t.target) * 100)}%`,
                    }}
                  />
                </div>
              </div>
              <div className="task-reward">
                <b>+{t.rewardLux}</b>
                <span>LUX</span>
                <small>+{t.rewardXp} XP</small>
                {t.claimed ? (
                  <strong>ПОЛУЧЕНО</strong>
                ) : (
                  <button
                    disabled={!t.available || busy === t.id}
                    onClick={() => onClaim(t)}
                  >
                    {busy === t.id
                      ? '…'
                      : t.available
                        ? 'Забрать'
                        : 'В процессе'}
                  </button>
                )}
              </div>
            </article>
          ))
        ) : (
          <div className="tasks-loading">
            <div className="loader" />
          </div>
        )}
      </div>
    </section>
  )
}
function ProfileCollection({
  inventory,
  loading,
  onOpen,
}: {
  inventory: Inventory | null
  loading: boolean
  onOpen: () => void
}) {
  if (loading)
    return (
      <div className="profile-collection-loading">
        <div className="loader" />
      </div>
    )
  if (!inventory)
    return (
      <div className="profile-collection-empty">
        <Art kind="gem" />
        <b>Коллекция ждёт тебя</b>
        <span>Открой первый кейс в игровом зале.</span>
        <button className="outline-btn" onClick={onOpen}>
          В игровой зал ↗
        </button>
      </div>
    )
  return (
    <div className="profile-collection-grid">
      {inventory.inventory.slice(0, 6).map((x) => {
        const item = inventory.items.find((i) => i.id === x.itemId)
        return item ? (
          <div className="profile-item" key={x.id}>
            <Art kind={item.shape} color={rarityColors[x.rarity]} />
            <span>{item.name}</span>
            <small>
              {x.rarity.toUpperCase()} · LVL {x.level}
            </small>
          </div>
        ) : null
      })}
      {!inventory.inventory.length && (
        <div className="profile-collection-empty">
          <Art kind="gem" />
          <b>Коллекция ждёт тебя</b>
          <span>Открой первый кейс в игровом зале.</span>
        </div>
      )}
    </div>
  )
}

export function App() {
  const [state, setState] = useState<State | null>(null),
    [error, setError] = useState<string | null>(null),
    [tab, setTab] = useState<Tab>('home'),
    [busy, setBusy] = useState(false),
    [modal, setModal] = useState(false),
    [wheelPrompt, setWheelPrompt] = useState(false),
    [tasks, setTasks] = useState<Task[] | null>(null),
    [taskError, setTaskError] = useState(''),
    [taskBusy, setTaskBusy] = useState<string | null>(null),
    [profileSection, setProfileSection] = useState<'history' | 'collection' | 'friends'>(
      'history',
    ),
    [inventory, setInventory] = useState<Inventory | null>(null),
    [inventoryLoading, setInventoryLoading] = useState(false)
  const run = useCallback(async (action: 'state' | 'claim_daily') => {
    setBusy(true)
    setError(null)
    try {
      const next = await call(action)
      setState(next)
      if (action === 'state' && !next.daily.claimedToday) setModal(true)
      if (next.claimed) {
        tg?.HapticFeedback?.notificationOccurred('success')
        setModal(false)
        setWheelPrompt(true)
      }
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }, [])
  useEffect(() => {
    tg?.ready()
    tg?.expand()
    tg?.setHeaderColor?.('#101012')
    tg?.setBackgroundColor?.('#0b0b0d')
    void run('state')
    const onVisible = () => {
      if (!document.hidden) void run('state')
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [run])
  const updateState = useCallback((s: State) => {
    setState(s)
  }, [])
  const loadTasks = useCallback(async () => {
    if (isDemo) return
    setTaskError('')
    try {
      setTasks((await taskApi.list()).tasks)
    } catch (e) {
      setTaskError(errorText(e))
    }
  }, [])
  const claimTask = useCallback(
    async (task: Task) => {
      if (isDemo || taskBusy) return
      setTaskBusy(task.id)
      setTaskError('')
      try {
        const next = await taskApi.claim(task.id)
        setTasks(next.tasks)
        setState(next.state)
        tg?.HapticFeedback?.notificationOccurred('success')
      } catch (e) {
        setTaskError(errorText(e))
        void loadTasks()
      } finally {
        setTaskBusy(null)
      }
    },
    [loadTasks, taskBusy],
  )
  useEffect(() => {
    if (tab === 'tasks' && !isDemo) void loadTasks()
  }, [tab, loadTasks])
  useEffect(() => {
    if (
      tab !== 'profile' ||
      profileSection !== 'collection' ||
      isDemo ||
      inventory
    )
      return
    setInventoryLoading(true)
    void gameApi
      .inventory()
      .then(setInventory)
      .catch(() => setInventory(null))
      .finally(() => setInventoryLoading(false))
  }, [tab, profileSection, inventory])
  useEffect(() => {
    const back = () => setTab('home')
    if (tab === 'home') tg?.BackButton?.hide()
    else tg?.BackButton?.show()
    tg?.BackButton?.onClick(back)
    return () => {
      tg?.BackButton?.offClick(back)
      tg?.BackButton?.hide()
    }
  }, [tab])
  if (!state)
    return (
      <main className="splash">
        <div className="splash-logo">L</div>
        <h1 className="logo">LUXURY</h1>
        {error ? (
          <>
            <p role="alert">{error}</p>
            <button
              className="primary-btn"
              disabled={busy}
              onClick={() => void run('state')}
            >
              Повторить
            </button>
          </>
        ) : (
          <div className="loader" aria-label="Загрузка" />
        )}
      </main>
    )
  const { player, daily, history } = state,
    avatar = player.photoUrl ? (
      <img className="avatar" src={player.photoUrl} alt="" />
    ) : (
      <div className="avatar">{player.firstName.slice(0, 1)}</div>
    )
  const go = (t: Tab) => {
    setTab(t)
    tg?.HapticFeedback?.selectionChanged()
  }
  return (
    <>
      <main className="app-shell">
        {isDemo && (
          <div className="demo">
            <span />
            Демо-просмотр · игровой сервер доступен в Telegram
          </div>
        )}
        {error && (
          <div className="inline-error" role="alert">
            {error}
          </div>
        )}
        {tab === 'modes' ? (
          <Game onBack={() => go('home')} onState={updateState} />
        ) : tab === 'cards' ? (
          <LuxCardsAlbum onBack={() => go('home')} />
        ) : (
          <>
            <header className="topbar">
              {avatar}
              <div className="who">
                <b>{player.firstName}</b>
                <span>{player.publicId}</span>
              </div>
              <button className="balance-pill" onClick={() => go('profile')}>
                <Lux />
                <b>{player.lux.toLocaleString('ru-RU')}</b>
                <i>↗</i>
              </button>
            </header>
            {tab === 'home' && (
              <div className="home-view">
                <div className="home-kicker">
                  <span>
                    {new Date()
                      .toLocaleDateString('ru-RU', {
                        weekday: 'long',
                        day: 'numeric',
                        month: 'long',
                      })
                      .toUpperCase()}
                  </span>
                  <span className="online-pill">
                    <i /> ONLINE
                  </span>
                </div>
                <section className="home-hero">
                  <div className="home-hero-copy">
                    <span className="eyebrow">ТВОЯ ИГРА · ТВОИ ПРАВИЛА</span>
                    <h1>
                      Добро пожаловать
                      <br />в <em>LUXURY</em>
                    </h1>
                    <p>Место, где коллекция становится историей.</p>
                    <button className="hero-cta" onClick={() => go('modes')}>
                      В игровой зал <b>↗</b>
                    </button>
                  </div>
                  <div className="hero-art">
                    <div className="hero-disc">
                      <div className="hero-diamond">L</div>
                    </div>
                    <i className="hero-spark spark-a">✧</i>
                    <i className="hero-spark spark-b">✦</i>
                    <span className="hero-orbit" />
                  </div>
                  <div className="hero-bottom">
                    <span>EST. LUXURY CLUB</span>
                    <span>NO. {player.publicId.replace('LX-', '')}</span>
                  </div>
                </section>
                <section className="level-card">
                  <div className="level-top">
                    <div className="level-medal">
                      <span>LVL</span>
                      <b>{String(player.level).padStart(2, '0')}</b>
                    </div>
                    <div className="level-copy">
                      <span className="eyebrow">ТВОЙ ПРОГРЕСС</span>
                      <h2>Каждый уровень — новый статус.</h2>
                      <span className="level-xp">
                        {player.xp} <i>/ {player.xpNext} XP</i>
                      </span>
                    </div>
                    <span className="level-percent">
                      {Math.floor((player.xp / player.xpNext) * 100)}%
                    </span>
                  </div>
                  <div className="progress-track">
                    <i
                      style={{
                        width: `${Math.min(100, (player.xp / player.xpNext) * 100)}%`,
                      }}
                    />
                  </div>
                  <div className="level-foot">
                    <span>ДО УРОВНЯ {player.level + 1}</span>
                    <b>{Math.max(0, player.xpNext - player.xp)} XP</b>
                  </div>
                </section>
                <div className="section-heading">
                  <div>
                    <span className="eyebrow">ТВОЙ РИТУАЛ</span>
                    <h2>Забери момент</h2>
                  </div>
                  <button className="text-link" onClick={() => go('modes')}>
                    Все режимы ↗
                  </button>
                </div>
                <section className="daily-home">
                  <div className="daily-home-head">
                    <div className="daily-orb">
                      <Lux size={25} />
                    </div>
                    <div>
                      <span className="eyebrow">ЕЖЕДНЕВНАЯ НАГРАДА</span>
                      <h3>Серия продолжается</h3>
                    </div>
                    <div className="streak-count">
                      <b>{daily.streak}</b>
                      <span>ДНЕЙ</span>
                    </div>
                  </div>
                  <div className="daily-mini-days">
                    {daily.rewards.map((r, i) => (
                      <div
                        key={i}
                        className={`daily-mini-day ${i + 1 < daily.day || (daily.claimedToday && i + 1 === daily.day) ? 'done' : i + 1 === daily.day ? 'current' : ''}`}
                      >
                        <span>Д{i + 1}</span>
                        <b>{r}</b>
                      </div>
                    ))}
                  </div>
                  <div className="daily-footer">
                    <span>
                      {daily.claimedToday
                        ? 'Новая награда скоро'
                        : 'Один шаг ближе к награде'}
                    </span>
                    <button
                      disabled={busy || daily.claimedToday}
                      onClick={() =>
                        daily.claimedToday
                          ? setWheelPrompt(true)
                          : void run('claim_daily')
                      }
                    >
                      {daily.claimedToday
                        ? 'ПОЛУЧЕНО'
                        : busy
                          ? 'ПОЛУЧАЕМ…'
                          : `ЗАБРАТЬ ${daily.rewards[daily.day - 1]} LUX`}
                    </button>
                  </div>
                </section>
                <div className="quick-grid">
                  <button className="quick-card" onClick={() => go('modes')}>
                    <div className="quick-icon">♢</div>
                    <span className="eyebrow">ОТКРОЙ СВОЙ МОМЕНТ</span>
                    <b>Войти в игру</b>
                    <i>↗</i>
                  </button>
                  <button
                    className="quick-card collection-quick"
                    onClick={() => go('cards')}
                  >
                    <div className="quick-icon">✧</div>
                    <span className="eyebrow">LUX CARDS · 112</span>
                    <b>Открыть альбом</b>
                    <i>↗</i>
                  </button>
                </div>
                <section className="activity-card">
                  <div className="section-heading">
                    <div>
                      <span className="eyebrow">ТВОЯ ИСТОРИЯ</span>
                      <h2>Последние события</h2>
                    </div>
                  </div>
                  {history.length ? (
                    history.slice(0, 3).map((h, i) => (
                      <div className="activity-row" key={i}>
                        <span className="activity-mark">✦</span>
                        <div>
                          <b>{reasons[h.reason] ?? h.reason}</b>
                          <span>{new Date(h.at).toLocaleString('ru-RU')}</span>
                        </div>
                        <strong className={h.amount > 0 ? 'plus' : ''}>
                          {h.amount > 0 ? '+' : ''}
                          {h.amount}
                          {h.amount !== 0 ? ' LUX' : ''}
                        </strong>
                      </div>
                    ))
                  ) : (
                    <div className="activity-empty">
                      <span>◈</span>
                      <p>Твоя история начнётся с первого шага.</p>
                    </div>
                  )}
                </section>
                <div className="home-signature">
                  <span>LUXURY</span>
                  <i>BUILT FOR PLAYERS</i>
                  <span>2026</span>
                </div>
              </div>
            )}
            {tab === 'tasks' && (
              <TaskPanel
                tasks={tasks}
                error={taskError}
                busy={taskBusy}
                onClaim={(task) => void claimTask(task)}
              />
            )}
            {tab === 'rating' && (
              <section className="coming-section rating-coming">
                <div className="coming-art">♛</div>
                <span className="eyebrow">LEADERBOARD · IN DEVELOPMENT</span>
                <h2>
                  Твоё имя.
                  <br />
                  На вершине.
                </h2>
                <p>
                  Таблицы лидеров и еженедельные турниры появятся после
                  серверного внедрения матчей и утверждения правил рейтинга.
                </p>
                <div className="rating-preview">
                  <div>
                    <span>ТВОЙ РЕЙТИНГ</span>
                    <b>{player.rating}</b>
                  </div>
                  <i>Обновится вместе с рейтингованными PvP-матчами</i>
                </div>
              </section>
            )}
            {tab === 'profile' && (
              <section className="profile-view">
                <div className="profile-cover">
                  <div className="profile-avatar-wrap">
                    {avatar}
                    <span className="level-dot">{player.level}</span>
                  </div>
                  <span className="profile-badge">
                    MEMBER · {player.publicId}
                  </span>
                  <h1>{player.firstName}</h1>
                  {player.username && <p>@{player.username}</p>}
                  <div className="profile-idline">
                    <span>LUXURY ID</span>
                    <b>{player.publicId}</b>
                  </div>
                  <div className="profile-watermark">L</div>
                </div>
                <div className="profile-stats">
                  <div>
                    <b>{player.rating}</b>
                    <span>РЕЙТИНГ</span>
                  </div>
                  <div>
                    <b>{player.level}</b>
                    <span>УРОВЕНЬ</span>
                  </div>
                  <div>
                    <b>{player.xp}</b>
                    <span>ОПЫТ XP</span>
                  </div>
                </div>
                <div className="profile-sections-head">
                  <span className="eyebrow">ПРОФИЛЬ LUXURY</span>
                  <div className="profile-segments">
                    <button
                      className={profileSection === 'history' ? 'active' : ''}
                      onClick={() => setProfileSection('history')}
                    >
                      ИСТОРИЯ
                    </button>
                    <button
                      className={
                        profileSection === 'collection' ? 'active' : ''
                      }
                      onClick={() => setProfileSection('collection')}
                    >
                      КОЛЛЕКЦИЯ
                    </button>
                    <button
                      className={profileSection === 'friends' ? 'active' : ''}
                      onClick={() => setProfileSection('friends')}
                    >
                      ДРУЗЬЯ
                    </button>
                  </div>
                </div>
                {profileSection === 'friends' ? (
                  <FriendsPanel />
                ) : profileSection === 'history' ? (
                  <>
                    <div className="section-heading">
                      <div>
                        <span className="eyebrow">ТВОЯ ЭКОНОМИКА</span>
                        <h2>История LUX</h2>
                      </div>
                    </div>
                    <div className="ledger-card">
                      {history.length ? (
                        history.map((h, i) => (
                          <div className="activity-row" key={i}>
                            <span className="activity-mark">◈</span>
                            <div>
                              <b>{reasons[h.reason] ?? h.reason}</b>
                              <span>
                                {new Date(h.at).toLocaleString('ru-RU')}
                              </span>
                            </div>
                            <strong className={h.amount > 0 ? 'plus' : ''}>
                              {h.amount > 0 ? '+' : ''}
                              {h.amount}
                            </strong>
                          </div>
                        ))
                      ) : (
                        <div className="activity-empty">
                          <span>◈</span>
                          <p>Операции с LUX появятся здесь.</p>
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="section-heading">
                      <div>
                        <span className="eyebrow">ТВОИ ПРЕДМЕТЫ</span>
                        <h2>Коллекция</h2>
                      </div>
                      <button
                        className="text-link"
                        onClick={() => {
                          setProfileSection('collection')
                          setInventory(null)
                        }}
                      >
                        Обновить
                      </button>
                    </div>
                    <ProfileCollection
                      inventory={inventory}
                      loading={inventoryLoading}
                      onOpen={() => go('modes')}
                    />
                  </>
                )}
                <div className="glass-note">
                  <i>◈</i>
                  <span>
                    LUX — виртуальная игровая валюта. Нет покупок, денежных
                    ставок, вывода или обмена на реальные деньги.
                  </span>
                </div>
              </section>
            )}
          </>
        )}
      </main>
      <nav className="bottom-nav">
        {TABS.map(([id, label, icon]) => (
          <button
            key={id}
            className={tab === id ? 'on' : ''}
            aria-current={tab === id ? 'page' : undefined}
            onClick={() => go(id)}
          >
            <Icon name={icon} />
            <span>{label}</span>
            {tab === id && <i />}
          </button>
        ))}
      </nav>
      {modal && (
        <div className="glass-overlay" onClick={() => setModal(false)}>
          <div
            className="glass-modal daily-modal"
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
          >
            <button className="modal-close" onClick={() => setModal(false)}>
              ×
            </button>
            <div className="modal-orb">
              <Lux size={32} />
            </div>
            <span className="eyebrow">DAY {daily.day} · DAILY REWARD</span>
            <h2>
              Твой день начинается
              <br />с хорошего.
            </h2>
            <p>Один вход. Один приз. Серверное время.</p>
            <Daily
              daily={daily}
              busy={busy}
              onClaim={() => void run('claim_daily')}
            />
          </div>
        </div>
      )}
      {wheelPrompt && daily.claimedToday && (
        <div
          className="toast-pop"
          onClick={() => {
            setWheelPrompt(false)
            go('modes')
          }}
        >
          <div className="toast-coin">
            <Lux />
          </div>
          <div>
            <span className="eyebrow">DAILY БОНУС · ДОСТУПЕН</span>
            <b>Сегодня можно испытать удачу</b>
            <span>Открой Колесо удачи в игровом зале ↗</span>
          </div>
          <button
            onClick={(e) => {
              e.stopPropagation()
              setWheelPrompt(false)
            }}
          >
            ×
          </button>
        </div>
      )}
    </>
  )
}
