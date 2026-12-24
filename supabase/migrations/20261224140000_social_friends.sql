create table public.social_friend_requests (
  id uuid primary key default gen_random_uuid(),
  from_player uuid not null references public.players(id) on delete cascade,
  to_player uuid not null references public.players(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted','declined','cancelled')),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  check (from_player <> to_player)
);
create unique index social_one_pending_direction on public.social_friend_requests(from_player,to_player) where status='pending';
create index social_requests_inbox on public.social_friend_requests(to_player,created_at desc) where status='pending';
create index social_requests_outbox on public.social_friend_requests(from_player,created_at desc) where status='pending';

create table public.social_friendships (
  player_low uuid not null references public.players(id) on delete cascade,
  player_high uuid not null references public.players(id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  primary key(player_low,player_high),
  check(player_low < player_high)
);
create table public.social_blocks (
  blocker_id uuid not null references public.players(id) on delete cascade,
  blocked_id uuid not null references public.players(id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  primary key(blocker_id,blocked_id),
  check(blocker_id <> blocked_id)
);

alter table public.social_friend_requests enable row level security;
alter table public.social_friendships enable row level security;
alter table public.social_blocks enable row level security;
revoke all on public.social_friend_requests,public.social_friendships,public.social_blocks from public,anon,authenticated;

create function public.social_state(p_player uuid) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_build_object(
    'friends',coalesce((
      select jsonb_agg(jsonb_build_object('id',p.id,'publicId',p.public_id,'name',p.first_name,'username',p.username,'level',p.level,'rating',p.rating) order by p.first_name,p.public_id)
      from public.social_friendships f join public.players p on p.id=case when f.player_low=p_player then f.player_high else f.player_low end
      where p_player in (f.player_low,f.player_high) and not p.is_banned
    ),'[]'::jsonb),
    'incoming',coalesce((
      select jsonb_agg(jsonb_build_object('id',p.id,'requestId',r.id,'publicId',p.public_id,'name',p.first_name,'username',p.username,'level',p.level) order by r.created_at desc)
      from public.social_friend_requests r join public.players p on p.id=r.from_player
      where r.to_player=p_player and r.status='pending' and not p.is_banned
    ),'[]'::jsonb),
    'outgoing',coalesce((
      select jsonb_agg(jsonb_build_object('id',p.id,'requestId',r.id,'publicId',p.public_id,'name',p.first_name,'username',p.username,'level',p.level) order by r.created_at desc)
      from public.social_friend_requests r join public.players p on p.id=r.to_player
      where r.from_player=p_player and r.status='pending' and not p.is_banned
    ),'[]'::jsonb),
    'blocked',coalesce((
      select jsonb_agg(jsonb_build_object('id',p.id,'publicId',p.public_id,'name',p.first_name,'username',p.username) order by p.first_name,p.public_id)
      from public.social_blocks b join public.players p on p.id=b.blocked_id where b.blocker_id=p_player and not p.is_banned
    ),'[]'::jsonb)
  );
$$;

create function public.social_search(p_player uuid,p_query text) returns jsonb
language plpgsql stable set search_path='' as $$
declare q text:=btrim(coalesce(p_query,'')); v_result jsonb;
begin
  if length(q)<2 or length(q)>48 then return jsonb_build_object('players','[]'::jsonb); end if;
  select coalesce(jsonb_agg(x.item order by x.name,x.public_id),'[]'::jsonb) into v_result from (
    select p.first_name name,p.public_id,
      jsonb_build_object('id',p.id,'publicId',p.public_id,'name',p.first_name,'username',p.username,'level',p.level,'rating',p.rating,
        'relation',case
          when exists(select 1 from public.social_friendships f where f.player_low=least(p_player,p.id) and f.player_high=greatest(p_player,p.id)) then 'friend'
          when exists(select 1 from public.social_friend_requests r where r.from_player=p.id and r.to_player=p_player and r.status='pending') then 'incoming'
          when exists(select 1 from public.social_friend_requests r where r.from_player=p_player and r.to_player=p.id and r.status='pending') then 'outgoing'
          else 'none' end) item
    from public.players p
    where p.id<>p_player and not p.is_banned
      and (p.public_id ilike q||'%' or coalesce(p.username,'') ilike q||'%')
      and not exists(select 1 from public.social_blocks b where (b.blocker_id=p_player and b.blocked_id=p.id) or (b.blocker_id=p.id and b.blocked_id=p_player))
    order by p.first_name,p.public_id limit 20
  ) x;
  return jsonb_build_object('players',v_result);
end $$;

create function public.social_change(p_player uuid,p_action text,p_target uuid) returns jsonb
language plpgsql set search_path='' as $$
declare v_low uuid; v_high uuid; v_req public.social_friend_requests;
begin
  if p_action not in ('send','accept','decline','cancel','remove','block','unblock') then raise exception 'social_bad_action'; end if;
  if p_target is null or p_target=p_player then raise exception 'social_self'; end if;
  perform 1 from public.players where id in (p_player,p_target) order by id for update;
  if (select count(*) from public.players where id in (p_player,p_target))<>2 then raise exception 'social_player_not_found'; end if;
  if exists(select 1 from public.social_blocks b where (b.blocker_id=p_player and b.blocked_id=p_target) or (b.blocker_id=p_target and b.blocked_id=p_player)) and p_action not in ('unblock') then raise exception 'social_blocked'; end if;
  v_low:=least(p_player,p_target); v_high:=greatest(p_player,p_target);
  if p_action='send' then
    if exists(select 1 from public.social_friendships where player_low=v_low and player_high=v_high) then raise exception 'social_already_friends'; end if;
    if exists(select 1 from public.social_friend_requests where from_player=p_target and to_player=p_player and status='pending') then raise exception 'social_incoming_exists'; end if;
    insert into public.social_friend_requests(from_player,to_player) values(p_player,p_target) on conflict do nothing;
    if not found then raise exception 'social_request_exists'; end if;
  elsif p_action in ('accept','decline') then
    select * into v_req from public.social_friend_requests where from_player=p_target and to_player=p_player and status='pending' for update;
    if not found then raise exception 'social_request_missing'; end if;
    update public.social_friend_requests set status=case when p_action='accept' then 'accepted' else 'declined' end,updated_at=clock_timestamp() where id=v_req.id;
    if p_action='accept' then insert into public.social_friendships(player_low,player_high) values(v_low,v_high) on conflict do nothing; end if;
  elsif p_action='cancel' then
    update public.social_friend_requests set status='cancelled',updated_at=clock_timestamp() where from_player=p_player and to_player=p_target and status='pending';
    if not found then raise exception 'social_request_missing'; end if;
  elsif p_action='remove' then
    delete from public.social_friendships where player_low=v_low and player_high=v_high;
    if not found then raise exception 'social_not_friends'; end if;
  elsif p_action='block' then
    insert into public.social_blocks(blocker_id,blocked_id) values(p_player,p_target) on conflict do nothing;
    delete from public.social_friendships where player_low=v_low and player_high=v_high;
    update public.social_friend_requests set status='cancelled',updated_at=clock_timestamp()
      where status='pending' and ((from_player=p_player and to_player=p_target) or (from_player=p_target and to_player=p_player));
  elsif p_action='unblock' then
    delete from public.social_blocks where blocker_id=p_player and blocked_id=p_target;
    if not found then raise exception 'social_not_blocked'; end if;
  end if;
  return public.social_state(p_player);
end $$;

revoke all on function public.social_state(uuid),public.social_search(uuid,text),public.social_change(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.social_state(uuid),public.social_search(uuid,text),public.social_change(uuid,text,uuid) to service_role;
