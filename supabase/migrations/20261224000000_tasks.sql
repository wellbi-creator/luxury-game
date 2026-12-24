-- LUXURY: серверные ежедневные задания. Прогресс читается из подтверждённых игровых журналов.
create table public.task_definitions (
  id text primary key,
  kind text not null check (kind in ('daily','weekly','special','tutorial','seasonal')),
  title text not null,
  description text not null,
  target integer not null check (target > 0),
  reward_lux integer not null check (reward_lux >= 0),
  reward_xp integer not null check (reward_xp >= 0),
  active boolean not null default true,
  sort integer not null default 0
);

create table public.player_tasks (
  player_id uuid not null references public.players(id) on delete cascade,
  task_id text not null references public.task_definitions(id),
  period_start date not null,
  progress integer not null default 0 check (progress >= 0),
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (player_id, task_id, period_start)
);

alter table public.task_definitions enable row level security;
alter table public.player_tasks enable row level security;
revoke all on public.task_definitions, public.player_tasks from anon, authenticated;

insert into public.task_definitions (id, kind, title, description, target, reward_lux, reward_xp, sort) values
  ('daily-login', 'daily', 'Начни день', 'Получи ежедневную награду', 1, 30, 20, 1),
  ('mini-three', 'daily', 'Разогрев', 'Сыграй три мини-игры', 3, 60, 40, 2),
  ('case-one', 'daily', 'Найди трофей', 'Открой любой кейс', 1, 100, 70, 3);

create function public.task_progress(p_player uuid, p_task text, p_day date) returns integer
language sql stable set search_path = '' as $$
  select case p_task
    when 'daily-login' then (select count(*)::int from public.daily_claims where player_id = p_player and game_day = p_day)
    when 'mini-three' then (select count(*)::int from public.game_rounds where player_id = p_player and game_day = p_day and game <> 'wheel' and finished_at is not null)
    when 'case-one' then (select count(*)::int from public.case_openings where player_id = p_player and game_day = p_day)
    else 0
  end
$$;

create function public.task_json(p_player uuid, p_day date) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', d.id, 'kind', d.kind, 'title', d.title, 'description', d.description,
    'target', d.target, 'progress', least(d.target, public.task_progress(p_player, d.id, p_day)),
    'rewardLux', d.reward_lux, 'rewardXp', d.reward_xp,
    'claimed', coalesce(pt.claimed_at is not null, false),
    'available', public.task_progress(p_player, d.id, p_day) >= d.target,
    'periodStart', p_day
  ) order by d.sort, d.id), '[]'::jsonb)
  from public.task_definitions d
  left join public.player_tasks pt on pt.player_id = p_player and pt.task_id = d.id and pt.period_start = p_day
  where d.active and d.kind = 'daily'
$$;

create function public.get_tasks(p_player uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'tasks', public.task_json(p_player, public.game_day()),
    'resetsAt', ((public.game_day() + 1)::timestamp at time zone (public.cfg('game')->>'timezone'))
  )
$$;

create function public.claim_task(p_player uuid, p_task text) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_day date := public.game_day(); d public.task_definitions; pt public.player_tasks;
  v_progress integer;
begin
  perform 1 from public.players where id = p_player for update;
  if not found then raise exception 'player_not_found'; end if;
  select * into d from public.task_definitions where id = p_task and active and kind = 'daily';
  if not found then raise exception 'task_not_found'; end if;
  v_progress := public.task_progress(p_player, d.id, v_day);
  insert into public.player_tasks (player_id, task_id, period_start, progress)
  values (p_player, d.id, v_day, least(d.target, v_progress))
  on conflict (player_id, task_id, period_start) do update set progress = excluded.progress
  returning * into pt;
  if pt.claimed_at is not null then
    return jsonb_build_object('tasks', public.task_json(p_player, v_day), 'state', public.get_state(p_player));
  end if;
  if v_progress < d.target then raise exception 'task_not_complete'; end if;
  if d.reward_lux > 0 then perform public.apply_lux(p_player, d.reward_lux, 'task:' || d.id, 'task:' || v_day || ':' || d.id || ':lux'); end if;
  if d.reward_xp > 0 then perform public.grant_xp(p_player, d.reward_xp, 'task:' || d.id, 'task:' || v_day || ':' || d.id || ':xp'); end if;
  update public.player_tasks set progress = d.target, claimed_at = clock_timestamp()
    where player_id = p_player and task_id = d.id and period_start = v_day;
  return jsonb_build_object('tasks', public.task_json(p_player, v_day), 'state', public.get_state(p_player));
end $$;

revoke all on function public.task_progress(uuid, text, date), public.task_json(uuid, date), public.get_tasks(uuid), public.claim_task(uuid, text) from anon, authenticated, public;
grant execute on function public.task_progress(uuid, text, date), public.task_json(uuid, date), public.get_tasks(uuid), public.claim_task(uuid, text) to service_role;
