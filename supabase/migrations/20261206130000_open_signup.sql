-- Open sign-up. A new account is a student and stays pending until the
-- personal email is confirmed. Existing accounts are already confirmed.
-- The service role writes the log, the token, and the confirmation.
-- cs and that station's admins can read the log. Nobody else can.

alter table public.profiles
  add column if not exists email_confirmed_at timestamptz;

update public.profiles
set email_confirmed_at = coalesce(created_at, now())
where email_confirmed_at is null;

comment on column public.profiles.email_confirmed_at is
  'When the personal email was confirmed. Null means the account is pending.';

create or replace function app_private.guard_profile()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.username = lower(btrim(new.username));
  if new.first_name is not null then
    new.first_name := btrim(new.first_name);
    if new.first_name = '' then new.first_name := null; end if;
  end if;
  if new.last_name is not null then
    new.last_name := btrim(new.last_name);
    if new.last_name = '' then new.last_name := null; end if;
  end if;
  if new.contact_email is not null then
    new.contact_email := lower(btrim(new.contact_email));
    if new.contact_email = '' then new.contact_email := null; end if;
  end if;
  if tg_op = 'UPDATE' and new.id is distinct from old.id then
    raise exception 'profile id cannot change';
  end if;
  if tg_op = 'UPDATE'
     and new.email_confirmed_at is distinct from old.email_confirmed_at
     and current_user not in ('postgres', 'supabase_admin', 'service_role') then
    raise exception 'only the station can confirm an email';
  end if;
  if tg_op = 'UPDATE'
     and new.role is distinct from old.role
     and auth.uid() is not null
     and new.id = auth.uid()
     and current_user not in ('postgres', 'supabase_admin') then
    raise exception 'you cannot change your own role';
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

create or replace function public.email_confirmed()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.email_confirmed_at is not null
    from public.profiles p
    where p.id = auth.uid()
  ), false);
$$;

revoke all on function public.email_confirmed() from public;
grant execute on function public.email_confirmed() to authenticated, service_role;

create table if not exists public.signup_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  display_name text not null,
  email text not null,
  facility_id text not null references public.facilities (id),
  created_at timestamptz not null default now(),
  confirmed_at timestamptz,
  signup_ip text not null
);

create index if not exists signup_log_facility_created_idx
  on public.signup_log (facility_id, created_at desc);

comment on table public.signup_log is
  'Who opened an account. Readable by cs and that station''s admins.';

alter table public.signup_log enable row level security;
alter table public.signup_log force row level security;
revoke all on public.signup_log from public, anon;
grant select on public.signup_log to authenticated;
grant select, insert, update, delete on public.signup_log to service_role;

create policy signup_log_select on public.signup_log
for select to authenticated
using (
  exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.username = 'cs'
  )
  or exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.facility_id = signup_log.facility_id
      and p.role in ('station_admin', 'owner')
  )
);

create table if not exists public.signup_throttle (
  id bigint generated always as identity primary key,
  bucket text not null,
  created_at timestamptz not null default now()
);

create index if not exists signup_throttle_bucket_created_idx
  on public.signup_throttle (bucket, created_at desc);

alter table public.signup_throttle enable row level security;
alter table public.signup_throttle force row level security;
revoke all on public.signup_throttle from public, anon, authenticated;
grant select, insert, delete on public.signup_throttle to service_role;

create table if not exists public.signup_confirms (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz
);

alter table public.signup_confirms enable row level security;
alter table public.signup_confirms force row level security;
revoke all on public.signup_confirms from public, anon, authenticated;
grant select, insert, update, delete on public.signup_confirms to service_role;

create policy profiles_email_gate on public.profiles
as restrictive
for all
to authenticated
using (
  id = (select auth.uid())
  or (select public.email_confirmed())
)
with check (
  id = (select auth.uid())
  or (select public.email_confirmed())
);

do $$
declare r record;
begin
  for r in
    select tablename
    from pg_tables
    where schemaname = 'public'
      and tablename not in ('profiles', 'signup_throttle', 'signup_confirms')
  loop
    execute format('drop policy if exists email_gate on public.%I', r.tablename);
    execute format(
      'create policy email_gate on public.%I as restrictive for all to authenticated using (public.email_confirmed()) with check (public.email_confirmed())',
      r.tablename
    );
  end loop;
end $$;
