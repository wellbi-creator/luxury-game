import { GameArt, type Art } from './gameArt'

export type Game = {
  id: string; title: string; sub: string; about: string; art: Art; tint: string
  /** этап разработки; без него режим уже открыт */
  stage?: number
  badge?: string
}

export type Group = { id: string; title: string; games: Game[] }

export const GROUPS = {
  mini: {
    id: 'mini', title: 'Мини-игры', games: [
      { id: 'roulette', title: 'Рулетка', sub: 'Крутите колесо', about: 'Колесо с секторами: выберите вариант и запускайте.', art: 'roulette', tint: '#8e1f37', stage: 5 },
      { id: 'coin', title: 'Монетка', sub: 'Орёл или решка', about: 'Выберите сторону и подбросьте монету.', art: 'coin', tint: '#a8812c', stage: 5 },
      { id: 'multiplier', title: 'Множитель', sub: 'Заберите вовремя', about: 'Множитель растёт — успейте остановить.', art: 'multiplier', tint: '#1d8a63', stage: 5 },
      { id: 'guess', title: 'Угадай карту', sub: 'Найдите нужную', about: 'Угадайте карту до того, как она откроется.', art: 'guess', tint: '#6a3bbd', stage: 5 },
    ],
  },
  cards: {
    id: 'cards', title: 'Карточные игры', games: [
      { id: 'durak', title: 'Дурак', sub: '2–6 игроков', about: 'Подкидной и переводной. Комнаты с друзьями и подбор соперников.', art: 'durak', tint: '#2c6b4f', stage: 6 },
      { id: 'luxcards', title: 'LUX CARDS', sub: 'Битва цветов', about: 'Наша карточная игра с собственными картами и эффектами.', art: 'luxcards', tint: '#5b33a8', stage: 6 },
      { id: 'blackjack', title: 'Блэкджек', sub: 'Наберите 21', about: 'Против дилера: подберитесь к 21 и не переберите.', art: 'blackjack', tint: '#8a3a2a', stage: 6 },
    ],
  },
  items: {
    id: 'items', title: 'Коллекция', games: [
      { id: 'cases', title: 'Кейсы', sub: '31 предмет', about: '', art: 'cases', tint: '#a8812c', badge: 'Новинка' },
      { id: 'upgrade', title: 'Апгрейд', sub: 'Усильте предмет', about: 'Повышайте уровень предметов из своей коллекции.', art: 'upgrade', tint: '#23609f', stage: 5 },
    ],
  },
  daily: {
    id: 'daily', title: 'Каждый день', games: [
      { id: 'gift', title: 'Награда', sub: 'Серия из 7 дней', about: '', art: 'gift', tint: '#6a3bbd' },
      { id: 'wheel', title: 'Колесо удачи', sub: 'Раз в день', about: 'Одна бесплатная попытка в день после ежедневной награды.', art: 'wheel', tint: '#1d7f8a', stage: 5 },
    ],
  },
} satisfies Record<string, Group>

export const GameCard = ({ game, onOpen }: { game: Game; onOpen: (g: Game) => void }) => (
  <button className="game glass" style={{ '--tint': game.tint } as React.CSSProperties} onClick={() => onOpen(game)}>
    <span className={game.stage ? 'tag' : game.badge ? 'tag hot' : 'tag open'}>
      {game.stage ? `этап ${game.stage}` : game.badge ?? 'Открыто'}
    </span>
    <GameArt art={game.art} />
    <b>{game.title}</b>
    <small>{game.sub}</small>
  </button>
)

export const Shelf = ({ group, onOpen, onAll }: { group: Group; onOpen: (g: Game) => void; onAll: () => void }) => (
  <section>
    <div className="shelf-head">
      <h2>{group.title}</h2>
      <button className="all" onClick={onAll}>Смотреть все ▸</button>
    </div>
    <div className="shelf">
      {group.games.map((g) => <GameCard key={g.id} game={g} onOpen={onOpen} />)}
    </div>
  </section>
)

export const GameSheet = ({ game, onClose }: { game: Game; onClose: () => void }) => (
  <div className="veil" onClick={onClose}>
    <div className="sheet glass center" role="dialog" aria-modal="true" aria-label={game.title} onClick={(e) => e.stopPropagation()}>
      <GameArt art={game.art} size={180} />
      <h2>{game.title}</h2>
      <p className="muted">{game.about}</p>
      <p className="soon-note">Появится на этапе {game.stage}</p>
      <button className="gold" onClick={onClose}>Понятно</button>
    </div>
  </div>
)
