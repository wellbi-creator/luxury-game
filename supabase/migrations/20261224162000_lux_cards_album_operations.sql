-- Authenticated API uses service-role RPCs only. All choices are verified and
-- serialized by player-scoped locks; originals live in lux_card_collection.
create or replace function public.lux_cards_album(p_player uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'cards', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'series', c.series_id, 'rarity', c.rarity_id,
        'title', c.title, 'artKey', c.art_key,
        'owned', (o.id is not null), 'collectionId', o.id,
        'level', coalesce(o.level, 0), 'cardXp', coalesce(o.card_xp, 0),
        'duplicates', coalesce(d.n, 0), 'acquiredAt', o.acquired_at,
        'pinnedSlot', pin.slot
      ) order by s.sort, r.sort, c.id)
      from public.lux_card_catalog c
      join public.lux_card_series s on s.id=c.series_id
      join public.lux_card_rarities r on r.id=c.rarity_id
      left join public.lux_card_collection o on o.player_id=p_player and o.card_id=c.id
      left join lateral (select count(*)::int n from public.lux_card_duplicates x where x.player_id=p_player and x.card_id=c.id) d on true
      left join public.lux_card_profile_pins pin on pin.player_id=p_player and pin.collection_id=o.id
      where c.active
    ), '[]'::jsonb),
    'fragments', coalesce((select balance from public.lux_card_fragment_wallet where player_id=p_player),0),
    'pity', coalesce((select consecutive_card_cases from public.lux_card_pity where player_id=p_player),0),
    'pityReady', coalesce((select guaranteed_case_ready from public.lux_card_pity where player_id=p_player),false)
  )
$$;

create or replace function public.lux_cards_pin(p_player uuid,p_collection bigint,p_slot smallint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_previous bigint;
begin
  if p_slot not in (1,2) then raise exception 'lux_card_bad_slot'; end if;
  perform 1 from public.players where id=p_player for update;
  if not found then raise exception 'player_not_found'; end if;
  if not exists(select 1 from public.lux_card_collection where id=p_collection and player_id=p_player) then raise exception 'lux_card_not_owned'; end if;
  select collection_id into v_previous from public.lux_card_profile_pins where player_id=p_player and slot=p_slot;
  delete from public.lux_card_profile_pins where player_id=p_player and collection_id=p_collection;
  insert into public.lux_card_profile_pins(player_id,slot,collection_id)
    values(p_player,p_slot,p_collection)
    on conflict(player_id,slot) do update set collection_id=excluded.collection_id;
  return jsonb_build_object('slot',p_slot,'collectionId',p_collection,'replaced',v_previous);
end $$;

create or replace function public.lux_cards_exchange_duplicates(p_player uuid,p_duplicate_ids bigint[],p_request uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_saved jsonb; v_n integer; v_reward bigint; v_before bigint; v_after bigint;
begin
  if p_request is null or coalesce(array_length(p_duplicate_ids,1),0)<1 or array_length(p_duplicate_ids,1)>100 then raise exception 'lux_card_bad_request'; end if;
  perform 1 from public.players where id=p_player for update;
  if not found then raise exception 'player_not_found'; end if;
  select details into v_saved from public.lux_card_operations where player_id=p_player and request_id=p_request;
  if found then return v_saved; end if;
  if cardinality(p_duplicate_ids)<>(select count(distinct x) from unnest(p_duplicate_ids) x) then raise exception 'lux_card_bad_duplicates'; end if;
  select count(*)::int,coalesce(sum((cfg.value->>(c.rarity_id))::bigint),0)
    into v_n,v_reward
    from public.lux_card_duplicates d
    join public.lux_card_catalog c on c.id=d.card_id
    cross join (select value from public.lux_card_config where key='duplicate_exchange') cfg
    where d.player_id=p_player and d.id=any(p_duplicate_ids);
  if v_n<>cardinality(p_duplicate_ids) then raise exception 'lux_card_bad_duplicates'; end if;
  select balance into v_before from public.lux_card_fragment_wallet where player_id=p_player for update;
  if not found then v_before:=0; insert into public.lux_card_fragment_wallet(player_id,balance) values(p_player,0); end if;
  v_after:=v_before+v_reward;
  delete from public.lux_card_duplicates where player_id=p_player and id=any(p_duplicate_ids);
  update public.lux_card_fragment_wallet set balance=v_after,updated_at=now() where player_id=p_player;
  insert into public.lux_card_fragment_ledger(player_id,amount,balance_before,balance_after,reason,request_id,details)
    values(p_player,v_reward,v_before,v_after,'duplicate_exchange',p_request,jsonb_build_object('duplicateIds',to_jsonb(p_duplicate_ids)));
  v_saved:=jsonb_build_object('exchanged',v_n,'fragments',v_reward,'balance',v_after,'requestId',p_request);
  insert into public.lux_card_operations(player_id,request_id,operation,details) values(p_player,p_request,'duplicate_exchange',v_saved);
  return v_saved;
end $$;

revoke all on function public.lux_cards_album(uuid) from public,anon,authenticated;
revoke all on function public.lux_cards_pin(uuid,bigint,smallint) from public,anon,authenticated;
revoke all on function public.lux_cards_exchange_duplicates(uuid,bigint[],uuid) from public,anon,authenticated;
grant execute on function public.lux_cards_album(uuid) to service_role;
grant execute on function public.lux_cards_pin(uuid,bigint,smallint) to service_role;
grant execute on function public.lux_cards_exchange_duplicates(uuid,bigint[],uuid) to service_role;

create or replace function public.lux_cards_upgrade(p_player uuid,p_collection bigint,p_payment text,p_request uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_card text; v_rarity text; v_level integer; v_cost jsonb; v_need integer; v_fragments integer;
  v_have integer; v_balance bigint; v_before bigint; v_after bigint; v_saved jsonb;
begin
  if p_payment not in ('duplicates','fragments') or p_request is null then raise exception 'lux_card_bad_request'; end if;
  perform 1 from public.players where id=p_player for update;
  if not found then raise exception 'player_not_found'; end if;
  select details into v_saved from public.lux_card_operations where player_id=p_player and request_id=p_request;
  if found then return v_saved; end if;
  select o.card_id,c.rarity_id,o.level into v_card,v_rarity,v_level
    from public.lux_card_collection o join public.lux_card_catalog c on c.id=o.card_id
    where o.id=p_collection and o.player_id=p_player for update of o;
  if not found then raise exception 'lux_card_not_owned'; end if;
  if v_level>=50 then raise exception 'lux_card_max_level'; end if;
  select value->v_rarity into v_cost from public.lux_card_config where key='upgrade_costs';
  v_need:=(v_cost->((v_level-1)/10)->>0)::integer;
  v_fragments:=(v_cost->((v_level-1)/10)->>1)::integer;
  if p_payment='duplicates' then
    select count(*)::int into v_have from public.lux_card_duplicates where player_id=p_player and card_id=v_card;
    if v_have<v_need then raise exception 'lux_card_insufficient_duplicates'; end if;
    delete from public.lux_card_duplicates where id in (
      select id from public.lux_card_duplicates where player_id=p_player and card_id=v_card order by id limit v_need
    );
  else
    select balance into v_balance from public.lux_card_fragment_wallet where player_id=p_player for update;
    if coalesce(v_balance,0)<v_fragments then raise exception 'lux_card_insufficient_fragments'; end if;
    v_before:=v_balance; v_after:=v_before-v_fragments;
    update public.lux_card_fragment_wallet set balance=v_after,updated_at=now() where player_id=p_player;
    insert into public.lux_card_fragment_ledger(player_id,amount,balance_before,balance_after,reason,request_id,details)
      values(p_player,-v_fragments,v_before,v_after,'admin',p_request,jsonb_build_object('operation','upgrade','collectionId',p_collection));
  end if;
  update public.lux_card_collection set level=v_level+1 where id=p_collection and player_id=p_player;
  insert into public.lux_card_upgrade_history(player_id,collection_id,card_id,from_level,to_level,payment_method,duplicates_spent,fragments_spent,request_id)
    values(p_player,p_collection,v_card,v_level,v_level+1,p_payment,case when p_payment='duplicates' then v_need else 0 end,case when p_payment='fragments' then v_fragments else 0 end,p_request);
  v_saved:=jsonb_build_object('collectionId',p_collection,'fromLevel',v_level,'level',v_level+1,'payment',p_payment,'duplicatesSpent',case when p_payment='duplicates' then v_need else 0 end,'fragmentsSpent',case when p_payment='fragments' then v_fragments else 0 end);
  insert into public.lux_card_operations(player_id,request_id,operation,details) values(p_player,p_request,'upgrade',v_saved);
  return v_saved;
end $$;
revoke all on function public.lux_cards_upgrade(uuid,bigint,text,uuid) from public,anon,authenticated;
grant execute on function public.lux_cards_upgrade(uuid,bigint,text,uuid) to service_role;
