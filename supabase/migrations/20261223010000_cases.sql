-- LUXURY, этап 4: кейсы, коллекция и честный (Provably Fair) результат.

create table public.items (
  id       text primary key,
  name     text not null,
  kind     text not null,
  shape    text not null,
  rarity   text not null check (rarity in ('common','uncommon','rare','epic','legendary','mythic')),
  item_set text not null default 'core',
  active   boolean not null default true
);

create table public.cases (
  id           text primary key,
  name         text not null,
  description  text not null,
  price        integer not null check (price >= 0),
  item_set     text not null default 'core',
  odds_version integer not null default 1,
  sort         integer not null default 0,
  active       boolean not null default true
);

-- Шансы в долях из 10 000. Изменение шансов = новая версия.
create table public.case_odds (
  case_id text not null references public.cases(id),
  version integer not null,
  rarity  text not null,
  weight  integer not null check (weight >= 0),
  primary key (case_id, version, rarity)
);

create table public.fair_seeds (
  id               bigint generated always as identity primary key,
  player_id        uuid not null references public.players(id) on delete cascade,
  server_seed      text not null,
  server_seed_hash text not null,
  client_seed      text not null,
  nonce            integer not null default 0,
  created_at       timestamptz not null default now(),
  revealed_at      timestamptz
);
create unique index fair_seeds_active on public.fair_seeds (player_id) where revealed_at is null;

create table public.case_openings (
  id           bigint generated always as identity primary key,
  player_id    uuid not null references public.players(id) on delete cascade,
  case_id      text not null references public.cases(id),
  request_id   uuid not null,
  price        integer not null,
  item_id      text not null references public.items(id),
  seed_id      bigint not null references public.fair_seeds(id),
  nonce        integer not null,
  roll         integer not null,
  odds_version integer not null,
  pool         text[] not null,
  game_day     date not null,
  created_at   timestamptz not null default now(),
  unique (player_id, request_id)
);
create unique index case_openings_free_once on public.case_openings (player_id, case_id, game_day) where price = 0;
create index case_openings_player on public.case_openings (player_id, id desc);

create table public.player_items (
  id         bigint generated always as identity primary key,
  player_id  uuid not null references public.players(id) on delete cascade,
  item_id    text not null references public.items(id),
  level      integer not null default 1,
  opening_id bigint references public.case_openings(id),
  created_at timestamptz not null default now()
);
create index player_items_player on public.player_items (player_id, item_id);

alter table public.items         enable row level security;
alter table public.cases         enable row level security;
alter table public.case_odds     enable row level security;
alter table public.fair_seeds    enable row level security;
alter table public.case_openings enable row level security;
alter table public.player_items  enable row level security;
revoke all on public.items, public.cases, public.case_odds, public.fair_seeds, public.case_openings, public.player_items from anon, authenticated;

insert into public.cases (id, name, description, price, item_set, sort) values
  ('daily',     'Daily',     'Бесплатно раз в день',            0,    'core',   0),
  ('standard',  'Standard',  'Базовая коллекция',               100,  'core',   1),
  ('premium',   'Premium',   'Шанс редких предметов выше',      300,  'core',   2),
  ('rare',      'Rare',      'Упор на Rare и выше',             600,  'core',   3),
  ('seasonal',  'Seasonal',  'Зимняя коллекция',                800,  'winter', 4),
  ('epic',      'Epic',      'Без Common',                      1000, 'core',   5),
  ('legendary', 'Legendary', 'Только Rare, Epic и Legendary',   1800, 'core',   6);

insert into public.case_odds (case_id, version, rarity, weight)
select v.case_id, 1, r.rarity, v.w[r.n]
from (values
  ('daily',     array[7500,2000,450,45,5]),
  ('standard',  array[6500,2500,800,180,20]),
  ('premium',   array[3500,3500,2000,800,200]),
  ('rare',      array[1500,3000,3700,1400,400]),
  ('seasonal',  array[1000,3000,4000,1600,400]),
  ('epic',      array[0,2000,4500,2800,700]),
  ('legendary', array[0,0,4500,4200,1300])
) v(case_id, w),
unnest(array['common','uncommon','rare','epic','legendary']) with ordinality r(rarity, n);

insert into public.items (id, name, kind, shape, rarity, item_set) values
  ('c01','Бронзовый жетон','Жетон','coin','common','core'),
  ('c02','Графитовая рамка','Рамка','frame','common','core'),
  ('c03','Матовая рубашка','Рубашка карт','card','common','core'),
  ('c04','Медный герб','Эмблема','shield','common','core'),
  ('c05','Дымчатый кварц','Самоцвет','gem','common','core'),
  ('c06','Тихая звезда','Значок','star','common','core'),
  ('c07','Уголь и латунь','Баннер','banner','common','core'),
  ('u01','Серебряный жетон','Жетон','coin','uncommon','core'),
  ('u02','Нефритовый герб','Эмблема','shield','uncommon','core'),
  ('u03','Изумрудная грань','Самоцвет','gem','uncommon','core'),
  ('u04','Мятная рубашка','Рубашка карт','card','uncommon','core'),
  ('u05','Лесной баннер','Баннер','banner','uncommon','core'),
  ('r01','Сапфировая грань','Самоцвет','gem','rare','core'),
  ('r02','Лазурная рамка','Рамка','frame','rare','core'),
  ('r03','Ночной герб','Эмблема','shield','rare','core'),
  ('r04','Полярная звезда','Значок','star','rare','core'),
  ('e01','Аметистовая корона','Корона','crown','epic','core'),
  ('e02','Бархатная рубашка','Рубашка карт','card','epic','core'),
  ('e03','Сумеречная рамка','Рамка','frame','epic','core'),
  ('l01','Золотая корона LUXURY','Корона','crown','legendary','core'),
  ('l02','Солнечный бриллиант','Самоцвет','gem','legendary','core'),
  ('w01','Снежный жетон','Жетон','coin','common','winter'),
  ('w02','Иней на стекле','Рамка','frame','common','winter'),
  ('w03','Зимняя рубашка','Рубашка карт','card','common','winter'),
  ('w04','Еловый знак','Значок','star','uncommon','winter'),
  ('w05','Ледяной герб','Эмблема','shield','uncommon','winter'),
  ('w06','Вьюга','Баннер','banner','uncommon','winter'),
  ('w07','Ледяной кристалл','Самоцвет','gem','rare','winter'),
  ('w08','Северное сияние','Баннер','banner','rare','winter'),
  ('w09','Морозная корона','Корона','crown','epic','winter'),
  ('w10','Звезда декабря','Значок','star','legendary','winter');

create function public.ensure_seed(p_player uuid, p_client_seed text default null) returns public.fair_seeds
language plpgsql set search_path = '' as $$
declare s public.fair_seeds; v_seed text;
begin
  select * into s from public.fair_seeds where player_id = p_player and revealed_at is null for update;
  if found then return s; end if;
  v_seed := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.fair_seeds (player_id, server_seed, server_seed_hash, client_seed)
  values (p_player, v_seed, encode(extensions.digest(v_seed, 'sha256'), 'hex'),
          coalesce(p_client_seed, encode(extensions.gen_random_bytes(8), 'hex')))
  returning * into s;
  return s;
end $$;

-- Равномерное число 0..n-1 из байтов HMAC без modulo bias.
create function public.fair_pick(p_hash bytea, p_offset integer, p_n integer) returns integer
language plpgsql immutable set search_path = '' as $$
declare v bigint; i integer; o integer; lim bigint := (4294967296 / p_n) * p_n;
begin
  for i in 0..3 loop
    o := p_offset + i * 4;
    v := get_byte(p_hash, o)::bigint * 16777216 + get_byte(p_hash, o+1) * 65536 + get_byte(p_hash, o+2) * 256 + get_byte(p_hash, o+3);
    exit when v < lim;
  end loop;
  return (v % p_n)::integer;
end $$;

create function public.case_odds_json(p_case text, p_version integer) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_object_agg(rarity, weight) from public.case_odds where case_id = p_case and version = p_version
$$;

create function public.get_cases(p_player uuid) returns jsonb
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
    'opened', (select count(*) from public.case_openings where player_id = p_player),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('caseId', o.case_id, 'itemId', o.item_id, 'at', o.created_at) order by o.id desc)
      from (select * from public.case_openings where player_id = p_player order by id desc limit 10) o), '[]'::jsonb),
    'fair', jsonb_build_object(
      'serverSeedHash', s.server_seed_hash, 'clientSeed', s.client_seed, 'nonce', s.nonce,
      'revealed', case when r.id is null then null else jsonb_build_object(
        'serverSeed', r.server_seed, 'serverSeedHash', r.server_seed_hash, 'clientSeed', r.client_seed,
        'openings', coalesce((select jsonb_agg(jsonb_build_object('nonce', o.nonce, 'caseId', o.case_id, 'itemId', o.item_id,
            'roll', o.roll, 'pool', o.pool, 'odds', public.case_odds_json(o.case_id, o.odds_version)) order by o.nonce desc)
          from (select * from public.case_openings where seed_id = r.id order by nonce desc limit 20) o), '[]'::jsonb)) end)
  );
end $$;

create function public.open_case(p_player uuid, p_case text, p_request uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare
  k public.cases; s public.fair_seeds; o public.case_openings;
  v_today date; v_balance bigint; v_hash bytea; v_roll integer; v_acc integer := 0;
  v_rarity text; v_pool text[]; v_item text; w record;
begin
  select lux_balance into v_balance from public.players where id = p_player for update;
  if not found then raise exception 'player_not_found'; end if;
  -- повтор того же запроса возвращает тот же предмет и ничего не списывает
  select * into o from public.case_openings where player_id = p_player and request_id = p_request;
  if not found then
    select * into k from public.cases where id = p_case and active;
    if not found then raise exception 'case_not_found'; end if;
    v_today := public.game_day();
    if k.price = 0 and exists (select 1 from public.case_openings where player_id = p_player and case_id = k.id and game_day = v_today) then
      raise exception 'daily_used';
    end if;
    if v_balance < k.price then raise exception 'insufficient_lux'; end if;
    s := public.ensure_seed(p_player);
    v_hash := extensions.hmac(s.client_seed || ':' || s.nonce, s.server_seed, 'sha256');
    v_roll := public.fair_pick(v_hash, 0, 10000);
    for w in select c.rarity, c.weight from public.case_odds c where c.case_id = k.id and c.version = k.odds_version
             order by array_position(array['common','uncommon','rare','epic','legendary'], c.rarity) loop
      v_acc := v_acc + w.weight;
      if v_roll < v_acc then v_rarity := w.rarity; exit; end if;
    end loop;
    v_pool := array(select id from public.items where item_set = k.item_set and rarity = v_rarity and active order by id);
    if coalesce(array_length(v_pool, 1), 0) = 0 then raise exception 'case_misconfigured'; end if;
    v_item := v_pool[public.fair_pick(v_hash, 16, array_length(v_pool, 1)) + 1];
    if k.price > 0 then perform public.apply_lux(p_player, -k.price, 'case_open', 'case:' || p_request); end if;
    insert into public.case_openings (player_id, case_id, request_id, price, item_id, seed_id, nonce, roll, odds_version, pool, game_day)
    values (p_player, k.id, p_request, k.price, v_item, s.id, s.nonce, v_roll, k.odds_version, v_pool, v_today)
    returning * into o;
    insert into public.player_items (player_id, item_id, opening_id) values (p_player, v_item, o.id);
    update public.fair_seeds set nonce = nonce + 1 where id = s.id;
  end if;
  return jsonb_build_object(
    'opening', jsonb_build_object('caseId', o.case_id, 'itemId', o.item_id),
    'cases', public.get_cases(p_player),
    'state', public.get_state(p_player));
end $$;

create function public.rotate_seed(p_player uuid, p_client_seed text) returns jsonb
language plpgsql set search_path = '' as $$
begin
  perform 1 from public.players where id = p_player for update;
  if p_client_seed is null or length(p_client_seed) not between 1 and 64 then raise exception 'bad_client_seed'; end if;
  update public.fair_seeds set revealed_at = now() where player_id = p_player and revealed_at is null;
  perform public.ensure_seed(p_player, p_client_seed);
  return public.get_cases(p_player);
end $$;

revoke execute on function
  public.ensure_seed(uuid, text), public.fair_pick(bytea, integer, integer), public.case_odds_json(text, integer),
  public.get_cases(uuid), public.open_case(uuid, text, uuid), public.rotate_seed(uuid, text)
from public, anon, authenticated;
grant execute on function
  public.ensure_seed(uuid, text), public.fair_pick(bytea, integer, integer), public.case_odds_json(text, integer),
  public.get_cases(uuid), public.open_case(uuid, text, uuid), public.rotate_seed(uuid, text)
to service_role;
