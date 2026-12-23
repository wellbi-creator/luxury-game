-- LUXURY, этап 1: игроки, баланс LUX, опыт, уровни, ежедневная награда.
-- Все таблицы закрыты для клиента: доступ только у серверной функции (service_role).

create table public.app_config (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);

insert into public.app_config (key, value) values
  ('game',         '{"timezone":"Europe/Moscow"}'),
  ('daily_series', '[50,50,60,60,75,75,150]'),
  ('xp',           '{"daily_login":10,"match_win":30,"match_loss":10,"match_draw":15,"task_easy":20,"task_medium":40,"task_hard":70,"task_weekly":100}'),
  ('level',        '{"xp_base":100,"xp_step":50,"reward_base":50,"reward_step":10}'),
  ('cards',        '{"turn_seconds":30,"reconnect_seconds":60}'),
  ('antifarm',     '{"pve_per_day":10,"pvp_per_day":20}');

create table public.players (
  id            uuid primary key default gen_random_uuid(),
  public_id     text not null unique default ('LX-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))),
  telegram_id   bigint not null unique,
  first_name    text not null,
  last_name     text,
  username      text,
  photo_url     text,
  language_code text,
  lux_balance   bigint  not null default 0 check (lux_balance >= 0),
  level         integer not null default 1 check (level >= 1),
  xp            integer not null default 0 check (xp >= 0),
  xp_total      bigint  not null default 0,
  rating        integer not null default 1000,
  is_banned     boolean not null default false,
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz not null default now()
);

create table public.lux_ledger (
  id              bigint generated always as identity primary key,
  player_id       uuid not null references public.players(id) on delete cascade,
  amount          bigint not null check (amount <> 0),
  balance_before  bigint not null,
  balance_after   bigint not null,
  reason          text not null,
  idempotency_key text not null,
  created_at      timestamptz not null default now(),
  unique (player_id, idempotency_key)
);
create index lux_ledger_player_time on public.lux_ledger (player_id, created_at desc);

create table public.xp_ledger (
  id              bigint generated always as identity primary key,
  player_id       uuid not null references public.players(id) on delete cascade,
  amount          integer not null check (amount > 0),
  reason          text not null,
  idempotency_key text not null,
  created_at      timestamptz not null default now(),
  unique (player_id, idempotency_key)
);

create table public.daily_claims (
  player_id  uuid not null references public.players(id) on delete cascade,
  game_day   date not null,
  streak     integer not null check (streak >= 1),
  series_day integer not null check (series_day >= 1),
  lux        integer not null,
  xp         integer not null,
  created_at timestamptz not null default now(),
  primary key (player_id, game_day)
);

alter table public.app_config   enable row level security;
alter table public.players      enable row level security;
alter table public.lux_ledger   enable row level security;
alter table public.xp_ledger    enable row level security;
alter table public.daily_claims enable row level security;
revoke all on public.app_config, public.players, public.lux_ledger, public.xp_ledger, public.daily_claims from anon, authenticated;

create function public.cfg(p_key text) returns jsonb
language sql stable set search_path = '' as $$
  select value from public.app_config where key = p_key
$$;

create function public.game_day() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone (public.cfg('game')->>'timezone'))::date
$$;

-- Единственный способ изменить баланс. Повтор с тем же ключом ничего не делает.
create function public.apply_lux(p_player uuid, p_amount bigint, p_reason text, p_key text) returns boolean
language plpgsql set search_path = '' as $$
declare v_before bigint;
begin
  select lux_balance into v_before from public.players where id = p_player for update;
  if not found then raise exception 'player_not_found'; end if;
  if exists (select 1 from public.lux_ledger where player_id = p_player and idempotency_key = p_key) then
    return false;
  end if;
  if v_before + p_amount < 0 then raise exception 'insufficient_lux'; end if;
  insert into public.lux_ledger (player_id, amount, balance_before, balance_after, reason, idempotency_key)
  values (p_player, p_amount, v_before, v_before + p_amount, p_reason, p_key);
  update public.players set lux_balance = v_before + p_amount where id = p_player;
  return true;
end $$;

-- Начисление XP, повышение уровней и награда 50 + 10 * L за каждый новый уровень.
create function public.grant_xp(p_player uuid, p_amount integer, p_reason text, p_key text) returns boolean
language plpgsql set search_path = '' as $$
declare
  v_cfg jsonb := public.cfg('level');
  v_level integer; v_xp integer; v_need integer;
begin
  select level, xp into v_level, v_xp from public.players where id = p_player for update;
  if not found then raise exception 'player_not_found'; end if;
  insert into public.xp_ledger (player_id, amount, reason, idempotency_key)
  values (p_player, p_amount, p_reason, p_key)
  on conflict (player_id, idempotency_key) do nothing;
  if not found then return false; end if;
  v_xp := v_xp + p_amount;
  loop
    v_need := (v_cfg->>'xp_base')::int + (v_cfg->>'xp_step')::int * (v_level - 1);
    exit when v_need <= 0 or v_xp < v_need;
    v_xp := v_xp - v_need;
    v_level := v_level + 1;
    perform public.apply_lux(p_player,
      (v_cfg->>'reward_base')::int + (v_cfg->>'reward_step')::int * v_level,
      'level_up', 'level:' || v_level);
  end loop;
  update public.players set level = v_level, xp = v_xp, xp_total = xp_total + p_amount where id = p_player;
  return true;
end $$;

create function public.upsert_player(
  p_telegram_id bigint, p_first_name text, p_last_name text,
  p_username text, p_photo_url text, p_language_code text
) returns uuid
language sql set search_path = '' as $$
  insert into public.players as p (telegram_id, first_name, last_name, username, photo_url, language_code)
  values (p_telegram_id, p_first_name, p_last_name, p_username, p_photo_url, p_language_code)
  on conflict (telegram_id) do update set
    first_name = excluded.first_name, last_name = excluded.last_name,
    username = excluded.username, photo_url = excluded.photo_url,
    language_code = excluded.language_code, last_seen_at = now()
  returning p.id
$$;

create function public.get_state(p_player uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare
  p public.players;
  c public.daily_claims;
  v_today date := public.game_day();
  v_series jsonb := public.cfg('daily_series');
  v_len integer := jsonb_array_length(public.cfg('daily_series'));
  v_lvl jsonb := public.cfg('level');
  v_streak integer := 0;
  v_claimed boolean := false;
  v_day integer;
begin
  select * into p from public.players where id = p_player;
  if not found then raise exception 'player_not_found'; end if;
  select * into c from public.daily_claims where player_id = p_player order by game_day desc limit 1;
  if found then
    v_claimed := c.game_day = v_today;
    if c.game_day >= v_today - 1 then v_streak := c.streak; end if;
  end if;
  -- какой день серии показывать: полученный сегодня или следующий доступный
  v_day := case when v_claimed then c.series_day else (v_streak % v_len) + 1 end;
  return jsonb_build_object(
    'player', jsonb_build_object(
      'publicId', p.public_id, 'firstName', p.first_name, 'username', p.username, 'photoUrl', p.photo_url,
      'lux', p.lux_balance, 'level', p.level, 'xp', p.xp,
      'xpNext', (v_lvl->>'xp_base')::int + (v_lvl->>'xp_step')::int * (p.level - 1),
      'rating', p.rating, 'createdAt', p.created_at),
    'daily', jsonb_build_object(
      'claimedToday', v_claimed, 'day', v_day, 'streak', v_streak, 'rewards', v_series,
      'xp', (public.cfg('xp')->>'daily_login')::int,
      'resetsAt', ((v_today + 1)::timestamp at time zone (public.cfg('game')->>'timezone'))),
    'history', coalesce((
      select jsonb_agg(jsonb_build_object('amount', h.amount, 'reason', h.reason, 'at', h.created_at) order by h.id desc)
      from (select * from public.lux_ledger where player_id = p_player order by id desc limit 20) h), '[]'::jsonb)
  );
end $$;

create function public.claim_daily(p_player uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_today date;
  v_series jsonb := public.cfg('daily_series');
  v_len integer := jsonb_array_length(public.cfg('daily_series'));
  v_prev public.daily_claims;
  v_streak integer := 1;
  v_day integer;
  v_lux integer;
  v_xp integer := (public.cfg('xp')->>'daily_login')::int;
begin
  -- блокировка строки игрока не даёт двум запросам получить награду одновременно
  perform 1 from public.players where id = p_player for update;
  if not found then raise exception 'player_not_found'; end if;
  v_today := public.game_day();
  select * into v_prev from public.daily_claims where player_id = p_player order by game_day desc limit 1;
  if found then
    if v_prev.game_day >= v_today then
      return public.get_state(p_player) || jsonb_build_object('claimed', null);
    end if;
    if v_prev.game_day = v_today - 1 then v_streak := v_prev.streak + 1; end if;
  end if;
  v_day := ((v_streak - 1) % v_len) + 1;
  v_lux := (v_series->>(v_day - 1))::int;
  insert into public.daily_claims (player_id, game_day, streak, series_day, lux, xp)
  values (p_player, v_today, v_streak, v_day, v_lux, v_xp);
  perform public.apply_lux(p_player, v_lux, 'daily_login', 'daily:' || v_today);
  perform public.grant_xp(p_player, v_xp, 'daily_login', 'daily:' || v_today);
  return public.get_state(p_player) || jsonb_build_object('claimed', jsonb_build_object('lux', v_lux, 'xp', v_xp, 'day', v_day));
end $$;

revoke execute on function
  public.cfg(text), public.game_day(), public.apply_lux(uuid, bigint, text, text),
  public.grant_xp(uuid, integer, text, text), public.upsert_player(bigint, text, text, text, text, text),
  public.get_state(uuid), public.claim_daily(uuid)
from public, anon, authenticated;
grant execute on function
  public.cfg(text), public.game_day(), public.apply_lux(uuid, bigint, text, text),
  public.grant_xp(uuid, integer, text, text), public.upsert_player(bigint, text, text, text, text, text),
  public.get_state(uuid), public.claim_daily(uuid)
to service_role;
