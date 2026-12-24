create function public.social_profile(p_player uuid,p_target uuid) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_build_object(
    'profile',case when p.id is null then null else jsonb_build_object(
      'publicId',p.public_id,
      'name',p.first_name,
      'username',p.username,
      'photoUrl',p.photo_url,
      'level',p.level,
      'xp',p.xp,
      'rating',p.rating,
      'createdAt',p.created_at
    ) end
  )
  from (select p_player as viewer,p_target as target) q
  left join public.players p on p.id=q.target and p.id<>q.viewer and not p.is_banned
    and not exists(select 1 from public.social_blocks b where
      (b.blocker_id=q.viewer and b.blocked_id=p.id) or (b.blocker_id=p.id and b.blocked_id=q.viewer))
$$;
revoke all on function public.social_profile(uuid,uuid) from public,anon,authenticated;
grant execute on function public.social_profile(uuid,uuid) to service_role;
