-- VECTOR shared helpers. Not applied to the hosted project by this change.
-- Authorization reads live in app_private so PostgREST does not expose them.
-- current_profile is the only helper that bypasses RLS, and it returns the caller only.

create schema if not exists app_private;

revoke all on schema app_private from public;
grant usage on schema app_private to authenticated, service_role;

create or replace function app_private.current_profile()
returns table (id uuid, facility_id text, role text, crew_id bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return query
  select p.id, p.facility_id, p.role, p.crew_id
  from public.profiles p
  where p.id = (select auth.uid());
end;
$$;

create or replace function app_private.my_role()
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select c.role from app_private.current_profile() as c
$$;

create or replace function app_private.my_facility()
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select c.facility_id from app_private.current_profile() as c
$$;

create or replace function app_private.my_crew()
returns bigint
language sql
stable
security invoker
set search_path = ''
as $$
  select c.crew_id from app_private.current_profile() as c
$$;

create or replace function app_private.is_owner()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce((select c.role = 'owner' from app_private.current_profile() as c), false)
$$;

create or replace function app_private.is_station_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce((select c.role = 'station_admin' from app_private.current_profile() as c), false)
$$;

revoke all on function app_private.current_profile() from public;
revoke all on function app_private.my_role() from public;
revoke all on function app_private.my_facility() from public;
revoke all on function app_private.my_crew() from public;
revoke all on function app_private.is_owner() from public;
revoke all on function app_private.is_station_admin() from public;

grant execute on function app_private.current_profile() to authenticated;
grant execute on function app_private.my_role() to authenticated;
grant execute on function app_private.my_facility() to authenticated;
grant execute on function app_private.my_crew() to authenticated;
grant execute on function app_private.is_owner() to authenticated;
grant execute on function app_private.is_station_admin() to authenticated;

create or replace function app_private.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- Copies role and station onto the Auth user so a Worker can read app_metadata.
-- user_metadata is intentionally untouched. A direct call does nothing useful
-- because this is a trigger function and TG_OP is null outside a trigger.
create or replace function app_private.sync_auth_claims()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op is null then
    raise exception 'sync_auth_claims is a trigger only';
  end if;
  update auth.users
  set raw_app_meta_data =
    coalesce(raw_app_meta_data, '{}'::jsonb)
    || jsonb_build_object(
      'role', new.role,
      'facility_id', new.facility_id,
      'crew_id', new.crew_id
    )
  where id = new.id;
  return new;
end;
$$;

revoke all on function app_private.sync_auth_claims() from public;
grant execute on function app_private.sync_auth_claims() to authenticated;

-- Generated study items cannot be approved by the build job, and a passed cite
-- can be recorded only by that job (service_role). Catalog rows are the station
-- position list loaded with the schema. They are not AI drafts.
create or replace function app_private.enforce_publication()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  kind text := tg_argv[0];
  content_changed boolean := false;
begin
  if tg_op = 'UPDATE' and new.facility_id is distinct from old.facility_id then
    raise exception 'facility cannot change on this item';
  end if;
  if tg_op = 'UPDATE' and new.origin is distinct from old.origin then
    raise exception 'origin cannot change';
  end if;

  if tg_op = 'UPDATE'
     and new.origin = 'generated'
     and current_user is distinct from 'service_role'
     and (to_jsonb(new) - 'updated_at' - 'verify_status' - 'state' - 'approved_by' - 'approved_at' - 'job_id')
         is distinct from
         (to_jsonb(old) - 'updated_at' - 'verify_status' - 'state' - 'approved_by' - 'approved_at' - 'job_id')
  then
    content_changed := true;
    new.verify_status := 'needs_review';
    if new.state = 'approved' or old.state = 'approved' then
      new.state := 'draft';
      new.approved_by := null;
      new.approved_at := null;
    end if;
  end if;

  if new.origin = 'catalog' and new.state = 'approved' then
    return new;
  end if;

  if new.state = 'approved' then
    if new.origin = 'generated' and current_user = 'service_role' then
      raise exception 'the build job cannot approve an item';
    end if;
    if new.approved_by is null or new.approved_at is null then
      raise exception 'approval requires the approver and the time';
    end if;
    if new.origin = 'generated' and new.verify_status is distinct from 'passed' then
      raise exception 'a generated item cannot be approved until its cite passes';
    end if;
    if auth.uid() is not null and new.approved_by is distinct from auth.uid() then
      raise exception 'approved_by must be the signed-in approver';
    end if;
    if not exists (
      select 1
      from public.profiles p
      where p.id = new.approved_by
        and (p.role = 'owner' or (p.role = 'station_admin' and p.facility_id = new.facility_id))
    ) then
      raise exception 'approver must be a station admin for this station or the owner';
    end if;
    if new.origin = 'generated' and not exists (
      select 1
      from public.citations c
      where c.item_kind = kind
        and c.item_id = new.id
        and length(btrim(c.quote)) > 0
    ) then
      raise exception 'a generated item needs a citation before it can be approved';
    end if;
  elsif new.approved_by is not null or new.approved_at is not null then
    raise exception 'approver is stored only while the item is approved';
  end if;

  if new.verify_status = 'passed'
     and current_user is distinct from 'service_role'
     and (tg_op = 'INSERT' or old.verify_status is distinct from 'passed' or content_changed)
  then
    raise exception 'only the verification job can mark a cite passed';
  end if;

  return new;
end;
$$;

revoke all on function app_private.enforce_publication() from public;
grant execute on function app_private.enforce_publication() to authenticated, service_role;
