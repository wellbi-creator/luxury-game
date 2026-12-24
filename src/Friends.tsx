import { useCallback, useEffect, useState, type FormEvent } from "react";
import { isDemo, request } from "./api";
import { errorText } from "./game-api";

type Person = {
  id: string;
  publicId: string;
  name: string;
  username: string | null;
  level: number;
  rating?: number;
  requestId?: string;
};
type SocialState = {
  friends: Person[];
  incoming: Person[];
  outgoing: Person[];
  blocked: Person[];
};
type SearchResult = Person & {
  relation: "friend" | "incoming" | "outgoing" | "none";
};

export function FriendsPanel() {
  const [data, setData] = useState<SocialState | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [searched, setSearched] = useState(false);

  const refresh = useCallback(async () => {
    if (isDemo) return;
    try {
      setData(await request<SocialState>("social_state"));
    } catch (e) {
      setError(errorText(e));
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const search = async (e: FormEvent) => {
    e.preventDefault();
    const value = query.trim().replace(/^@/, "");
    if (value.length < 2) {
      setError("Введи минимум два знака: LUXURY ID или username.");
      return;
    }
    setBusy("search");
    setError("");
    setSearched(true);
    try {
      setResults(
        (
          await request<{ players: SearchResult[] }>("social_search", {
            query: value,
          })
        ).players,
      );
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy("");
    }
  };
  const change = async (action: string, target: string) => {
    if (busy) return;
    setBusy(`${action}:${target}`);
    setError("");
    try {
      setData(
        await request<SocialState>("social_change", {
          change: action,
          targetId: target,
        }),
      );
      if (query.trim().length >= 2)
        setResults(
          (
            await request<{ players: SearchResult[] }>("social_search", {
              query: query.trim().replace(/^@/, ""),
            })
          ).players,
        );
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy("");
    }
  };

  if (isDemo)
    return (
      <div className="friends-empty">
        <span className="eyebrow">LUXURY · FRIENDS</span>
        <h2>Играй вместе.</h2>
        <p>
          Открой приложение в Telegram, чтобы искать игроков и управлять
          заявками.
        </p>
      </div>
    );
  return (
    <div className="friends-panel">
      {error && (
        <div className="inline-error" role="alert">
          {error}
        </div>
      )}
      <form className="friends-search" onSubmit={search}>
        <label htmlFor="friends-query">Найти игрока</label>
        <div>
          <input
            id="friends-query"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="LUXURY ID или @username"
            maxLength={48}
            autoComplete="off"
          />
          <button className="primary-btn" disabled={busy !== ""}>
            {busy === "search" ? "Ищем…" : "Найти"}
          </button>
        </div>
        <small>Поиск по публичному игровому идентификатору или username.</small>
      </form>
      {searched && (
        <section className="friends-group">
          <div className="section-heading">
            <h2>Результаты</h2>
          </div>
          {results.length ? (
            results.map((p) => (
              <PersonRow
                key={p.id}
                person={p}
                busy={busy}
                actions={
                  p.relation === "none" ? (
                    <>
                      <button
                        className="outline-btn"
                        disabled={!!busy}
                        onClick={() => void change("send", p.id)}
                      >
                        Добавить
                      </button>
                      <button
                        className="friend-block-btn"
                        aria-label={`Заблокировать ${p.name}`}
                        disabled={!!busy}
                        onClick={() => void change("block", p.id)}
                      >
                        ⊘
                      </button>
                    </>
                  ) : (
                    <span className="friend-status">
                      {
                        {
                          friend: "Уже друзья",
                          incoming: "Есть заявка",
                          outgoing: "Заявка отправлена",
                        }[p.relation]
                      }
                    </span>
                  )
                }
              />
            ))
          ) : (
            <p className="muted">Никого не нашли. Проверь ID или username.</p>
          )}
        </section>
      )}
      <section className="friends-group">
        <div className="section-heading">
          <h2>Заявки тебе</h2>
          <span>{data?.incoming.length ?? 0}</span>
        </div>
        {data?.incoming.length ? (
          data.incoming.map((p) => (
            <PersonRow
              key={p.id}
              person={p}
              busy={busy}
              actions={
                <>
                  <button
                    className="primary-btn"
                    disabled={!!busy}
                    onClick={() => void change("accept", p.id)}
                  >
                    Принять
                  </button>
                  <button
                    className="outline-btn"
                    disabled={!!busy}
                    onClick={() => void change("decline", p.id)}
                  >
                    Отклонить
                  </button>
                </>
              }
            />
          ))
        ) : (
          <p className="muted">Новых заявок нет.</p>
        )}
      </section>
      <section className="friends-group">
        <div className="section-heading">
          <h2>Отправленные</h2>
          <span>{data?.outgoing.length ?? 0}</span>
        </div>
        {data?.outgoing.length ? (
          data.outgoing.map((p) => (
            <PersonRow
              key={p.id}
              person={p}
              busy={busy}
              actions={
                <button
                  className="outline-btn"
                  disabled={!!busy}
                  onClick={() => void change("cancel", p.id)}
                >
                  Отменить
                </button>
              }
            />
          ))
        ) : (
          <p className="muted">Нет ожидающих заявок.</p>
        )}
      </section>
      <section className="friends-group">
        <div className="section-heading">
          <h2>Друзья</h2>
          <span>{data?.friends.length ?? 0}</span>
        </div>
        {data?.friends.length ? (
          data.friends.map((p) => (
            <PersonRow
              key={p.id}
              person={p}
              busy={busy}
              actions={
                <>
                  <button
                    className="outline-btn"
                    disabled={!!busy}
                    onClick={() => void change("remove", p.id)}
                  >
                    Удалить
                  </button>
                  <button
                    className="friend-block-btn"
                    aria-label={`Заблокировать ${p.name}`}
                    disabled={!!busy}
                    onClick={() => void change("block", p.id)}
                  >
                    ⊘
                  </button>
                </>
              }
            />
          ))
        ) : (
          <p className="muted">Добавь игроков по LUXURY ID или username.</p>
        )}
      </section>
      {!!data?.blocked.length && (
        <section className="friends-group">
          <div className="section-heading">
            <h2>Заблокированы</h2>
            <span>{data.blocked.length}</span>
          </div>
          {data.blocked.map((p) => (
            <PersonRow
              key={p.id}
              person={p}
              busy={busy}
              actions={
                <button
                  className="outline-btn"
                  disabled={!!busy}
                  onClick={() => void change("unblock", p.id)}
                >
                  Разблокировать
                </button>
              }
            />
          ))}
        </section>
      )}
    </div>
  );
}

function PersonRow({
  person,
  actions,
}: {
  person: Person;
  busy: string;
  actions: React.ReactNode;
}) {
  return (
    <article className="friend-row">
      <div className="friend-avatar">
        {person.name.trim().slice(0, 1).toUpperCase()}
      </div>
      <div className="friend-main">
        <b>{person.name}</b>
        <span>
          {person.username ? `@${person.username} · ` : ""}
          {person.publicId}
        </span>
        <small>
          Уровень {person.level}
          {person.rating ? ` · рейтинг ${person.rating}` : ""}
        </small>
      </div>
      <div className="friend-actions">{actions}</div>
    </article>
  );
}
