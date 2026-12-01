-- Stations, crews, and people. No password column and no personnel-identifier column.
-- Role and station used for access live on profiles. A trigger mirrors them into
-- auth.users.raw_app_meta_data. It does not write user_metadata.

create table public.facilities (
  id text primary key,
  name text not null,
  item_prefix text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint facilities_id_check check (id ~ '^[A-Z0-9]{3,4}$'),
  constraint facilities_prefix_check check (item_prefix ~ '^[A-Z0-9]{3,4}$')
);

create table public.facility_crews (
  id bigint generated always as identity primary key,
  facility_id text not null references public.facilities (id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  constraint facility_crews_name_unique unique (facility_id, name)
);

create index facility_crews_facility_id_idx on public.facility_crews (facility_id);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null,
  display_name text not null,
  facility_id text references public.facilities (id),
  crew_id bigint references public.facility_crews (id),
  role text not null,
  previous_facility_id text references public.facilities (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_role_check check (role in ('student', 'trainer', 'station_admin', 'owner')),
  constraint profiles_username_check check (username ~ '^[a-z0-9._-]{1,80}$'),
  constraint profiles_username_not_digits check (username !~ '^[0-9]+$'),
  constraint profiles_owner_facility_check check (role = 'owner' or facility_id is not null),
  constraint profiles_crew_check check (role not in ('student', 'trainer') or crew_id is not null)
);

create unique index profiles_username_lower_idx on public.profiles (lower(username));
create index profiles_facility_id_idx on public.profiles (facility_id);
create index profiles_crew_id_idx on public.profiles (crew_id);
create index profiles_previous_facility_id_idx on public.profiles (previous_facility_id);

create or replace function app_private.guard_profile()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.username = lower(btrim(new.username));
  if tg_op = 'UPDATE' and new.id is distinct from old.id then
    raise exception 'profile id cannot change';
  end if;
  if tg_op = 'UPDATE' and new.facility_id is distinct from old.facility_id then
    if current_user not in ('postgres', 'supabase_admin')
       and (auth.uid() is null or not app_private.is_owner()) then
      raise exception 'only the owner can move a person to another station';
    end if;
    if new.previous_facility_id is null then
      new.previous_facility_id = old.facility_id;
    end if;
  end if;
  if new.role = 'owner'
     and (tg_op = 'INSERT' or old.role is distinct from 'owner')
     and current_user not in ('postgres', 'supabase_admin')
     and (auth.uid() is null or not app_private.is_owner()) then
    raise exception 'only the owner can grant the owner role';
  end if;
  if new.crew_id is not null then
    if not exists (
      select 1
      from public.facility_crews c
      where c.id = new.crew_id
        and c.facility_id = new.facility_id
    ) then
      raise exception 'crew does not belong to this station';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function app_private.guard_profile() from public;
grant execute on function app_private.guard_profile() to authenticated, service_role;

create trigger profiles_guard
before insert or update on public.profiles
for each row execute function app_private.guard_profile();

create trigger profiles_updated
before update on public.profiles
for each row execute function app_private.set_updated_at();

create trigger profiles_sync_claims
after insert or update of role, facility_id, crew_id on public.profiles
for each row execute function app_private.sync_auth_claims();

alter table public.facilities enable row level security;
alter table public.facilities force row level security;
alter table public.facility_crews enable row level security;
alter table public.facility_crews force row level security;
alter table public.profiles enable row level security;
alter table public.profiles force row level security;

revoke all on public.facilities from public, anon;
revoke all on public.facility_crews from public, anon;
revoke all on public.profiles from public, anon;

grant select on public.facilities to authenticated;
grant insert, update on public.facilities to authenticated;
grant select, insert, update, delete on public.facility_crews to authenticated;
grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.facilities to service_role;
grant select, insert, update, delete on public.facility_crews to service_role;
grant select, insert, update, delete on public.profiles to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

create policy facilities_select on public.facilities
for select to authenticated
using (
  id = (select app_private.my_facility())
  or (select app_private.is_owner())
);

create policy facilities_insert on public.facilities
for insert to authenticated
with check ((select app_private.is_owner()));

create policy facilities_update on public.facilities
for update to authenticated
using ((select app_private.is_owner()))
with check ((select app_private.is_owner()));

create policy crews_select on public.facility_crews
for select to authenticated
using (
  facility_id = (select app_private.my_facility())
  or (select app_private.is_owner())
);

create policy crews_write on public.facility_crews
for all to authenticated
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

create policy profiles_select on public.profiles
for select to authenticated
using (
  id = (select auth.uid())
  or (select app_private.is_owner())
  or (
    facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
  or (
    facility_id = (select app_private.my_facility())
    and (select app_private.my_role()) = 'trainer'
    and crew_id is not distinct from (select app_private.my_crew())
  )
);

create policy profiles_insert on public.profiles
for insert to authenticated
with check (
  (select app_private.is_owner())
  or (
    (select app_private.is_station_admin())
    and facility_id = (select app_private.my_facility())
    and role in ('student', 'trainer', 'station_admin')
  )
);

create policy profiles_update_admin on public.profiles
for update to authenticated
using (
  (select app_private.is_station_admin())
  and facility_id = (select app_private.my_facility())
  and role <> 'owner'
)
with check (
  (select app_private.is_station_admin())
  and facility_id = (select app_private.my_facility())
  and role <> 'owner'
);

create policy profiles_update_owner on public.profiles
for update to authenticated
using ((select app_private.is_owner()))
with check ((select app_private.is_owner()));

create policy profiles_delete on public.profiles
for delete to authenticated
using (
  (select app_private.is_owner())
  or (
    (select app_private.is_station_admin())
    and facility_id = (select app_private.my_facility())
    and role in ('student', 'trainer')
    and id <> (select auth.uid())
  )
);

comment on table public.profiles is
  'One person. Username is operating initials. Auth holds the password. No personnel identifier is stored.';
