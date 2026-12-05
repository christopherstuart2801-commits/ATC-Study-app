-- Sign-up codes. A code belongs to one station and one role. The person
-- signing up does not choose either. Public sign-up stays off; the join
-- function spends a code with the service role and creates the Auth user.
-- No personnel-identifier column.

create table public.access_codes (
  id bigint generated always as identity primary key,
  code text not null,
  facility_id text not null references public.facilities (id),
  role text not null default 'student',
  crew_id bigint references public.facility_crews (id),
  max_uses integer,
  use_count integer not null default 0,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  constraint access_codes_role_check check (role in ('student', 'trainer', 'station_admin')),
  constraint access_codes_code_check check (code ~ '^[A-Z0-9]{6,12}$'),
  constraint access_codes_max_uses_check check (max_uses is null or max_uses > 0),
  constraint access_codes_use_count_check check (use_count >= 0),
  constraint access_codes_uses_within_max check (max_uses is null or use_count <= max_uses)
);

create unique index access_codes_code_active_idx
  on public.access_codes (code)
  where revoked_at is null;

create index access_codes_facility_id_idx on public.access_codes (facility_id);
create index access_codes_crew_id_idx on public.access_codes (crew_id);
create index access_codes_created_by_idx on public.access_codes (created_by);

comment on table public.access_codes is
  'One sign-up code for a station and a role. Spending it creates an account. It does not store a personnel identifier.';

create or replace function app_private.guard_access_code()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.code := upper(btrim(coalesce(new.code, '')));
    if new.code = '' then
      new.code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
    end if;
    new.use_count := 0;
    new.revoked_at := null;
    if new.role is null then
      new.role := 'student';
    elsif new.role not in ('student', 'trainer', 'station_admin') then
      raise exception 'that role cannot be given with a code';
    end if;
    if current_user in ('postgres', 'supabase_admin', 'service_role')
       and auth.uid() is null then
      return new;
    end if;
    if coalesce(app_private.is_owner(), false) then
      if new.facility_id is null then
        raise exception 'a code needs a station';
      end if;
    elsif coalesce(app_private.is_station_admin(), false) then
      new.facility_id := app_private.my_facility();
      if new.facility_id is null then
        raise exception 'a code needs a station';
      end if;
    else
      raise exception 'only a station admin can create a code';
    end if;
    new.created_by := auth.uid();
    if new.crew_id is not null and not exists (
      select 1
      from public.facility_crews c
      where c.id = new.crew_id
        and c.facility_id = new.facility_id
    ) then
      raise exception 'crew does not belong to this station';
    end if;
    return new;
  end if;

  if current_user in ('postgres', 'supabase_admin') and auth.uid() is null then
    return new;
  end if;

  if current_user = 'service_role' then
    if new.facility_id is distinct from old.facility_id
       or new.role is distinct from old.role
       or new.code is distinct from old.code
       or new.crew_id is distinct from old.crew_id
       or new.max_uses is distinct from old.max_uses
       or new.expires_at is distinct from old.expires_at
       or new.created_by is distinct from old.created_by
       or new.created_at is distinct from old.created_at then
      raise exception 'the join job cannot change the code';
    end if;
    return new;
  end if;

  if new.facility_id is distinct from old.facility_id
     or new.role is distinct from old.role
     or new.code is distinct from old.code
     or new.crew_id is distinct from old.crew_id
     or new.max_uses is distinct from old.max_uses
     or new.expires_at is distinct from old.expires_at
     or new.use_count is distinct from old.use_count
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'only revoke is allowed';
  end if;
  if old.revoked_at is not null and new.revoked_at is null then
    raise exception 'a revoked code stays revoked';
  end if;
  if not coalesce(app_private.is_owner(), false) then
    if not coalesce(app_private.is_station_admin(), false)
       or old.facility_id is distinct from app_private.my_facility() then
      raise exception 'only a station admin can revoke a code for this station';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function app_private.guard_access_code() from public;
grant execute on function app_private.guard_access_code() to authenticated, service_role;

create trigger access_codes_guard
before insert or update on public.access_codes
for each row execute function app_private.guard_access_code();

-- Spends one use and returns the station and role. The caller cannot pass a role.
-- Granted to service_role only. The join function calls it.
create or replace function public.consume_access_code(p_code text)
returns table (facility_id text, role text, crew_id bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  got_id bigint;
  got_facility text;
  got_role text;
  got_crew bigint;
begin
  -- security definer runs as the owner, so current_user is not the caller.
  -- A user JWT must not spend a code. The join function uses the service role
  -- and does not send a user token, so auth.uid() is null.
  if auth.uid() is not null then
    raise exception 'invalid code' using errcode = '22023';
  end if;

  select a.id, a.facility_id, a.role, a.crew_id
  into got_id, got_facility, got_role, got_crew
  from public.access_codes a
  where a.code = upper(btrim(coalesce(p_code, '')))
    and a.revoked_at is null
    and (a.expires_at is null or a.expires_at > now())
    and (a.max_uses is null or a.use_count < a.max_uses)
  order by a.id
  limit 1
  for update;

  if not found then
    raise exception 'invalid code' using errcode = '22023';
  end if;

  update public.access_codes
  set use_count = use_count + 1
  where id = got_id;

  if got_crew is null and got_role in ('student', 'trainer') then
    select c.id
    into got_crew
    from public.facility_crews c
    where c.facility_id = got_facility
    order by c.id
    limit 1;
    if got_crew is null then
      raise exception 'this station has no crew' using errcode = '23514';
    end if;
  end if;

  return query select got_facility, got_role, got_crew;
end;
$$;

create or replace function public.release_access_code(p_code text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    raise exception 'invalid code' using errcode = '22023';
  end if;

  update public.access_codes
  set use_count = use_count - 1
  where code = upper(btrim(coalesce(p_code, '')))
    and revoked_at is null
    and use_count > 0;
end;
$$;

revoke all on function public.consume_access_code(text) from public, anon, authenticated;
revoke all on function public.release_access_code(text) from public, anon, authenticated;
grant execute on function public.consume_access_code(text) to service_role;
grant execute on function public.release_access_code(text) to service_role;

alter table public.access_codes enable row level security;
alter table public.access_codes force row level security;

revoke all on public.access_codes from public, anon;
grant select, insert, update on public.access_codes to authenticated;
grant select, insert, update, delete on public.access_codes to service_role;
grant usage, select on sequence public.access_codes_id_seq to authenticated, service_role;

create policy access_codes_select on public.access_codes
for select to authenticated
using (
  (select app_private.is_owner())
  or (
    facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
);

create policy access_codes_insert on public.access_codes
for insert to authenticated
with check (
  role in ('student', 'trainer', 'station_admin')
  and (
    (select app_private.is_owner())
    or (
      facility_id = (select app_private.my_facility())
      and (select app_private.is_station_admin())
    )
  )
);

create policy access_codes_update on public.access_codes
for update to authenticated
using (
  (select app_private.is_owner())
  or (
    facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
)
with check (
  role in ('student', 'trainer', 'station_admin')
  and (
    (select app_private.is_owner())
    or (
      facility_id = (select app_private.my_facility())
      and (select app_private.is_station_admin())
    )
  )
);
