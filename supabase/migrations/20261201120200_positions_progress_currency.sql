-- Position catalog, qualification entries, hours, and monthly currency.
-- Qual percent is not stored. monthly_currency is the month log the app already edits.
-- Catalog positions are the six station positions. Generated positions stay hidden
-- until a station admin approves them.

create table public.positions (
  id bigint generated always as identity primary key,
  facility_id text not null references public.facilities (id) on delete cascade,
  code text not null,
  name text not null,
  area text not null,
  origin text not null default 'generated',
  state text not null default 'draft',
  approved_by uuid references public.profiles (id),
  approved_at timestamptz,
  verify_status text,
  job_id bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint positions_code_check check (code ~ '^[a-z0-9]{1,12}$'),
  constraint positions_area_check check (area in ('Tower', 'Radar')),
  constraint positions_origin_check check (origin in ('catalog', 'generated')),
  constraint positions_state_check check (state in ('draft', 'approved', 'rejected')),
  constraint positions_verify_check check (verify_status is null or verify_status in ('passed', 'failed', 'needs_review'))
);

create unique index positions_live_code_idx
  on public.positions (facility_id, code)
  where state <> 'rejected';

create index positions_facility_id_idx on public.positions (facility_id);
create index positions_approved_by_idx on public.positions (approved_by);
create index positions_approved_read_idx
  on public.positions (facility_id, state)
  where state = 'approved';

create trigger positions_publish
before insert or update on public.positions
for each row execute function app_private.enforce_publication('position');

create trigger positions_updated
before update on public.positions
for each row execute function app_private.set_updated_at();

create table public.user_positions (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  position_id bigint not null references public.positions (id) on delete cascade,
  facility_id text not null references public.facilities (id),
  status text not null,
  training_start_date date,
  qualification_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint user_positions_person_position_unique unique (profile_id, position_id),
  constraint user_positions_status_check check (status in ('not started', 'in training', 'qualified')),
  constraint user_positions_dates_check check (
    (status = 'not started' and training_start_date is null and qualification_date is null)
    or (status = 'in training' and qualification_date is null)
    or (
      status = 'qualified'
      and training_start_date is not null
      and qualification_date is not null
      and qualification_date >= training_start_date
    )
  )
);

create index user_positions_profile_id_idx on public.user_positions (profile_id);
create index user_positions_position_id_idx on public.user_positions (position_id);
create index user_positions_facility_id_idx on public.user_positions (facility_id);

create trigger user_positions_updated
before update on public.user_positions
for each row execute function app_private.set_updated_at();

create table public.hours_log (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  facility_id text not null references public.facilities (id),
  position_code text not null,
  entry_date date not null,
  hours numeric(5,2) not null,
  note text,
  created_at timestamptz not null default now(),
  constraint hours_log_code_check check (position_code ~ '^[a-z0-9]{1,12}$'),
  constraint hours_log_hours_check check (hours >= 0 and hours <= 400),
  constraint hours_log_note_check check (note is null or length(note) <= 500)
);

create index hours_log_profile_id_idx on public.hours_log (profile_id);
create index hours_log_facility_id_idx on public.hours_log (facility_id);

create table public.monthly_currency (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  facility_id text not null references public.facilities (id),
  position_code text not null,
  month date not null,
  hours numeric(5,2) not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint monthly_currency_code_check check (position_code ~ '^[a-z0-9]{1,12}$'),
  constraint monthly_currency_month_check check (month = date_trunc('month', month)::date),
  constraint monthly_currency_hours_check check (hours >= 0 and hours <= 400),
  constraint monthly_currency_unique unique (profile_id, facility_id, position_code, month)
);

create index monthly_currency_profile_id_idx on public.monthly_currency (profile_id);
create index monthly_currency_facility_id_idx on public.monthly_currency (facility_id);

create trigger monthly_currency_updated
before update on public.monthly_currency
for each row execute function app_private.set_updated_at();

alter table public.positions enable row level security;
alter table public.positions force row level security;
alter table public.user_positions enable row level security;
alter table public.user_positions force row level security;
alter table public.hours_log enable row level security;
alter table public.hours_log force row level security;
alter table public.monthly_currency enable row level security;
alter table public.monthly_currency force row level security;

revoke all on public.positions from public, anon;
revoke all on public.user_positions from public, anon;
revoke all on public.hours_log from public, anon;
revoke all on public.monthly_currency from public, anon;

grant select, insert, update, delete on public.positions to authenticated, service_role;
grant select, insert, update, delete on public.user_positions to authenticated, service_role;
grant select, insert, update, delete on public.hours_log to authenticated, service_role;
grant select, insert, update, delete on public.monthly_currency to authenticated, service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

create policy positions_select on public.positions
for select to authenticated
using (
  (select app_private.is_owner())
  or (
    facility_id = (select app_private.my_facility())
    and (
      (select app_private.is_station_admin())
      or origin = 'catalog'
      or state = 'approved'
    )
  )
);

create policy positions_write on public.positions
for insert to authenticated
with check (
  (select app_private.is_owner())
  or (
    facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
);

create policy positions_update on public.positions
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

create policy positions_delete on public.positions
for delete to authenticated
using (
  (select app_private.is_owner())
  or (
    state <> 'approved'
    and origin = 'generated'
    and facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
);

create or replace function app_private.same_crew_person(target uuid)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = target
      and p.facility_id = (select app_private.my_facility())
      and p.crew_id is not distinct from (select app_private.my_crew())
      and (select app_private.my_role()) = 'trainer'
  )
$$;

revoke all on function app_private.same_crew_person(uuid) from public;
grant execute on function app_private.same_crew_person(uuid) to authenticated;

create policy user_positions_select on public.user_positions
for select to authenticated
using (
  profile_id = (select auth.uid())
  or (select app_private.is_owner())
  or (
    facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
  or (select app_private.same_crew_person(profile_id))
);

create policy user_positions_insert on public.user_positions
for insert to authenticated
with check (
  (select app_private.is_owner())
  or (
    profile_id = (select auth.uid())
    and facility_id = (select app_private.my_facility())
  )
  or (
    facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
);

create policy user_positions_update on public.user_positions
for update to authenticated
using (
  (select app_private.is_owner())
  or (
    profile_id = (select auth.uid())
    and facility_id = (select app_private.my_facility())
  )
  or (
    facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
)
with check (
  (select app_private.is_owner())
  or (
    profile_id = (select auth.uid())
    and facility_id = (select app_private.my_facility())
  )
  or (
    facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
);

create policy user_positions_delete on public.user_positions
for delete to authenticated
using (
  (select app_private.is_owner())
  or (
    facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
);

create policy hours_select on public.hours_log
for select to authenticated
using (
  profile_id = (select auth.uid())
  or (select app_private.is_owner())
  or (
    facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
  or (select app_private.same_crew_person(profile_id))
);

create policy hours_insert on public.hours_log
for insert to authenticated
with check (
  (select app_private.is_owner())
  or (
    profile_id = (select auth.uid())
    and facility_id = (select app_private.my_facility())
  )
  or (
    facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
);

create policy hours_update on public.hours_log
for update to authenticated
using (
  profile_id = (select auth.uid())
  or (select app_private.is_owner())
  or (
    facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
)
with check (
  (select app_private.is_owner())
  or (
    profile_id = (select auth.uid())
    and facility_id = (select app_private.my_facility())
  )
  or (
    facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
);

create policy hours_delete on public.hours_log
for delete to authenticated
using (
  profile_id = (select auth.uid())
  or (select app_private.is_owner())
  or (
    facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
);

create policy currency_select on public.monthly_currency
for select to authenticated
using (
  profile_id = (select auth.uid())
  or (select app_private.is_owner())
  or (
    facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
  or (select app_private.same_crew_person(profile_id))
);

create policy currency_insert on public.monthly_currency
for insert to authenticated
with check (
  (select app_private.is_owner())
  or (
    profile_id = (select auth.uid())
    and facility_id = (select app_private.my_facility())
  )
  or (
    facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
);

create policy currency_update on public.monthly_currency
for update to authenticated
using (
  profile_id = (select auth.uid())
  or (select app_private.is_owner())
  or (
    facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
)
with check (
  (select app_private.is_owner())
  or (
    profile_id = (select auth.uid())
    and facility_id = (select app_private.my_facility())
  )
  or (
    facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
);

create policy currency_delete on public.monthly_currency
for delete to authenticated
using (
  profile_id = (select auth.uid())
  or (select app_private.is_owner())
  or (
    facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
);

comment on table public.user_positions is
  'Position entries: status, training start, and qualification date. Progress percent is derived.';
comment on table public.monthly_currency is
  'Hours logged for one person, one position, and one calendar month.';
