-- Names and a contact email on the person. The contact email is not the
-- sign-in address. Sign-in stays the username. Existing people may leave
-- these empty. Safe to run again.

alter table public.profiles add column if not exists first_name text;
alter table public.profiles add column if not exists last_name text;
alter table public.profiles add column if not exists contact_email text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_first_name_check') then
    alter table public.profiles
      add constraint profiles_first_name_check
      check (first_name is null or (char_length(btrim(first_name)) between 1 and 40 and first_name !~ '[0-9]{6}'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_last_name_check') then
    alter table public.profiles
      add constraint profiles_last_name_check
      check (last_name is null or (char_length(btrim(last_name)) between 1 and 40 and last_name !~ '[0-9]{6}'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_contact_email_check') then
    alter table public.profiles
      add constraint profiles_contact_email_check
      check (
        contact_email is null
        or (
          char_length(contact_email) between 6 and 120
          and contact_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
        )
      );
  end if;
end $$;

create unique index if not exists profiles_contact_email_lower_idx
  on public.profiles (lower(contact_email))
  where contact_email is not null;

comment on column public.profiles.contact_email is
  'A way to reach this person. Not the sign-in address and not a personnel identifier.';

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
