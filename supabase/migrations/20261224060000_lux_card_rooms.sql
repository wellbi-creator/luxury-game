-- LUX CARDS: private rooms and server-owned matches. No stakes, rewards or rating.
create table public.lux_card_rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[0-9A-F]{12}$'),
  created_at timestamptz not null default now()
);

create table public.lux_card_room_members (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.lux_card_rooms(id) on delete cascade,
  player_id uuid not null unique references public.players(id) on delete cascade,
  joined_at timestamptz not null default clock_timestamp(),
  seen_at timestamptz not null default clock_timestamp()
);
create index lux_card_members_room on public.lux_card_room_members(room_id, joined_at, id);

create table public.lux_card_matches (
  room_id uuid primary key references public.lux_card_rooms(id) on delete cascade,
  id uuid not null,
  seats uuid[] not null check (cardinality(seats) between 2 and 4),
  board jsonb not null,
  version integer not null default 0,
  due_at timestamptz not null,
  winner integer,
  last_action text not null default 'start'
);

alter table public.lux_card_rooms enable row level security;
alter table public.lux_card_room_members enable row level security;
alter table public.lux_card_matches enable row level security;
revoke all on public.lux_card_rooms, public.lux_card_room_members, public.lux_card_matches from public, anon, authenticated;

create function public.lux_card_view(p_player uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('serverNow', statement_timestamp(), 'room', (
    select jsonb_build_object(
      'code', r.code, 'membershipId', mine.id, 'capacity', 4,
      'members', (select jsonb_agg(jsonb_build_object(
          'name', m.first_name, 'me', m.player_id = p_player, 'host', m.pos = 1,
          'returnBy', m.seen_at + interval '60 seconds'
        ) order by m.pos) from (
          select x.player_id, x.seen_at, p.first_name, row_number() over (order by x.joined_at, x.id) as pos
          from public.lux_card_room_members x join public.players p on p.id = x.player_id
          where x.room_id = r.id
        ) m),
      'match', case when m.id is not null and seat.mine is not null then jsonb_build_object(
        'id', m.id, 'version', m.version, 'dueAt', m.due_at, 'winner', m.winner, 'lastAction', m.last_action,
        'turn', (m.board->>'turn')::int, 'direction', (m.board->>'direction')::int,
        'mySeat', seat.mine - 1, 'hand', m.board->'hands'->(seat.mine - 1),
        'top', m.board->'discard'->0, 'symbol', m.board->>'symbol',
        'seats', (select jsonb_agg(jsonb_build_object(
          'name', coalesce(p.first_name, 'Игрок'), 'count', jsonb_array_length(m.board->'hands'->(x.pos::int - 1)),
          'me', x.player_id = p_player, 'returnBy', z.seen_at + interval '60 seconds'
        ) order by x.pos) from unnest(m.seats) with ordinality x(player_id, pos)
        left join public.players p on p.id = x.player_id
        left join public.lux_card_room_members z on z.room_id = r.id and z.player_id = x.player_id)
      ) end
    ) from public.lux_card_room_members mine join public.lux_card_rooms r on r.id = mine.room_id
      left join public.lux_card_matches m on m.room_id = r.id
      left join lateral (select array_position(m.seats, p_player) as mine) seat on true
    where mine.player_id = p_player
  ));
$$;

-- Draw from the front. When the pile is spent, recycle all but the top discard.
create function public.lux_card_draw(p_board jsonb, p_seat integer, p_n integer) returns jsonb
language plpgsql set search_path = '' as $$
declare i int; v_deck jsonb; v_hand_path text[] := array['hands', p_seat::text];
begin
  for i in 1..p_n loop
    v_deck := p_board->'deck';
    if jsonb_array_length(v_deck) = 0 then
      select coalesce(jsonb_agg(card order by gen_random_uuid()), '[]'::jsonb) into v_deck
      from jsonb_array_elements((p_board->'discard') - 0) as d(card);
      if jsonb_array_length(v_deck) = 0 then exit; end if;
      p_board := jsonb_set(p_board, '{discard}', jsonb_build_array(p_board->'discard'->0));
    end if;
    p_board := jsonb_set(p_board, v_hand_path, (p_board #> v_hand_path) || jsonb_build_array(v_deck->0));
    p_board := jsonb_set(p_board, '{deck}', v_deck - 0);
  end loop;
  return p_board;
end $$;

create function public.lux_card_next(p_turn integer, p_direction integer, p_steps integer, p_seats integer) returns integer
language sql immutable set search_path = '' as $$
  select ((p_turn + p_direction * p_steps + p_seats) % p_seats);
$$;

-- Caller holds the room row lock. Timeout is settled once, on the next request.
create function public.lux_card_expire(p_room uuid) returns void
language plpgsql set search_path = '' as $$
declare m public.lux_card_matches; v_board jsonb; v_turn int;
begin
  select * into m from public.lux_card_matches where room_id = p_room;
  if not found or m.winner is not null or m.due_at > clock_timestamp() then return; end if;
  v_turn := (m.board->>'turn')::int;
  v_board := public.lux_card_draw(m.board, v_turn, 1);
  update public.lux_card_matches set
    board = jsonb_set(v_board, '{turn}', to_jsonb(public.lux_card_next(v_turn, (v_board->>'direction')::int, 1, cardinality(m.seats)))),
    due_at = clock_timestamp() + interval '30 seconds', version = version + 1, last_action = 'timeout'
  where room_id = p_room;
end $$;

create function public.lux_card_lobby(p_player uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare v_room uuid;
begin
  select room_id into v_room from public.lux_card_room_members where player_id = p_player;
  if found then
    perform 1 from public.lux_card_rooms where id = v_room for update;
    update public.lux_card_room_members set seen_at = clock_timestamp()
      where room_id = v_room and player_id = p_player and seen_at <= clock_timestamp() - interval '5 seconds';
    perform public.lux_card_expire(v_room);
  end if;
  return public.lux_card_view(p_player);
end $$;

create function public.lux_card_create(p_player uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare v_room uuid;
begin
  perform 1 from public.players where id = p_player for update;
  if not found then raise exception 'player_not_found'; end if;
  if exists (select 1 from public.lux_card_room_members where player_id = p_player) then
    return public.lux_card_view(p_player);
  end if;
  loop
    insert into public.lux_card_rooms(code) values (upper(encode(extensions.gen_random_bytes(6), 'hex')))
      on conflict (code) do nothing returning id into v_room;
    exit when found;
  end loop;
  insert into public.lux_card_room_members(room_id, player_id) values (v_room, p_player);
  return public.lux_card_view(p_player);
end $$;

create function public.lux_card_join(p_player uuid, p_code text) returns jsonb
language plpgsql set search_path = '' as $$
declare v_room uuid; v_current uuid;
begin
  if p_code is null or p_code !~ '^[0-9A-F]{12}$' then raise exception 'lux_room_bad_code'; end if;
  perform 1 from public.players where id = p_player for update;
  if not found then raise exception 'player_not_found'; end if;
  select room_id into v_current from public.lux_card_room_members where player_id = p_player;
  if v_current is not null then
    if exists (select 1 from public.lux_card_rooms where id = v_current and code = p_code) then
      return public.lux_card_view(p_player);
    end if;
    raise exception 'lux_room_already_joined';
  end if;
  select id into v_room from public.lux_card_rooms where code = p_code for update;
  if not found then raise exception 'lux_room_not_found'; end if;
  if exists (select 1 from public.lux_card_matches where room_id = v_room and winner is null) then
    raise exception 'lux_room_in_match';
  end if;
  if (select count(*) from public.lux_card_room_members where room_id = v_room) >= 4 then
    raise exception 'lux_room_full';
  end if;
  insert into public.lux_card_room_members(room_id, player_id) values (v_room, p_player);
  return public.lux_card_view(p_player);
end $$;

create function public.lux_card_leave(p_player uuid, p_membership uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare v_room uuid;
begin
  perform 1 from public.players where id = p_player for update;
  select room_id into v_room from public.lux_card_room_members where id = p_membership and player_id = p_player;
  if not found then return public.lux_card_view(p_player); end if;
  perform 1 from public.lux_card_rooms where id = v_room for update;
  if exists (select 1 from public.lux_card_matches where room_id = v_room and winner is null) then
    raise exception 'lux_room_in_match';
  end if;
  delete from public.lux_card_room_members where id = p_membership and player_id = p_player;
  delete from public.lux_card_rooms where id = v_room and not exists (
    select 1 from public.lux_card_room_members where room_id = v_room
  );
  return public.lux_card_view(p_player);
end $$;

revoke all on function public.lux_card_lobby(uuid), public.lux_card_create(uuid), public.lux_card_join(uuid, text), public.lux_card_leave(uuid, uuid) from public, anon, authenticated;
grant execute on function public.lux_card_lobby(uuid), public.lux_card_create(uuid), public.lux_card_join(uuid, text), public.lux_card_leave(uuid, uuid) to service_role;

create function public.lux_card_start(p_player uuid, p_membership uuid, p_request uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare v_room uuid; v_seats uuid[]; v_board jsonb; v_top jsonb; v_deck jsonb; i int;
begin
  select room_id into v_room from public.lux_card_room_members where player_id = p_player and id = p_membership;
  perform 1 from public.lux_card_rooms where id = v_room for update;
  if not found then return public.lux_card_view(p_player); end if;
  if not exists (select 1 from public.lux_card_room_members where room_id = v_room and player_id = p_player and id = p_membership) then
    return public.lux_card_view(p_player);
  end if;
  if p_request is null then raise exception 'lux_card_illegal'; end if;
  if exists (select 1 from public.lux_card_matches where room_id = v_room and (winner is null or id = p_request)) then
    return public.lux_card_view(p_player);
  end if;
  select array_agg(player_id order by joined_at, id) into v_seats from public.lux_card_room_members where room_id = v_room;
  if v_seats[1] <> p_player then raise exception 'lux_card_host_only'; end if;
  if cardinality(v_seats) < 2 then raise exception 'lux_card_need_players'; end if;
  select jsonb_agg(jsonb_build_object('id', code, 'symbol', symbol, 'kind', kind, 'number', n) order by gen_random_uuid())
    into v_deck from (
      select symbol || ':' || n || ':' || copy as code, symbol, 'number' as kind, n
      from unnest(array['sun','moon','gem','crown']) s(symbol) cross join generate_series(0,9) a(n) cross join generate_series(1,2) c(copy)
      union all
      select symbol || ':' || kind, symbol, kind, null from unnest(array['sun','moon','gem','crown']) s(symbol)
        cross join unnest(array['skip','reverse','plus2']) k(kind)
      union all
      select 'wild:' || copy, null, 'wild', null from generate_series(1,4) c(copy)
    ) cards;
  select card, pos::int - 1 into v_top, i from jsonb_array_elements(v_deck) with ordinality d(card,pos)
    where card->>'kind' = 'number' order by pos limit 1;
  v_board := jsonb_build_object('deck', v_deck - i, 'discard', jsonb_build_array(v_top), 'symbol', v_top->>'symbol',
    'turn', 0, 'direction', 1, 'hands', (select jsonb_agg('[]'::jsonb) from unnest(v_seats)));
  for i in 0..cardinality(v_seats)-1 loop
    v_board := public.lux_card_draw(v_board, i, 7);
  end loop;
  insert into public.lux_card_matches(room_id,id,seats,board,due_at)
    values(v_room,p_request,v_seats,v_board,clock_timestamp() + interval '30 seconds')
    on conflict(room_id) do update set id=excluded.id, seats=excluded.seats, board=excluded.board, due_at=excluded.due_at,
      version=0, winner=null, last_action='start';
  return public.lux_card_view(p_player);
end $$;

create function public.lux_card_move(p_player uuid, p_match uuid, p_version integer, p_card text, p_symbol text) returns jsonb
language plpgsql set search_path = '' as $$
declare v_room uuid; m public.lux_card_matches; v_board jsonb; v_turn int; v_seat int; v_dir int;
  v_index int; v_steps int := 1; v_winner int := null; v_hand_path text[]; v_card jsonb; v_top jsonb; v_kind text;
begin
  select room_id into v_room from public.lux_card_room_members where player_id = p_player;
  perform 1 from public.lux_card_rooms where id = v_room for update;
  if not found or not exists (select 1 from public.lux_card_room_members where room_id = v_room and player_id = p_player) then
    return public.lux_card_view(p_player);
  end if;
  perform public.lux_card_expire(v_room);
  select * into m from public.lux_card_matches where room_id = v_room;
  if not found or m.winner is not null or m.id is distinct from p_match or m.version is distinct from p_version then
    return public.lux_card_view(p_player);
  end if;
  v_seat := array_position(m.seats, p_player) - 1;
  v_board := m.board; v_turn := (v_board->>'turn')::int; v_dir := (v_board->>'direction')::int;
  if v_seat is distinct from v_turn then raise exception 'lux_card_not_turn'; end if;
  if p_card is null and p_symbol is null then
    v_board := public.lux_card_draw(v_board, v_seat, 1);
    v_kind := 'draw';
  else
    v_hand_path := array['hands',v_seat::text];
    select card, pos::int - 1 into v_card, v_index from jsonb_array_elements(v_board #> v_hand_path) with ordinality h(card, pos)
      where card->>'id' = p_card;
    if not found then raise exception 'lux_card_illegal'; end if;
    v_kind := v_card->>'kind'; v_top := v_board->'discard'->0;
    if v_kind = 'wild' then
      if p_symbol is null or p_symbol not in ('sun','moon','gem','crown') then raise exception 'lux_card_illegal'; end if;
    elsif p_symbol is not null or not coalesce(v_card->>'symbol' = v_board->>'symbol'
      or (v_kind = 'number' and v_top->>'kind' = 'number' and v_card->>'number' = v_top->>'number'), false) then
      raise exception 'lux_card_illegal';
    end if;
    v_board := jsonb_set(v_board, v_hand_path, (v_board #> v_hand_path) - v_index);
    v_board := jsonb_set(v_board, '{discard}', jsonb_build_array(v_card) || (v_board->'discard'));
    v_board := jsonb_set(v_board, '{symbol}', to_jsonb(coalesce(p_symbol,v_card->>'symbol')));
    if jsonb_array_length(v_board #> v_hand_path) = 0 then v_winner := v_seat;
    elsif v_kind = 'skip' then v_steps := 2;
    elsif v_kind = 'reverse' then
      v_dir := -v_dir;
      if cardinality(m.seats) = 2 then v_steps := 2; end if;
    elsif v_kind = 'plus2' then
      v_board := public.lux_card_draw(v_board, public.lux_card_next(v_turn,v_dir,1,cardinality(m.seats)),2);
      v_steps := 2;
    end if;
  end if;
  update public.lux_card_matches set
    board = v_board || jsonb_build_object('turn', public.lux_card_next(v_turn,v_dir,v_steps,cardinality(m.seats)), 'direction',v_dir),
    winner = v_winner, version = version + 1, due_at = clock_timestamp() + interval '30 seconds', last_action = v_kind
    where room_id = v_room;
  return public.lux_card_view(p_player);
end $$;

revoke all on function public.lux_card_view(uuid), public.lux_card_draw(jsonb,integer,integer), public.lux_card_next(integer,integer,integer,integer), public.lux_card_expire(uuid), public.lux_card_start(uuid,uuid,uuid), public.lux_card_move(uuid,uuid,integer,text,text) from public, anon, authenticated;
grant execute on function public.lux_card_view(uuid), public.lux_card_draw(jsonb,integer,integer), public.lux_card_next(integer,integer,integer,integer), public.lux_card_expire(uuid), public.lux_card_start(uuid,uuid,uuid), public.lux_card_move(uuid,uuid,integer,text,text) to service_role;
