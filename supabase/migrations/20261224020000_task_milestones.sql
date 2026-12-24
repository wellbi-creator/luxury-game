-- LUXURY: task milestones requested by the owner.
-- Daily case/mini milestones reset by server day; free-wheel milestone spans a server week.

update public.task_definitions set active = false
where id in ('daily-login', 'mini-three', 'case-one');

insert into public.task_definitions (id, kind, title, description, target, reward_lux, reward_xp, active, sort) values
  ('cases-3',  'daily',  'Открой 3 кейса',  'Открой три кейса за игровой день', 3,  30, 20, true, 1),
  ('cases-5',  'daily',  'Открой 5 кейсов',  'Открой пять кейсов за игровой день', 5,  60, 40, true, 2),
  ('cases-10', 'daily',  'Открой 10 кейсов', 'Открой десять кейсов за игровой день', 10, 100, 70, true, 3),
  ('mini-3',   'daily',  'Сыграй 3 мини-игры',  'Сыграй три мини-игры за игровой день', 3,  30, 20, true, 4),
  ('mini-5',   'daily',  'Сыграй 5 мини-игр',  'Сыграй пять мини-игр за игровой день', 5,  60, 40, true, 5),
  ('mini-10',  'daily',  'Сыграй 10 мини-игр', 'Сыграй десять мини-игр за игровой день', 10, 100, 70, true, 6),
  ('wheel-7',  'weekly', 'Колесо 7 дней', 'Покрути бесплатное ежедневное колесо семь дней подряд', 7, 250, 100, true, 7)
on conflict (id) do update set
  kind = excluded.kind, title = excluded.title, description = excluded.description,
  target = excluded.target, reward_lux = excluded.reward_lux, reward_xp = excluded.reward_xp,
  active = true, sort = excluded.sort;

create or replace function public.task_period_start(p_kind text, p_day date default public.game_day()) returns date
language sql stable set search_path = '' as $$
  select case when p_kind = 'weekly'
    then p_day - (extract(isodow from p_day)::int - 1)
    else p_day
  end
$$;

create or replace function public.task_progress(p_player uuid, p_task text, p_day date) returns integer
language sql stable set search_path = '' as $$
  select case
    when p_task like 'cases-%' then
      (select count(*)::int from public.case_openings where player_id = p_player and game_day = p_day)
    when p_task like 'mini-%' then
      (select count(*)::int from public.game_rounds
       where player_id = p_player and game_day = p_day and game <> 'wheel' and finished_at is not null)
    when p_task = 'wheel-7' then
      (select count(distinct game_day)::int from public.game_rounds
       where player_id = p_player and game = 'wheel'
         and game_day >= p_day and game_day < p_day + 7)
    else 0
  end
$$;

create or replace function public.task_json(p_player uuid, p_day date) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', d.id, 'kind', d.kind, 'title', d.title, 'description', d.description,
    'target', d.target, 'progress', least(d.target, public.task_progress(p_player, d.id, public.task_period_start(d.kind, p_day))),
    'rewardLux', d.reward_lux, 'rewardXp', d.reward_xp,
    'claimed', coalesce(pt.claimed_at is not null, false),
    'available', public.task_progress(p_player, d.id, public.task_period_start(d.kind, p_day)) >= d.target,
    'periodStart', public.task_period_start(d.kind, p_day)
  ) order by d.sort, d.id), '[]'::jsonb)
  from public.task_definitions d
  left join public.player_tasks pt on pt.player_id = p_player
    and pt.task_id = d.id and pt.period_start = public.task_period_start(d.kind, p_day)
  where d.active and d.kind in ('daily', 'weekly')
$$;

create or replace function public.get_tasks(p_player uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'tasks', public.task_json(p_player, public.game_day()),
    'resetsAt', ((public.game_day() + 1)::timestamp at time zone (public.cfg('game')->>'timezone')),
    'weeklyResetsAt', ((public.game_day() + (8 - extract(isodow from public.game_day())::int))::timestamp at time zone (public.cfg('game')->>'timezone'))
  )
$$;

create or replace function public.claim_task(p_player uuid, p_task text) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_day date := public.game_day(); d public.task_definitions; pt public.player_tasks;
  v_period date; v_progress integer;
begin
  perform 1 from public.players where id = p_player for update;
  if not found then raise exception 'player_not_found'; end if;
  select * into d from public.task_definitions where id = p_task and active and kind in ('daily', 'weekly');
  if not found then raise exception 'task_not_found'; end if;
  v_period := public.task_period_start(d.kind, v_day);
  v_progress := public.task_progress(p_player, d.id, v_period);
  insert into public.player_tasks (player_id, task_id, period_start, progress)
  values (p_player, d.id, v_period, least(d.target, v_progress))
  on conflict (player_id, task_id, period_start) do update set progress = excluded.progress
  returning * into pt;
  if pt.claimed_at is not null then
    return jsonb_build_object('tasks', public.task_json(p_player, v_day), 'state', public.get_state(p_player));
  end if;
  if v_progress < d.target then raise exception 'task_not_complete'; end if;
  if d.reward_lux > 0 then perform public.apply_lux(p_player, d.reward_lux, 'task:' || d.id, 'task:' || v_period || ':' || d.id || ':lux'); end if;
  if d.reward_xp > 0 then perform public.grant_xp(p_player, d.reward_xp, 'task:' || d.id, 'task:' || v_period || ':' || d.id || ':xp'); end if;
  update public.player_tasks set progress = d.target, claimed_at = clock_timestamp()
    where player_id = p_player and task_id = d.id and period_start = v_period;
  return jsonb_build_object('tasks', public.task_json(p_player, v_day), 'state', public.get_state(p_player));
end $$;

revoke all on function public.task_period_start(text, date) from anon, authenticated, public;
grant execute on function public.task_period_start(text, date) to service_role;
