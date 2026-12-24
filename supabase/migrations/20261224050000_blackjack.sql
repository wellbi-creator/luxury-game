-- Blackjack: серверная соло-игра против дилера.
-- В игре нет ставок и реальных денег: сервер проверяет колоду, ходы и итог.

create table public.blackjack_rounds (
  id             bigint generated always as identity primary key,
  player_id      uuid not null references public.players(id) on delete cascade,
  request_id     uuid not null,
  state          jsonb not null,
  status         text not null check (status in ('active','blackjack','won','lost','push')),
  result         text,
  seed_id        bigint not null references public.fair_seeds(id),
  nonce          integer not null,
  started_at     timestamptz not null default clock_timestamp(),
  finished_at    timestamptz,
  last_action_id uuid,
  last_response  jsonb,
  unique (player_id, request_id)
);
create unique index blackjack_one_active on public.blackjack_rounds (player_id)
  where status = 'active';
create index blackjack_player_time on public.blackjack_rounds (player_id, id desc);

alter table public.blackjack_rounds enable row level security;
revoke all on public.blackjack_rounds from anon, authenticated;

create function public.blackjack_card(p_index integer) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  v_rank integer := p_index % 13;
  v_suit integer := p_index / 13;
  v_ranks text[] := array['A','2','3','4','5','6','7','8','9','10','J','Q','K'];
  v_suits text[] := array['spades','hearts','diamonds','clubs'];
  v_value integer;
begin
  v_value := case when v_rank = 0 then 11 when v_rank >= 10 then 10 else v_rank + 1 end;
  return jsonb_build_object('rank', v_ranks[v_rank + 1], 'suit', v_suits[v_suit + 1], 'value', v_value);
end $$;

create function public.blackjack_total(p_cards jsonb) returns integer
language plpgsql immutable set search_path = '' as $$
declare
  v_total integer := 0; v_aces integer := 0; c jsonb;
begin
  for c in select value from jsonb_array_elements(coalesce(p_cards, '[]'::jsonb)) loop
    v_total := v_total + (c->>'value')::integer;
    if c->>'rank' = 'A' then v_aces := v_aces + 1; end if;
  end loop;
  while v_total > 21 and v_aces > 0 loop
    v_total := v_total - 10;
    v_aces := v_aces - 1;
  end loop;
  return v_total;
end $$;

create function public.blackjack_dealer_play(p_state jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare v_card jsonb;
begin
  while public.blackjack_total(p_state->'dealer') < 17 loop
    if jsonb_array_length(coalesce(p_state->'deck', '[]'::jsonb)) = 0 then exit; end if;
    v_card := p_state->'deck'->0;
    p_state := jsonb_set(p_state, '{dealer}', (p_state->'dealer') || jsonb_build_array(v_card));
    p_state := jsonb_set(p_state, '{deck}', (p_state->'deck') - 0);
  end loop;
  return p_state;
end $$;

create function public.blackjack_outcome(p_state jsonb) returns text
language plpgsql immutable set search_path = '' as $$
declare p integer := public.blackjack_total(p_state->'player'); d integer := public.blackjack_total(p_state->'dealer');
begin
  if p > 21 then return 'lost'; end if;
  if d > 21 or p > d then return 'won'; end if;
  if p = d then return 'push'; end if;
  return 'lost';
end $$;

create function public.blackjack_round_json(r public.blackjack_rounds, p_reveal boolean default false) returns jsonb
language sql set search_path = '' as $$
  select jsonb_build_object(
    'id', r.id, 'game', 'blackjack', 'status', r.status, 'result', r.result,
    'active', r.status = 'active',
    'playerCards', r.state->'player',
    'dealerCards', case when p_reveal or r.status <> 'active' then r.state->'dealer'
      else jsonb_build_array(r.state->'dealer'->0, jsonb_build_object('hidden', true)) end,
    'playerTotal', public.blackjack_total(r.state->'player'),
    'dealerTotal', case when p_reveal or r.status <> 'active' then public.blackjack_total(r.state->'dealer') end,
    'at', r.started_at);
$$;

create function public.blackjack_response(r public.blackjack_rounds, p_reveal boolean default false) returns jsonb
language plpgsql set search_path = '' as $$
declare v_state jsonb;
begin
  return jsonb_build_object('round', public.blackjack_round_json(r, p_reveal), 'state', public.get_state(r.player_id));
end $$;

create function public.blackjack_start(p_player uuid, p_request uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare
  r public.blackjack_rounds; s public.fair_seeds; v_remaining integer[];
  v_deck jsonb := '[]'::jsonb; v_hash bytea; v_pick integer; v_index integer; v_i integer;
  v_state jsonb; v_status text := 'active'; v_result text := null; v_player_total integer; v_dealer_total integer;
begin
  perform 1 from public.players where id = p_player for update;
  if not found then raise exception 'player_not_found'; end if;
  select * into r from public.blackjack_rounds where player_id = p_player and request_id = p_request;
  if found then return public.blackjack_response(r, r.status <> 'active'); end if;
  select * into r from public.blackjack_rounds where player_id = p_player and status = 'active';
  if found then return public.blackjack_response(r, false); end if;

  s := public.ensure_seed(p_player);
  v_remaining := array(select generate_series(0, 51));
  for v_i in 0..51 loop
    v_hash := extensions.digest(s.server_seed || ':' || s.nonce::text || ':blackjack:' || v_i::text, 'sha256');
    v_pick := public.fair_pick(v_hash, 0, array_length(v_remaining, 1));
    v_index := v_remaining[v_pick + 1];
    v_deck := v_deck || jsonb_build_array(public.blackjack_card(v_index));
    v_remaining := array_remove(v_remaining, v_index);
  end loop;
  v_state := jsonb_build_object(
    'player', jsonb_build_array(v_deck->0, v_deck->2),
    'dealer', jsonb_build_array(v_deck->1, v_deck->3),
    'deck', (select coalesce(jsonb_agg(card order by ord), '[]'::jsonb)
      from jsonb_array_elements(v_deck) with ordinality as d(card, ord) where ord > 4));
  v_player_total := public.blackjack_total(v_state->'player');
  v_dealer_total := public.blackjack_total(v_state->'dealer');
  if v_player_total = 21 then
    if v_dealer_total = 21 then v_status := 'push'; v_result := 'push';
    else v_status := 'blackjack'; v_result := 'blackjack'; end if;
  elsif v_dealer_total = 21 then
    v_status := 'lost'; v_result := 'dealer_blackjack';
  end if;
  insert into public.blackjack_rounds(player_id, request_id, state, status, result, seed_id, nonce, finished_at)
    values (p_player, p_request, v_state, v_status, v_result, s.id, s.nonce,
      case when v_status = 'active' then null else clock_timestamp() end) returning * into r;
  update public.fair_seeds set nonce = nonce + 1 where id = s.id;
  return public.blackjack_response(r, v_status <> 'active');
end $$;

create function public.blackjack_hit(p_player uuid, p_round bigint, p_request uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare r public.blackjack_rounds; v_card jsonb; v_state jsonb; v_total integer; v_response jsonb;
begin
  perform 1 from public.players where id = p_player for update;
  select * into r from public.blackjack_rounds where id = p_round and player_id = p_player for update;
  if not found then raise exception 'round_not_found'; end if;
  if r.last_action_id = p_request and r.last_response is not null then return r.last_response; end if;
  if r.status <> 'active' then return public.blackjack_response(r, true); end if;
  v_state := r.state;
  v_card := v_state->'deck'->0;
  v_state := jsonb_set(v_state, '{player}', (v_state->'player') || jsonb_build_array(v_card));
  v_state := jsonb_set(v_state, '{deck}', (v_state->'deck') - 0);
  v_total := public.blackjack_total(v_state->'player');
  if v_total > 21 then r.status := 'lost'; r.result := 'bust';
  elsif v_total = 21 then
    v_state := public.blackjack_dealer_play(v_state); r.status := public.blackjack_outcome(v_state); r.result := r.status;
  end if;
  update public.blackjack_rounds set state = v_state, status = r.status, result = r.result,
    finished_at = case when r.status = 'active' then null else clock_timestamp() end
    where id = r.id returning * into r;
  v_response := public.blackjack_response(r, r.status <> 'active');
  update public.blackjack_rounds set last_action_id = p_request, last_response = v_response where id = r.id;
  return v_response;
end $$;

create function public.blackjack_stand(p_player uuid, p_round bigint, p_request uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare r public.blackjack_rounds; v_state jsonb; v_response jsonb;
begin
  perform 1 from public.players where id = p_player for update;
  select * into r from public.blackjack_rounds where id = p_round and player_id = p_player for update;
  if not found then raise exception 'round_not_found'; end if;
  if r.last_action_id = p_request and r.last_response is not null then return r.last_response; end if;
  if r.status <> 'active' then return public.blackjack_response(r, true); end if;
  v_state := public.blackjack_dealer_play(r.state);
  r.status := public.blackjack_outcome(v_state); r.result := r.status;
  update public.blackjack_rounds set state = v_state, status = r.status, result = r.result, finished_at = clock_timestamp()
    where id = r.id returning * into r;
  v_response := public.blackjack_response(r, true);
  update public.blackjack_rounds set last_action_id = p_request, last_response = v_response where id = r.id;
  return v_response;
end $$;

create function public.blackjack_info(p_player uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare r public.blackjack_rounds;
begin
  select * into r from public.blackjack_rounds where player_id = p_player order by id desc limit 1;
  return jsonb_build_object('round', case when r.id is null then null else public.blackjack_round_json(r, r.status <> 'active') end,
    'state', public.get_state(p_player));
end $$;

revoke all on function public.blackjack_card(integer), public.blackjack_total(jsonb), public.blackjack_dealer_play(jsonb), public.blackjack_outcome(jsonb), public.blackjack_round_json(public.blackjack_rounds, boolean), public.blackjack_response(public.blackjack_rounds, boolean), public.blackjack_start(uuid, uuid), public.blackjack_hit(uuid, bigint, uuid), public.blackjack_stand(uuid, bigint, uuid), public.blackjack_info(uuid) from public, anon, authenticated;
grant execute on function public.blackjack_card(integer), public.blackjack_total(jsonb), public.blackjack_dealer_play(jsonb), public.blackjack_outcome(jsonb), public.blackjack_round_json(public.blackjack_rounds, boolean), public.blackjack_response(public.blackjack_rounds, boolean), public.blackjack_start(uuid, uuid), public.blackjack_hit(uuid, bigint, uuid), public.blackjack_stand(uuid, bigint, uuid), public.blackjack_info(uuid) to service_role;
