-- LUXURY, этап 5: мини-игры, колесо удачи и апгрейд.
-- Шансы, награды и лимиты лежат в app_config и меняются без переписывания кода.

insert into public.app_config (key, value) values
  ('mini',       '{"xp_per_round":10,"rewarded_per_day":10}'),
  ('multiplier', '{"growth":0.12,"min_x100":110,"max_x100":3000}'),
  ('wheel',      '{"sectors":[
     {"id":"lux10","type":"lux","amount":10,"weight":3000},
     {"id":"xp20","type":"xp","amount":20,"weight":1700},
     {"id":"lux25","type":"lux","amount":25,"weight":2500},
     {"id":"cosmetic","type":"item","weight":400,"pool":["c02","c03","c07","u04","u05"]},
     {"id":"lux50","type":"lux","amount":50,"weight":1000},
     {"id":"xp50","type":"xp","amount":50,"weight":1000},
     {"id":"lux100","type":"lux","amount":100,"weight":300},
     {"id":"collectible","type":"item","weight":100,"pool":["r01","r02","r03","r04"]}
   ]}');

-- Раунды всех соло-режимов и вращения колеса. finished_at пуст только у идущего «Множителя».
create table public.game_rounds (
  id          bigint generated always as identity primary key,
  player_id   uuid not null references public.players(id) on delete cascade,
  game        text not null check (game in ('roulette','coin','multiplier','guess','wheel')),
  request_id  uuid not null,
  choice      text,
  result      text,
  win         boolean,
  xp          integer not null default 0,
  lux         integer not null default 0,
  item_id     text references public.items(id),
  roll        integer not null,
  params      jsonb not null default '{}',
  seed_id     bigint not null references public.fair_seeds(id),
  nonce       integer not null,
  game_day    date not null,
  started_at  timestamptz not null default clock_timestamp(),
  finished_at timestamptz,
  unique (player_id, request_id)
);
create unique index game_rounds_wheel_daily on public.game_rounds (player_id, game_day) where game = 'wheel';
create unique index game_rounds_one_active on public.game_rounds (player_id) where finished_at is null;
create index game_rounds_player on public.game_rounds (player_id, game, id desc);
create index game_rounds_seed on public.game_rounds (seed_id, nonce);

create table public.upgrades (
  id             bigint generated always as identity primary key,
  player_id      uuid not null references public.players(id) on delete cascade,
  request_id     uuid not null,
  player_item_id bigint not null,
  item_id        text not null references public.items(id),
  from_rarity    text not null,
  to_rarity      text not null,
  materials      text[] not null,
  created_at     timestamptz not null default now(),
  unique (player_id, request_id)
);

alter table public.game_rounds enable row level security;
alter table public.upgrades    enable row level security;
revoke all on public.game_rounds, public.upgrades from anon, authenticated;

-- Уровень предмета после апгрейдов: редкость растёт на ступень за уровень, Mythic максимум.
create function public.tier(p_rarity text, p_level integer) returns text
language sql immutable set search_path = '' as $$
  select (array['common','uncommon','rare','epic','legendary','mythic'])[
    least(6, array_position(array['common','uncommon','rare','epic','legendary','mythic'], p_rarity) + p_level - 1)]
$$;

-- Скрытый предел «Множителя» отдаётся только после конца раунда.
create function public.round_json(r public.game_rounds) returns jsonb
language sql set search_path = '' as $$
  select jsonb_build_object(
    'id', r.id, 'game', r.game, 'choice', r.choice, 'result', r.result, 'win', r.win,
    'xp', r.xp, 'lux', r.lux, 'itemId', r.item_id, 'at', r.started_at, 'active', r.finished_at is null,
    'limit', case when r.game = 'multiplier' and r.finished_at is not null then (r.params->>'limit_x100')::int end,
    'growth', case when r.game = 'multiplier' then (r.params->>'growth')::numeric end,
    'elapsedMs', case when r.finished_at is null then floor(extract(epoch from clock_timestamp() - r.started_at) * 1000) end)
$$;

create function public.reward_round(p_player uuid, p_round bigint) returns void
language plpgsql set search_path = '' as $$
declare v_day date; v_used integer; v_cfg jsonb := public.cfg('mini'); v_xp integer;
begin
  select game_day into v_day from public.game_rounds where id = p_round;
  select count(*) into v_used from public.game_rounds
    where player_id = p_player and game_day = v_day and game <> 'wheel' and xp > 0;
  v_xp := (v_cfg->>'xp_per_round')::int;
  if v_used >= (v_cfg->>'rewarded_per_day')::int or v_xp <= 0 then return; end if;
  update public.game_rounds set xp = v_xp where id = p_round;
  perform public.grant_xp(p_player, v_xp, 'mini_game', 'round:' || p_round);
end $$;

-- «Множитель»: единственные часы — серверные. p_stop = игрок нажал «Стоп».
create function public.settle_multiplier(p_player uuid, p_round bigint, p_stop boolean) returns public.game_rounds
language plpgsql set search_path = '' as $$
declare r public.game_rounds; v_now integer; v_limit integer;
begin
  select * into r from public.game_rounds
    where id = p_round and player_id = p_player and game = 'multiplier' for update;
  if not found then raise exception 'round_not_found'; end if;
  if r.finished_at is not null then return r; end if;
  v_limit := (r.params->>'limit_x100')::int;
  v_now := floor(100 * exp(least(15, (r.params->>'growth')::float8 * extract(epoch from clock_timestamp() - r.started_at)::float8)));
  if v_now >= v_limit then
    update public.game_rounds set finished_at = clock_timestamp(), win = false, result = v_limit::text where id = r.id;
  elsif p_stop then
    update public.game_rounds set finished_at = clock_timestamp(), win = true, result = v_now::text where id = r.id;
  else
    return r;
  end if;
  perform public.reward_round(p_player, r.id);
  select * into r from public.game_rounds where id = r.id;
  return r;
end $$;

-- Раунд, брошенный из-за обрыва связи, закрывается по серверным правилам.
create function public.settle_expired(p_player uuid) returns void
language plpgsql set search_path = '' as $$
declare v_id bigint;
begin
  select id into v_id from public.game_rounds where player_id = p_player and finished_at is null;
  if found then perform public.settle_multiplier(p_player, v_id, false); end if;
end $$;

create function public.mini_info(p_player uuid, p_game text) returns jsonb
language plpgsql set search_path = '' as $$
declare v_cfg jsonb := public.cfg('mini');
begin
  return jsonb_build_object(
    'game', p_game,
    'xpPerRound', (v_cfg->>'xp_per_round')::int,
    'rewardsLeft', greatest(0, (v_cfg->>'rewarded_per_day')::int - (select count(*) from public.game_rounds
        where player_id = p_player and game_day = public.game_day() and game <> 'wheel' and xp > 0)),
    'history', coalesce((select jsonb_agg(public.round_json(h) order by h.id desc) from (
        select * from public.game_rounds where player_id = p_player and game = p_game and finished_at is not null
        order by id desc limit 10) h), '[]'::jsonb),
    'active', (select public.round_json(a) from public.game_rounds a
        where a.player_id = p_player and a.game = p_game and a.finished_at is null));
end $$;

create function public.mini_state(p_player uuid, p_game text) returns jsonb
language plpgsql set search_path = '' as $$
begin
  perform 1 from public.players where id = p_player for update;
  if p_game not in ('roulette','coin','multiplier','guess') then raise exception 'bad_choice'; end if;
  perform public.settle_expired(p_player);
  return public.mini_info(p_player, p_game);
end $$;

create function public.play_mini(p_player uuid, p_game text, p_choice text, p_request uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare
  r public.game_rounds; s public.fair_seeds; v_hash bytea; v_n integer; v_roll integer; v_win boolean; v_result text;
begin
  perform 1 from public.players where id = p_player for update;
  if not found then raise exception 'player_not_found'; end if;
  -- повтор того же запроса возвращает тот же раунд
  select * into r from public.game_rounds where player_id = p_player and request_id = p_request;
  if not found then
    if not coalesce(
         (p_game = 'coin' and p_choice in ('heads','tails'))
      or (p_game = 'roulette' and p_choice in ('ruby','onyx','gold'))
      or (p_game = 'guess' and p_choice in ('spade','heart','diamond','club')), false)
    then raise exception 'bad_choice'; end if;
    perform public.settle_expired(p_player);
    s := public.ensure_seed(p_player);
    v_hash := extensions.hmac(s.client_seed || ':' || s.nonce, s.server_seed, 'sha256');
    v_n := case p_game when 'coin' then 2 when 'roulette' then 13 else 36 end;
    v_roll := public.fair_pick(v_hash, 0, v_n);
    if p_game = 'coin' then
      v_result := (array['heads','tails'])[v_roll + 1];
      v_win := v_result = p_choice;
    elsif p_game = 'roulette' then
      -- сектор 0 золотой, нечётные рубиновые, чётные ониксовые
      v_result := v_roll::text;
      v_win := p_choice = case when v_roll = 0 then 'gold' when v_roll % 2 = 1 then 'ruby' else 'onyx' end;
    else
      -- колода 36 карт: по 9 на масть
      v_result := v_roll::text;
      v_win := p_choice = (array['spade','heart','diamond','club'])[v_roll / 9 + 1];
    end if;
    insert into public.game_rounds (player_id, game, request_id, choice, result, win, roll, params, seed_id, nonce, game_day, finished_at)
    values (p_player, p_game, p_request, p_choice, v_result, v_win, v_roll, jsonb_build_object('n', v_n), s.id, s.nonce, public.game_day(), clock_timestamp())
    returning * into r;
    update public.fair_seeds set nonce = nonce + 1 where id = s.id;
    perform public.reward_round(p_player, r.id);
    select * into r from public.game_rounds where id = r.id;
  end if;
  return jsonb_build_object('round', public.round_json(r), 'mini', public.mini_info(p_player, r.game), 'state', public.get_state(p_player));
end $$;

create function public.mult_start(p_player uuid, p_request uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare
  r public.game_rounds; s public.fair_seeds; v_hash bytea; v_roll integer; v_limit integer;
  v_cfg jsonb := public.cfg('multiplier');
begin
  perform 1 from public.players where id = p_player for update;
  if not found then raise exception 'player_not_found'; end if;
  select * into r from public.game_rounds where player_id = p_player and request_id = p_request;
  if not found then
    perform public.settle_expired(p_player);
    -- идущий раунд не заменяется, игрок возвращается в него
    select * into r from public.game_rounds where player_id = p_player and finished_at is null;
  end if;
  if r.id is null then
    s := public.ensure_seed(p_player);
    v_hash := extensions.hmac(s.client_seed || ':' || s.nonce, s.server_seed, 'sha256');
    v_roll := public.fair_pick(v_hash, 0, 1000000);
    v_limit := least((v_cfg->>'max_x100')::int,
      greatest((v_cfg->>'min_x100')::int, floor(100000000::numeric / (1000000 - v_roll))::int));
    insert into public.game_rounds (player_id, game, request_id, roll, params, seed_id, nonce, game_day)
    values (p_player, 'multiplier', p_request, v_roll,
      v_cfg || jsonb_build_object('limit_x100', v_limit), s.id, s.nonce, public.game_day())
    returning * into r;
    update public.fair_seeds set nonce = nonce + 1 where id = s.id;
  end if;
  return jsonb_build_object('round', public.round_json(r), 'mini', public.mini_info(p_player, 'multiplier'), 'state', public.get_state(p_player));
end $$;

create function public.mult_update(p_player uuid, p_round bigint, p_stop boolean) returns jsonb
language plpgsql set search_path = '' as $$
declare r public.game_rounds;
begin
  perform 1 from public.players where id = p_player for update;
  r := public.settle_multiplier(p_player, p_round, p_stop);
  return jsonb_build_object('round', public.round_json(r), 'mini', public.mini_info(p_player, 'multiplier'), 'state', public.get_state(p_player));
end $$;

create function public.get_wheel(p_player uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare v_today date := public.game_day(); r public.game_rounds;
begin
  select * into r from public.game_rounds where player_id = p_player and game = 'wheel' and game_day = v_today;
  return jsonb_build_object(
    'sectors', (select jsonb_agg(x.sector - 'pool' order by x.n)
        from jsonb_array_elements(public.cfg('wheel')->'sectors') with ordinality x(sector, n)),
    'dailyClaimed', exists (select 1 from public.daily_claims where player_id = p_player and game_day = v_today),
    'today', case when r.id is null then null else public.round_json(r) end,
    'resetsAt', ((v_today + 1)::timestamp at time zone (public.cfg('game')->>'timezone')),
    'items', (select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'kind', kind, 'shape', shape, 'rarity', rarity, 'set', item_set)) from public.items where active));
end $$;

create function public.spin_wheel(p_player uuid, p_request uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare
  r public.game_rounds; s public.fair_seeds; v_hash bytea; v_roll integer; v_today date;
  v_sector jsonb; v_acc integer := 0; w record; v_item text; v_lux integer := 0; v_xp integer := 0;
  v_sectors jsonb := public.cfg('wheel')->'sectors';
begin
  perform 1 from public.players where id = p_player for update;
  if not found then raise exception 'player_not_found'; end if;
  select * into r from public.game_rounds where player_id = p_player and request_id = p_request;
  if not found then
    v_today := public.game_day();
    if exists (select 1 from public.game_rounds where player_id = p_player and game = 'wheel' and game_day = v_today) then
      raise exception 'wheel_used';
    end if;
    if not exists (select 1 from public.daily_claims where player_id = p_player and game_day = v_today) then
      raise exception 'daily_required';
    end if;
    if (select sum((x->>'weight')::int) from jsonb_array_elements(v_sectors) x) <> 10000 then
      raise exception 'wheel_misconfigured';
    end if;
    s := public.ensure_seed(p_player);
    v_hash := extensions.hmac(s.client_seed || ':' || s.nonce, s.server_seed, 'sha256');
    v_roll := public.fair_pick(v_hash, 0, 10000);
    for w in select x.sector from jsonb_array_elements(v_sectors) with ordinality x(sector, n) order by x.n loop
      v_acc := v_acc + (w.sector->>'weight')::int;
      if v_roll < v_acc then v_sector := w.sector; exit; end if;
    end loop;
    if v_sector->>'type' = 'lux' then v_lux := (v_sector->>'amount')::int;
    elsif v_sector->>'type' = 'xp' then v_xp := (v_sector->>'amount')::int;
    else v_item := v_sector->'pool'->>public.fair_pick(v_hash, 16, jsonb_array_length(v_sector->'pool'));
    end if;
    insert into public.game_rounds (player_id, game, request_id, result, win, xp, lux, item_id, roll, params, seed_id, nonce, game_day, finished_at)
    values (p_player, 'wheel', p_request, v_sector->>'id', true, v_xp, v_lux, v_item, v_roll,
      jsonb_build_object('sectors', v_sectors), s.id, s.nonce, v_today, clock_timestamp())
    returning * into r;
    update public.fair_seeds set nonce = nonce + 1 where id = s.id;
    if v_lux > 0 then perform public.apply_lux(p_player, v_lux, 'wheel', 'wheel:' || v_today); end if;
    if v_xp > 0 then perform public.grant_xp(p_player, v_xp, 'wheel', 'wheel:' || v_today); end if;
    if v_item is not null then insert into public.player_items (player_id, item_id) values (p_player, v_item); end if;
  end if;
  return jsonb_build_object('round', public.round_json(r), 'wheel', public.get_wheel(p_player), 'state', public.get_state(p_player));
end $$;

create function public.get_inventory(p_player uuid) returns jsonb
language sql set search_path = '' as $$
  select jsonb_build_object(
    'items', (select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'kind', kind, 'shape', shape, 'rarity', rarity, 'set', item_set) order by id) from public.items where active),
    'inventory', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'itemId', p.item_id, 'rarity', public.tier(i.rarity, p.level), 'level', p.level)
          order by array_position(array['common','uncommon','rare','epic','legendary','mythic'], public.tier(i.rarity, p.level)) desc, p.item_id, p.level desc, p.id)
        from public.player_items p join public.items i on i.id = p.item_id where p.player_id = p_player), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(jsonb_build_object('itemId', u.item_id, 'from', u.from_rarity, 'to', u.to_rarity, 'at', u.created_at) order by u.id desc)
        from (select * from public.upgrades where player_id = p_player order by id desc limit 10) u), '[]'::jsonb))
$$;

-- Апгрейд без шансов: предмет + два материала того же уровня редкости = следующий уровень.
create function public.upgrade_item(p_player uuid, p_target bigint, p_materials bigint[], p_request uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare
  t record; u public.upgrades; v_tier text; v_next text; v_used text[];
begin
  perform 1 from public.players where id = p_player for update;
  if not found then raise exception 'player_not_found'; end if;
  select * into u from public.upgrades where player_id = p_player and request_id = p_request;
  if not found then
    if coalesce(cardinality(p_materials), 0) <> 2 or p_materials[1] is null or p_materials[2] is null
       or p_materials[1] = p_materials[2] or p_target = any(p_materials) then
      raise exception 'bad_materials';
    end if;
    select p.id, p.item_id, p.level, i.rarity into t
      from public.player_items p join public.items i on i.id = p.item_id
      where p.id = p_target and p.player_id = p_player;
    if not found then raise exception 'bad_materials'; end if;
    v_tier := public.tier(t.rarity, t.level);
    if v_tier = 'mythic' then raise exception 'max_level'; end if;
    v_next := public.tier(t.rarity, t.level + 1);
    select array_agg(p.item_id) into v_used
      from public.player_items p join public.items i on i.id = p.item_id
      where p.id = any(p_materials) and p.player_id = p_player and public.tier(i.rarity, p.level) = v_tier;
    if coalesce(cardinality(v_used), 0) <> 2 then raise exception 'bad_materials'; end if;
    delete from public.player_items where id = any(p_materials) and player_id = p_player;
    update public.player_items set level = level + 1 where id = t.id;
    insert into public.upgrades (player_id, request_id, player_item_id, item_id, from_rarity, to_rarity, materials)
    values (p_player, p_request, t.id, t.item_id, v_tier, v_next, v_used)
    returning * into u;
  end if;
  return jsonb_build_object(
    'upgraded', jsonb_build_object('id', u.player_item_id, 'itemId', u.item_id, 'rarity', u.to_rarity),
    'inventory', public.get_inventory(p_player));
end $$;

-- В состоянии игрока появляется признак использованной попытки колеса.
create or replace function public.get_state(p_player uuid) returns jsonb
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
    'wheelSpun', exists (select 1 from public.game_rounds where player_id = p_player and game = 'wheel' and game_day = v_today),
    'history', coalesce((
      select jsonb_agg(jsonb_build_object('amount', h.amount, 'reason', h.reason, 'at', h.created_at) order by h.id desc)
      from (select * from public.lux_ledger where player_id = p_player order by id desc limit 20) h), '[]'::jsonb)
  );
end $$;

-- Раскрытие секрета во время раунда выдало бы скрытый предел, поэтому оно запрещено.
create or replace function public.rotate_seed(p_player uuid, p_client_seed text) returns jsonb
language plpgsql set search_path = '' as $$
begin
  perform 1 from public.players where id = p_player for update;
  if p_client_seed is null or length(p_client_seed) not between 1 and 64 then raise exception 'bad_client_seed'; end if;
  perform public.settle_expired(p_player);
  if exists (select 1 from public.game_rounds where player_id = p_player and finished_at is null) then
    raise exception 'round_active';
  end if;
  update public.fair_seeds set revealed_at = now() where player_id = p_player and revealed_at is null;
  perform public.ensure_seed(p_player, p_client_seed);
  return public.get_cases(p_player);
end $$;

create or replace function public.get_cases(p_player uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare s public.fair_seeds; r public.fair_seeds; v_today date := public.game_day();
begin
  s := public.ensure_seed(p_player);
  select * into r from public.fair_seeds where player_id = p_player and revealed_at is not null order by id desc limit 1;
  return jsonb_build_object(
    'cases', (select jsonb_agg(jsonb_build_object(
        'id', c.id, 'name', c.name, 'description', c.description, 'price', c.price, 'set', c.item_set,
        'odds', public.case_odds_json(c.id, c.odds_version),
        'usedToday', c.price = 0 and exists (select 1 from public.case_openings o where o.player_id = p_player and o.case_id = c.id and o.game_day = v_today)
      ) order by c.sort) from public.cases c where c.active),
    'items', (select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'kind', kind, 'shape', shape, 'rarity', rarity, 'set', item_set) order by id) from public.items where active),
    'owned', coalesce((select jsonb_object_agg(item_id, n) from (select item_id, count(*) n from public.player_items where player_id = p_player group by item_id) q), '{}'::jsonb),
    'levels', coalesce((select jsonb_object_agg(item_id, n) from (select item_id, max(level) n from public.player_items where player_id = p_player group by item_id) q), '{}'::jsonb),
    'opened', (select count(*) from public.case_openings where player_id = p_player),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('caseId', o.case_id, 'itemId', o.item_id, 'at', o.created_at) order by o.id desc)
      from (select * from public.case_openings where player_id = p_player order by id desc limit 10) o), '[]'::jsonb),
    'fair', jsonb_build_object(
      'serverSeedHash', s.server_seed_hash, 'clientSeed', s.client_seed, 'nonce', s.nonce,
      'revealed', case when r.id is null then null else jsonb_build_object(
        'serverSeed', r.server_seed, 'serverSeedHash', r.server_seed_hash, 'clientSeed', r.client_seed,
        'openings', coalesce((select jsonb_agg(jsonb_build_object('nonce', o.nonce, 'caseId', o.case_id, 'itemId', o.item_id,
            'roll', o.roll, 'pool', o.pool, 'odds', public.case_odds_json(o.case_id, o.odds_version)) order by o.nonce desc)
          from (select * from public.case_openings where seed_id = r.id order by nonce desc limit 20) o), '[]'::jsonb),
        'rounds', coalesce((select jsonb_agg(jsonb_build_object('nonce', g.nonce, 'game', g.game, 'roll', g.roll, 'result', g.result,
            'itemId', g.item_id, 'params', g.params) order by g.nonce desc)
          from (select * from public.game_rounds where seed_id = r.id order by nonce desc limit 30) g), '[]'::jsonb)) end)
  );
end $$;

revoke execute on function
  public.tier(text, integer), public.round_json(public.game_rounds), public.reward_round(uuid, bigint),
  public.settle_multiplier(uuid, bigint, boolean), public.settle_expired(uuid), public.mini_info(uuid, text),
  public.mini_state(uuid, text), public.play_mini(uuid, text, text, uuid), public.mult_start(uuid, uuid),
  public.mult_update(uuid, bigint, boolean), public.get_wheel(uuid), public.spin_wheel(uuid, uuid),
  public.get_inventory(uuid), public.upgrade_item(uuid, bigint, bigint[], uuid)
from public, anon, authenticated;
grant execute on function
  public.tier(text, integer), public.round_json(public.game_rounds), public.reward_round(uuid, bigint),
  public.settle_multiplier(uuid, bigint, boolean), public.settle_expired(uuid), public.mini_info(uuid, text),
  public.mini_state(uuid, text), public.play_mini(uuid, text, text, uuid), public.mult_start(uuid, uuid),
  public.mult_update(uuid, bigint, boolean), public.get_wheel(uuid), public.spin_wheel(uuid, uuid),
  public.get_inventory(uuid), public.upgrade_item(uuid, bigint, bigint[], uuid)
to service_role;