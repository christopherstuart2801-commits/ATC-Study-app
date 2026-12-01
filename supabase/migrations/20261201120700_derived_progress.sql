-- Derived lesson completion and position progress. security_invoker uses the
-- caller's RLS, so a student does not see another station or a draft.

create or replace function app_private.lesson_is_complete(p_profile uuid, p_lesson bigint)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select case
    when l.kind = 'no_acad' then exists (
      select 1
      from public.user_lessons_passed x
      where x.profile_id = p_profile
        and x.lesson_id = l.id
    )
    else exists (
      select 1 from public.acads a
      where a.lesson_id = l.id
        and a.state = 'approved'
    )
    and not exists (
      select 1
      from public.acads a
      where a.lesson_id = l.id
        and a.state = 'approved'
        and not exists (
          select 1
          from public.user_acads_passed x
          where x.profile_id = p_profile
            and x.acad_id = a.id
        )
    )
  end
  from public.lessons l
  where l.id = p_lesson
$$;

revoke all on function app_private.lesson_is_complete(uuid, bigint) from public;
grant execute on function app_private.lesson_is_complete(uuid, bigint) to authenticated;

create view public.lesson_completion
with (security_invoker = true) as
select
  pr.id as profile_id,
  l.id as lesson_id,
  l.facility_id,
  l.public_id,
  l.kind,
  app_private.lesson_is_complete(pr.id, l.id) as complete
from public.profiles pr
join public.lessons l on l.facility_id = pr.facility_id
where l.state = 'approved';

create view public.position_progress
with (security_invoker = true) as
select
  pr.id as profile_id,
  pos.facility_id,
  pos.code as position_code,
  count(l.id)::integer as lesson_count,
  count(l.id) filter (
    where app_private.lesson_is_complete(pr.id, l.id)
  )::integer as lessons_complete
from public.profiles pr
join public.positions pos on pos.facility_id = pr.facility_id
left join public.lesson_positions lp on lp.position_id = pos.id
left join public.lessons l on l.id = lp.lesson_id and l.state = 'approved'
where pos.state = 'approved' or pos.origin = 'catalog'
group by pr.id, pos.facility_id, pos.code;

revoke all on public.lesson_completion from public, anon;
revoke all on public.position_progress from public, anon;
grant select on public.lesson_completion to authenticated;
grant select on public.position_progress to authenticated;

comment on view public.lesson_completion is
  'Derived. A lesson with ACADs is complete when each approved ACAD is passed.';
comment on view public.position_progress is
  'Derived qual progress: approved lessons complete for that position, over the count.';
