-- Private Durak tables for 2–5 players, with no automatic turn or reconnect timeout.
create table public.durak_rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[0-9A-F]{12}$')
);
create table public.durak_members (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.durak_rooms(id) on delete cascade,
  player_id uuid not null unique references public.players(id) on delete cascade,
  joined_at timestamptz not null default clock_timestamp()
);
create table public.durak_matches (
  room_id uuid primary key references public.durak_rooms(id) on delete cascade,
  id uuid not null,
  seats uuid[] not null check (cardinality(seats) between 2 and 5),
  board jsonb not null,
  version integer not null default 0,
  loser integer check (loser between -1 and cardinality(seats)-1)
);
create index durak_members_room on public.durak_members(room_id,joined_at,id);

alter table public.durak_rooms enable row level security;
alter table public.durak_members enable row level security;
alter table public.durak_matches enable row level security;
revoke all on public.durak_rooms,public.durak_members,public.durak_matches from public,anon,authenticated;

-- Never return opponents' hands or the ordered stock. The bottom trump card is public.
create function public.durak_view(p_player uuid) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_build_object('room',(
    select jsonb_build_object(
      'code',r.code,'membershipId',mine.id,'capacity',5,
      'members',(
        select jsonb_agg(jsonb_build_object('name',m.first_name,'me',m.player_id=p_player,'host',m.pos=1) order by m.pos)
        from (
          select x.player_id,p.first_name,row_number() over (order by x.joined_at,x.id) pos
          from public.durak_members x join public.players p on p.id=x.player_id where x.room_id=r.id
        ) m
      ),
      'match',case when ma.id is null or seat.mine is null then null else jsonb_build_object(
        'id',ma.id,'version',ma.version,'loser',ma.loser,'mySeat',seat.mine-1,
        'hand',ma.board->'hands'->(seat.mine-1),'trump',ma.board->>'trump',
        'trumpCard',case when jsonb_array_length(ma.board->'deck')>0 then ma.board->'trumpCard' end,
        'variant',ma.board->>'variant','limit',(ma.board->>'limit')::int,
        'attacker',(ma.board->>'attacker')::int,'defender',(ma.board->>'defender')::int,
        'table',ma.board->'table','deckCount',jsonb_array_length(ma.board->'deck'),
        'seats',(
          select jsonb_agg(jsonb_build_object('name',coalesce(p.first_name,'Игрок'),
            'count',jsonb_array_length(ma.board->'hands'->(x.pos::int-1)),
            'me',x.player_id=p_player) order by x.pos)
          from unnest(ma.seats) with ordinality x(player_id,pos) left join public.players p on p.id=x.player_id
        )
      ) end
    )
    from public.durak_members mine join public.durak_rooms r on r.id=mine.room_id
    left join public.durak_matches ma on ma.room_id=r.id
    left join lateral (select array_position(ma.seats,p_player) mine) seat on true
    where mine.player_id=p_player
  ));
$$;

create function public.durak_lobby(p_player uuid) returns jsonb
language sql stable set search_path='' as $$ select public.durak_view(p_player); $$;

create function public.durak_create(p_player uuid) returns jsonb
language plpgsql set search_path='' as $$
declare v_room uuid;
begin
  perform 1 from public.players where id=p_player for update;
  if not found then raise exception 'player_not_found'; end if;
  if exists(select 1 from public.durak_members where player_id=p_player) then return public.durak_view(p_player); end if;
  loop
    insert into public.durak_rooms(code) values(upper(encode(extensions.gen_random_bytes(6),'hex')))
      on conflict(code) do nothing returning id into v_room;
    exit when found;
  end loop;
  insert into public.durak_members(room_id,player_id) values(v_room,p_player);
  return public.durak_view(p_player);
end $$;

create function public.durak_join(p_player uuid,p_code text) returns jsonb
language plpgsql set search_path='' as $$
declare v_room uuid; v_cur uuid;
begin
  if p_code is null or p_code !~ '^[0-9A-F]{12}$' then raise exception 'durak_bad_code'; end if;
  perform 1 from public.players where id=p_player for update;
  if not found then raise exception 'player_not_found'; end if;
  select room_id into v_cur from public.durak_members where player_id=p_player;
  if found then
    if exists(select 1 from public.durak_rooms where id=v_cur and code=p_code) then return public.durak_view(p_player); end if;
    raise exception 'durak_already_joined';
  end if;
  select id into v_room from public.durak_rooms where code=p_code for update;
  if not found then raise exception 'durak_room_not_found'; end if;
  if exists(select 1 from public.durak_matches where room_id=v_room and loser is null) then raise exception 'durak_match_active'; end if;
  if (select count(*) from public.durak_members where room_id=v_room)>=5 then raise exception 'durak_room_full'; end if;
  delete from public.durak_matches where room_id=v_room and loser is not null;
  insert into public.durak_members(room_id,player_id) values(v_room,p_player);
  return public.durak_view(p_player);
end $$;

create function public.durak_leave(p_player uuid,p_membership uuid) returns jsonb
language plpgsql set search_path='' as $$
declare v_room uuid;
begin
  perform 1 from public.players where id=p_player for update;
  select room_id into v_room from public.durak_members where id=p_membership and player_id=p_player;
  if not found then return public.durak_view(p_player); end if;
  perform 1 from public.durak_rooms where id=v_room for update;
  if exists(select 1 from public.durak_matches where room_id=v_room and loser is null) then raise exception 'durak_match_active'; end if;
  delete from public.durak_members where id=p_membership and player_id=p_player;
  delete from public.durak_rooms where id=v_room and not exists(select 1 from public.durak_members where room_id=v_room);
  return public.durak_view(p_player);
end $$;

create function public.durak_draw(p_board jsonb,p_seat integer,p_count integer) returns jsonb
language plpgsql set search_path='' as $$
declare i int; v_deck jsonb; v_path text[]:=array['hands',p_seat::text];
begin
  for i in 1..p_count loop
    v_deck:=p_board->'deck';
    exit when jsonb_array_length(v_deck)=0;
    p_board:=jsonb_set(p_board,v_path,(p_board#>v_path)||jsonb_build_array(v_deck->0));
    p_board:=jsonb_set(p_board,'{deck}',v_deck-0);
  end loop;
  return p_board;
end $$;

create function public.durak_start(p_player uuid,p_membership uuid,p_request uuid,p_variant text default 'throw-in') returns jsonb
language plpgsql set search_path='' as $$
declare v_room uuid; v_seats uuid[]; v_board jsonb; v_deck jsonb; v_trump jsonb; v_attack int; v_i int;
begin
  perform 1 from public.players where id=p_player for update;
  select room_id into v_room from public.durak_members where id=p_membership and player_id=p_player;
  perform 1 from public.durak_rooms where id=v_room for update;
  if not found then return public.durak_view(p_player); end if;
  if exists(select 1 from public.durak_matches where room_id=v_room and (loser is null or id=p_request)) then
    return public.durak_view(p_player);
  end if;
  select array_agg(player_id order by joined_at,id) into v_seats from public.durak_members where room_id=v_room;
  if v_seats[1] is distinct from p_player then raise exception 'durak_host_only'; end if;
  if cardinality(v_seats)<2 then raise exception 'durak_need_players'; end if;
  if p_variant is null or p_variant not in ('throw-in','transfer') then raise exception 'durak_bad_action'; end if;
  select jsonb_agg(jsonb_build_object('id',s||':'||r,'suit',s,'rank',r) order by gen_random_uuid()) into v_deck
    from unnest(array['clubs','diamonds','hearts','spades']) s(s) cross join generate_series(6,14) g(r);
  v_trump:=v_deck->-1;
  v_board:=jsonb_build_object('deck',v_deck,'trump',v_trump->>'suit','trumpCard',v_trump,
    'variant',p_variant,'limit',6,'hands',(select jsonb_agg('[]'::jsonb) from unnest(v_seats)),
    'table','[]'::jsonb,'attacker',0,'defender',1);
  for v_i in 0..cardinality(v_seats)-1 loop v_board:=public.durak_draw(v_board,v_i,6); end loop;
  select pos::int-1 into v_attack from jsonb_array_elements(v_board->'hands') with ordinality h(hand,pos)
    cross join lateral jsonb_array_elements(hand) c where c->>'suit'=v_trump->>'suit' order by (c->>'rank')::int limit 1;
  v_attack:=coalesce(v_attack,0);
  v_board:=jsonb_set(v_board,'{attacker}',to_jsonb(v_attack));
  v_board:=jsonb_set(v_board,'{defender}',to_jsonb((v_attack+1)%cardinality(v_seats)));
  insert into public.durak_matches(room_id,id,seats,board) values(v_room,p_request,v_seats,v_board)
    on conflict(room_id) do update set id=excluded.id,seats=excluded.seats,board=excluded.board,version=0,loser=null;
  return public.durak_view(p_player);
end $$;

create function public.durak_move(
  p_player uuid,p_match uuid,p_version integer,p_action text,p_card text default null
) returns jsonb language plpgsql set search_path='' as $$
declare
  v_room uuid; m public.durak_matches; b jsonb; v_seat int; v_def int; v_att int;
  v_tab jsonb; v_card jsonb; v_pair jsonb; v_index int; v_count int; v_uncovered int;
  v_next int; v_i int; v_offset int; v_active int[]; v_loser int; v_limit int;
begin
  select room_id into v_room from public.durak_members where player_id=p_player;
  perform 1 from public.durak_rooms where id=v_room for update;
  if not found then return public.durak_view(p_player); end if;
  select * into m from public.durak_matches where room_id=v_room;
  if not found or m.id is distinct from p_match or m.version is distinct from p_version or m.loser is not null then
    return public.durak_view(p_player);
  end if;
  v_seat:=array_position(m.seats,p_player)-1;
  if v_seat is null then raise exception 'durak_wrong_turn'; end if;
  b:=m.board; v_def:=(b->>'defender')::int; v_att:=(b->>'attacker')::int;
  v_tab:=b->'table'; v_count:=cardinality(m.seats);
  v_limit:=(b->>'limit')::int;
  select count(*) into v_uncovered from jsonb_array_elements(v_tab) x where x->'defense'='null'::jsonb;

  if p_action in ('attack','throw','defend','transfer') then
    if (p_action='attack' and (v_seat<>v_att or jsonb_array_length(v_tab)>0))
      or (p_action='throw' and (v_seat=v_def or jsonb_array_length(v_tab)=0))
      or (p_action in ('defend','transfer') and (v_seat<>v_def or v_uncovered=0)) then
      raise exception 'durak_wrong_turn';
    end if;
    select x.card,x.pos::int-1 into v_card,v_index
      from jsonb_array_elements(b->'hands'->v_seat) with ordinality as x(card,pos)
      where x.card->>'id'=p_card;
    if not found then raise exception 'durak_bad_card'; end if;
    if p_action='defend' then
      select pos::int-1 into v_i from jsonb_array_elements(v_tab) with ordinality x(pair,pos)
        where pair->'defense'='null'::jsonb order by pos limit 1;
      v_pair:=v_tab->v_i;
      if not ((v_card->>'suit'=v_pair->'attack'->>'suit' and (v_card->>'rank')::int>(v_pair->'attack'->>'rank')::int)
        or (v_card->>'suit'=b->>'trump' and v_pair->'attack'->>'suit'<>b->>'trump')) then
        raise exception 'durak_cannot_beat';
      end if;
      v_tab:=jsonb_set(v_tab,array[v_i::text,'defense'],v_card);
    else
      if p_action='transfer' then
        if b->>'variant' is distinct from 'transfer' or v_uncovered<>jsonb_array_length(v_tab)
          or exists(select 1 from jsonb_array_elements(v_tab) x where x->'attack'->>'rank'<>v_card->>'rank') then
          raise exception 'durak_cannot_transfer';
        end if;
        for v_offset in 1..v_count-1 loop
          v_next:=(v_def+v_offset)%v_count;
          exit when jsonb_array_length(b->'hands'->v_next)>0;
        end loop;
        v_limit:=least(6,jsonb_array_length(b->'hands'->v_next));
        b:=jsonb_set(b,'{attacker}',to_jsonb(v_def));
        b:=jsonb_set(b,'{defender}',to_jsonb(v_next));
        b:=jsonb_set(b,'{limit}',to_jsonb(v_limit));
      elsif p_action='throw' and not exists(select 1 from jsonb_array_elements(v_tab) x
        where x->'attack'->>'rank'=v_card->>'rank' or x->'defense'->>'rank'=v_card->>'rank') then
        raise exception 'durak_bad_card';
      end if;
      if jsonb_array_length(v_tab)>=v_limit then raise exception 'durak_table_full'; end if;
      v_tab:=v_tab||jsonb_build_array(jsonb_build_object('attack',v_card,'defense',null));
    end if;
    b:=jsonb_set(b,array['hands',v_seat::text],(b->'hands'->v_seat)-v_index);
    b:=jsonb_set(b,'{table}',v_tab);
  elsif p_action in ('take','finish') then
    if (p_action='take' and (v_seat<>v_def or v_uncovered=0))
      or (p_action='finish' and (v_seat<>v_att or v_uncovered>0 or jsonb_array_length(v_tab)=0)) then
      raise exception 'durak_wrong_turn';
    end if;
    if p_action='take' then
      for v_pair in select value from jsonb_array_elements(v_tab) loop
        b:=jsonb_set(b,array['hands',v_def::text],(b->'hands'->v_def)||jsonb_build_array(v_pair->'attack'));
        if v_pair->'defense'<>'null'::jsonb then
          b:=jsonb_set(b,array['hands',v_def::text],(b->'hands'->v_def)||jsonb_build_array(v_pair->'defense'));
        end if;
      end loop;
    end if;
    b:=jsonb_set(b,'{table}','[]'::jsonb);
    for v_offset in 0..v_count-1 loop
      v_i:=(v_att+v_offset)%v_count;
      if v_i<>v_def then b:=public.durak_draw(b,v_i,6-jsonb_array_length(b->'hands'->v_i)); end if;
    end loop;
    b:=public.durak_draw(b,v_def,6-jsonb_array_length(b->'hands'->v_def));
    select coalesce(array_agg(pos::int-1 order by pos),'{}') into v_active
      from jsonb_array_elements(b->'hands') with ordinality x(hand,pos) where jsonb_array_length(hand)>0;
    if jsonb_array_length(b->'deck')=0 and cardinality(v_active)<=1 then
      -- -1 means a draw (the last two players cleared their hands together).
      v_loser:=coalesce(v_active[1],-1);
    else
      for v_offset in (case when p_action='take' then 1 else 0 end)..v_count loop
        v_next:=(v_def+v_offset)%v_count;
        exit when v_next=any(v_active);
      end loop;
      for v_offset in 1..v_count-1 loop
        v_i:=(v_next+v_offset)%v_count;
        exit when v_i=any(v_active);
      end loop;
      b:=jsonb_set(b,'{attacker}',to_jsonb(v_next));
      b:=jsonb_set(b,'{defender}',to_jsonb(v_i));
      b:=jsonb_set(b,'{limit}',to_jsonb(least(6,jsonb_array_length(b->'hands'->v_i))));
    end if;
  else
    raise exception 'durak_bad_action';
  end if;
  update public.durak_matches set board=b,version=version+1,loser=v_loser where room_id=v_room;
  return public.durak_view(p_player);
end $$;

revoke all on function public.durak_view(uuid),public.durak_lobby(uuid),public.durak_create(uuid),public.durak_join(uuid,text),public.durak_leave(uuid,uuid),public.durak_start(uuid,uuid,uuid,text),public.durak_draw(jsonb,integer,integer),public.durak_move(uuid,uuid,integer,text,text) from public,anon,authenticated;
grant execute on function public.durak_view(uuid),public.durak_lobby(uuid),public.durak_create(uuid),public.durak_join(uuid,text),public.durak_leave(uuid,uuid),public.durak_start(uuid,uuid,uuid,text),public.durak_draw(jsonb,integer,integer),public.durak_move(uuid,uuid,integer,text,text) to service_role;
