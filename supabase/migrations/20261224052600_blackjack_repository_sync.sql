-- Keep clean installs and the existing production project on the same Blackjack contract.
-- Dealer draws consume the deck; an empty shoe ends safely rather than looping.
create or replace function public.blackjack_dealer_play(p_state jsonb) returns jsonb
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

create or replace function public.blackjack_info(p_player uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare r public.blackjack_rounds;
begin
  select * into r from public.blackjack_rounds where player_id = p_player order by id desc limit 1;
  return jsonb_build_object('round', case when r.id is null then null else public.blackjack_round_json(r, r.status <> 'active') end,
    'state', public.get_state(p_player));
end $$;
