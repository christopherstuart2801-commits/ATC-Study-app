-- Lessons and ACADs. A lesson is complete when every approved ACAD on it is in
-- user_acads_passed. That result is derived. user_lessons_passed is only for
-- lessons that have no ACAD (LTG, EQPT, COMM).

create table public.lessons (
  id bigint generated always as identity primary key,
  facility_id text not null references public.facilities (id) on delete cascade,
  public_id text not null,
  title text not null,
  summary text,
  kind text not null,
  origin text not null default 'generated',
  state text not null default 'draft',
  approved_by uuid references public.profiles (id),
  approved_at timestamptz,
  verify_status text,
  job_id bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint lessons_kind_check check (kind in ('acad', 'no_acad')),
  constraint lessons_origin_check check (origin in ('catalog', 'generated')),
  constraint lessons_state_check check (state in ('draft', 'approved', 'rejected')),
  constraint lessons_verify_check check (verify_status is null or verify_status in ('passed', 'failed', 'needs_review')),
  constraint lessons_summary_check check (summary is null or length(summary) <= 4000)
);

create unique index lessons_live_public_id_idx
  on public.lessons (facility_id, public_id)
  where state <> 'rejected';

create index lessons_facility_id_idx on public.lessons (facility_id);
create index lessons_approved_by_idx on public.lessons (approved_by);
create index lessons_approved_read_idx
  on public.lessons (facility_id, state)
  where state = 'approved';

create trigger lessons_publish
before insert or update on public.lessons
for each row execute function app_private.enforce_publication('lesson');

create trigger lessons_updated
before update on public.lessons
for each row execute function app_private.set_updated_at();

create table public.lesson_positions (
  lesson_id bigint not null references public.lessons (id) on delete cascade,
  position_id bigint not null references public.positions (id) on delete cascade,
  primary key (lesson_id, position_id)
);

create index lesson_positions_position_id_idx on public.lesson_positions (position_id);

create table public.acads (
  id bigint generated always as identity primary key,
  facility_id text not null references public.facilities (id) on delete cascade,
  lesson_id bigint not null references public.lessons (id) on delete cascade,
  public_id text not null,
  title text not null,
  summary text,
  origin text not null default 'generated',
  state text not null default 'draft',
  approved_by uuid references public.profiles (id),
  approved_at timestamptz,
  verify_status text,
  job_id bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint acads_origin_check check (origin in ('catalog', 'generated')),
  constraint acads_state_check check (state in ('draft', 'approved', 'rejected')),
  constraint acads_verify_check check (verify_status is null or verify_status in ('passed', 'failed', 'needs_review')),
  constraint acads_summary_check check (summary is null or length(summary) <= 4000)
);

create unique index acads_live_public_id_idx
  on public.acads (facility_id, public_id)
  where state <> 'rejected';

create index acads_facility_id_idx on public.acads (facility_id);
create index acads_lesson_id_idx on public.acads (lesson_id);
create index acads_approved_by_idx on public.acads (approved_by);
create index acads_approved_read_idx
  on public.acads (facility_id, state)
  where state = 'approved';

create trigger acads_publish
before insert or update on public.acads
for each row execute function app_private.enforce_publication('acad');

create trigger acads_updated
before update on public.acads
for each row execute function app_private.set_updated_at();

create or replace function app_private.guard_lesson_link()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  lesson_facility text;
  position_facility text;
begin
  if tg_table_name = 'lesson_positions' then
    select l.facility_id into lesson_facility from public.lessons l where l.id = new.lesson_id;
    select p.facility_id into position_facility from public.positions p where p.id = new.position_id;
    if lesson_facility is distinct from position_facility then
      raise exception 'lesson and position are not at the same station';
    end if;
  elsif tg_table_name = 'acads' then
    select l.facility_id into lesson_facility from public.lessons l where l.id = new.lesson_id;
    if lesson_facility is distinct from new.facility_id then
      raise exception 'ACAD and lesson are not at the same station';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function app_private.guard_lesson_link() from public;
grant execute on function app_private.guard_lesson_link() to authenticated, service_role;

create trigger lesson_positions_same_station
before insert or update on public.lesson_positions
for each row execute function app_private.guard_lesson_link();

create trigger acads_same_station
before insert or update on public.acads
for each row execute function app_private.guard_lesson_link();

create table public.user_acads_passed (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  acad_id bigint not null references public.acads (id) on delete cascade,
  marked_at timestamptz not null default now(),
  primary key (profile_id, acad_id)
);

create index user_acads_passed_acad_id_idx on public.user_acads_passed (acad_id);

create table public.user_lessons_passed (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  lesson_id bigint not null references public.lessons (id) on delete cascade,
  marked_at timestamptz not null default now(),
  primary key (profile_id, lesson_id)
);

create index user_lessons_passed_lesson_id_idx on public.user_lessons_passed (lesson_id);

create or replace function app_private.guard_passed()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  item_state text;
  item_kind text;
begin
  if tg_table_name = 'user_acads_passed' then
    select a.state into item_state from public.acads a where a.id = new.acad_id;
    if item_state is distinct from 'approved' then
      raise exception 'only an approved ACAD can be marked passed';
    end if;
  else
    select l.state, l.kind into item_state, item_kind from public.lessons l where l.id = new.lesson_id;
    if item_kind is distinct from 'no_acad' then
      raise exception 'lesson completion is derived from ACADs except for lessons with none';
    end if;
    if item_state is distinct from 'approved' then
      raise exception 'only an approved lesson can be marked passed';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function app_private.guard_passed() from public;
grant execute on function app_private.guard_passed() to authenticated, service_role;

create trigger user_acads_passed_guard
before insert or update on public.user_acads_passed
for each row execute function app_private.guard_passed();

create trigger user_lessons_passed_guard
before insert or update on public.user_lessons_passed
for each row execute function app_private.guard_passed();

alter table public.lessons enable row level security;
alter table public.lessons force row level security;
alter table public.lesson_positions enable row level security;
alter table public.lesson_positions force row level security;
alter table public.acads enable row level security;
alter table public.acads force row level security;
alter table public.user_acads_passed enable row level security;
alter table public.user_acads_passed force row level security;
alter table public.user_lessons_passed enable row level security;
alter table public.user_lessons_passed force row level security;

revoke all on public.lessons from public, anon;
revoke all on public.lesson_positions from public, anon;
revoke all on public.acads from public, anon;
revoke all on public.user_acads_passed from public, anon;
revoke all on public.user_lessons_passed from public, anon;

grant select, insert, update, delete on public.lessons to authenticated, service_role;
grant select, insert, update, delete on public.lesson_positions to authenticated, service_role;
grant select, insert, update, delete on public.acads to authenticated, service_role;
grant select, insert, update, delete on public.user_acads_passed to authenticated, service_role;
grant select, insert, update, delete on public.user_lessons_passed to authenticated, service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

create policy lessons_select on public.lessons
for select to authenticated
using (
  (select app_private.is_owner())
  or (
    facility_id = (select app_private.my_facility())
    and ((select app_private.is_station_admin()) or state = 'approved')
  )
);

create policy lessons_insert on public.lessons
for insert to authenticated
with check (
  (select app_private.is_owner())
  or (
    facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
);

create policy lessons_update on public.lessons
for update to authenticated
using (
  (select app_private.is_owner())
  or (
    facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
)
with check (
  (select app_private.is_owner())
  or (
    facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
);

create policy lessons_delete on public.lessons
for delete to authenticated
using (
  (select app_private.is_owner())
  or (
    state <> 'approved'
    and facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
);

create policy lesson_positions_select on public.lesson_positions
for select to authenticated
using (
  exists (
    select 1 from public.lessons l
    where l.id = lesson_id
  )
);

create policy lesson_positions_write on public.lesson_positions
for all to authenticated
using (
  exists (
    select 1 from public.lessons l
    where l.id = lesson_id
      and (
        (select app_private.is_owner())
        or (
          l.facility_id = (select app_private.my_facility())
          and (select app_private.is_station_admin())
        )
      )
  )
)
with check (
  exists (
    select 1 from public.lessons l
    where l.id = lesson_id
      and (
        (select app_private.is_owner())
        or (
          l.facility_id = (select app_private.my_facility())
          and (select app_private.is_station_admin())
        )
      )
  )
);

create policy acads_select on public.acads
for select to authenticated
using (
  (select app_private.is_owner())
  or (
    facility_id = (select app_private.my_facility())
    and ((select app_private.is_station_admin()) or state = 'approved')
  )
);

create policy acads_insert on public.acads
for insert to authenticated
with check (
  (select app_private.is_owner())
  or (
    facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
);

create policy acads_update on public.acads
for update to authenticated
using (
  (select app_private.is_owner())
  or (
    facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
)
with check (
  (select app_private.is_owner())
  or (
    facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
);

create policy acads_delete on public.acads
for delete to authenticated
using (
  (select app_private.is_owner())
  or (
    state <> 'approved'
    and facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
);

create policy acads_passed_select on public.user_acads_passed
for select to authenticated
using (
  profile_id = (select auth.uid())
  or (select app_private.is_owner())
  or (
    (select app_private.is_station_admin())
    and exists (
      select 1 from public.profiles p
      where p.id = profile_id
        and p.facility_id = (select app_private.my_facility())
    )
  )
  or (select app_private.same_crew_person(profile_id))
);

create policy acads_passed_write on public.user_acads_passed
for all to authenticated
using (
  profile_id = (select auth.uid())
  or (select app_private.is_owner())
  or (
    (select app_private.is_station_admin())
    and exists (
      select 1 from public.profiles p
      where p.id = profile_id
        and p.facility_id = (select app_private.my_facility())
    )
  )
)
with check (
  profile_id = (select auth.uid())
  or (select app_private.is_owner())
  or (
    (select app_private.is_station_admin())
    and exists (
      select 1 from public.profiles p
      where p.id = profile_id
        and p.facility_id = (select app_private.my_facility())
    )
  )
);

create policy lessons_passed_select on public.user_lessons_passed
for select to authenticated
using (
  profile_id = (select auth.uid())
  or (select app_private.is_owner())
  or (
    (select app_private.is_station_admin())
    and exists (
      select 1 from public.profiles p
      where p.id = profile_id
        and p.facility_id = (select app_private.my_facility())
    )
  )
  or (select app_private.same_crew_person(profile_id))
);

create policy lessons_passed_write on public.user_lessons_passed
for all to authenticated
using (
  profile_id = (select auth.uid())
  or (select app_private.is_owner())
  or (
    (select app_private.is_station_admin())
    and exists (
      select 1 from public.profiles p
      where p.id = profile_id
        and p.facility_id = (select app_private.my_facility())
    )
  )
)
with check (
  profile_id = (select auth.uid())
  or (select app_private.is_owner())
  or (
    (select app_private.is_station_admin())
    and exists (
      select 1 from public.profiles p
      where p.id = profile_id
        and p.facility_id = (select app_private.my_facility())
    )
  )
);

comment on table public.user_acads_passed is
  'ACADs a person has passed. Clearing a row removes the pass. Lesson completion is not stored here.';
comment on table public.user_lessons_passed is
  'Passed lessons that have no ACAD. ACAD lessons are complete only when every ACAD is passed.';
