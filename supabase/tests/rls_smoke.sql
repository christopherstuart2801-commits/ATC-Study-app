-- RLS smoke test. Runs as the superuser against a disposable local database.
-- Expects the migrations, including the KNFG catalog seed, to already be applied.

insert into public.facilities (id, name, item_prefix)
values ('KNYL', 'Second station', 'NYL');

insert into public.facility_crews (facility_id, name)
values ('KNYL', 'Crew 1');

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'harris@example.test'),
  ('22222222-2222-2222-2222-222222222222', 'stuart@example.test'),
  ('33333333-3333-3333-3333-333333333333', 'trainer@example.test'),
  ('44444444-4444-4444-4444-444444444444', 'crew2@example.test'),
  ('55555555-5555-5555-5555-555555555555', 'nyl@example.test'),
  ('66666666-6666-6666-6666-666666666666', 'owner@example.test');

insert into public.profiles (id, username, display_name, facility_id, crew_id, role)
select '11111111-1111-1111-1111-111111111111', 'harris', 'Harris', 'KNFG', c.id, 'station_admin'
from public.facility_crews c where c.facility_id = 'KNFG' and c.name = 'Crew 1';

insert into public.profiles (id, username, display_name, facility_id, crew_id, role)
select '22222222-2222-2222-2222-222222222222', 'stuart', 'Stuart', 'KNFG', c.id, 'student'
from public.facility_crews c where c.facility_id = 'KNFG' and c.name = 'Crew 1';

insert into public.profiles (id, username, display_name, facility_id, crew_id, role)
select '33333333-3333-3333-3333-333333333333', 'trainer', 'Trainer', 'KNFG', c.id, 'trainer'
from public.facility_crews c where c.facility_id = 'KNFG' and c.name = 'Crew 1';

insert into public.profiles (id, username, display_name, facility_id, crew_id, role)
select '44444444-4444-4444-4444-444444444444', 'crew2', 'Crew Two', 'KNFG', c.id, 'student'
from public.facility_crews c where c.facility_id = 'KNFG' and c.name = 'Crew 2';

insert into public.profiles (id, username, display_name, facility_id, crew_id, role)
select '55555555-5555-5555-5555-555555555555', 'nyladmin', 'Other Station', 'KNYL', c.id, 'station_admin'
from public.facility_crews c where c.facility_id = 'KNYL' and c.name = 'Crew 1';

insert into public.profiles (id, username, display_name, facility_id, role)
values ('66666666-6666-6666-6666-666666666666', 'owner', 'Owner', null, 'owner');

insert into public.lessons (facility_id, public_id, title, kind, origin, state, verify_status)
values ('KNFG', 'NFG DRAFT LESSON 1', 'Draft lesson', 'acad', 'generated', 'draft', 'needs_review');

insert into public.positions (facility_id, code, name, area, origin, state, verify_status)
values ('KNYL', 'gnd', 'Ground Control', 'Tower', 'catalog', 'approved', 'passed');

insert into public.station_uploads (
  facility_id, uploaded_by, original_filename, r2_key, file_type, byte_size, doc_type,
  attestation_accepted, attestation_text, attestation_at, status
) values (
  'KNFG', '11111111-1111-1111-1111-111111111111', 'sample.txt',
  'stations/KNFG/1/sample.txt', 'text/plain', 80, 'other',
  true, 'unclassified, not Distribution C, not NATOPS', now(), 'processed'
);

insert into public.source_chunks (facility_id, upload_id, chunk_index, locator, body)
select 'KNFG', u.id, 0, 'p.1',
  'Ground Control coordinates runway crossings with Local Control before the aircraft moves.'
from public.station_uploads u
where u.facility_id = 'KNFG';

insert into public.station_uploads (
  facility_id, original_filename, file_type, byte_size, doc_type,
  attestation_accepted, attestation_text, attestation_at, status
) values (
  'KNYL', 'other.txt', 'text/plain', 20, 'other',
  true, 'unclassified, not Distribution C, not NATOPS', now(), 'received'
);

do $$
declare
  n int;
begin
  select count(*) into n
  from pg_class c
  join pg_namespace ns on ns.oid = c.relnamespace
  where ns.nspname = 'public'
    and c.relkind = 'r'
    and not (c.relrowsecurity and c.relforcerowsecurity);
  if n <> 0 then
    raise exception 'a public table is missing forced RLS';
  end if;

  select count(*) into n
  from pg_class c
  join pg_namespace ns on ns.oid = c.relnamespace
  where ns.nspname = 'public'
    and c.relkind = 'v'
    and not exists (
      select 1
      from pg_options_to_table(c.reloptions) o
      where o.option_name = 'security_invoker' and o.option_value = 'true'
    );
  if n <> 0 then
    raise exception 'a public view is not security_invoker';
  end if;

  select count(*) into n
  from information_schema.role_table_grants
  where grantee = 'anon' and table_schema = 'public';
  if n <> 0 then
    raise exception 'anon still has a public table grant';
  end if;

  select count(*) into n
  from pg_constraint c
  join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
  where c.contype = 'f'
    and c.connamespace = 'public'::regnamespace
    and not exists (
      select 1 from pg_index i
      where i.indrelid = c.conrelid and a.attnum = any(i.indkey)
    );
  if n <> 0 then
    raise exception 'a foreign key is missing an index';
  end if;
end $$;

begin;
set local role anon;
do $$
begin
  begin
    perform 1 from public.profiles;
    raise exception 'anon read should be denied';
  exception
    when insufficient_privilege then
      null;
  end;
end $$;
commit;

-- Student sees catalog positions at KNFG, not the other station, not drafts, not uploads.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);

do $$
declare
  n int;
begin
  select count(*) into n from public.positions where facility_id = 'KNFG' and origin = 'catalog';
  if n <> 6 then
    raise exception 'student should see the six KNFG catalog positions, saw %', n;
  end if;
  select count(*) into n from public.positions where facility_id = 'KNYL';
  if n <> 0 then
    raise exception 'student can see another station';
  end if;
  select count(*) into n from public.lessons;
  if n <> 0 then
    raise exception 'student can see a draft lesson';
  end if;
  select count(*) into n from public.profiles where username <> 'stuart';
  if n <> 0 then
    raise exception 'student can see another person';
  end if;
  select count(*) into n from public.station_uploads;
  if n <> 0 then
    raise exception 'student can see uploads';
  end if;
  select count(*) into n from public.source_chunks;
  if n <> 0 then
    raise exception 'student can see source chunks';
  end if;
  select count(*) into n from public.reference_pubs;
  if n <> 1 then
    raise exception 'student should see the shared reference row';
  end if;
  begin
    insert into public.reference_pubs (id, title, scope)
    values ('NAVAIR 00-80T-114', 'NATOPS manual', 'universal');
    raise exception 'controlled title insert should fail';
  exception
    when check_violation then
      null;
    when insufficient_privilege then
      null;
  end;
end $$;
commit;

-- Trainer reads the same crew and not Crew 2. No uploads.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', true);
do $$
declare
  n int;
begin
  select count(*) into n from public.profiles where username = 'stuart';
  if n <> 1 then
    raise exception 'trainer should see the same crew';
  end if;
  select count(*) into n from public.profiles where username = 'crew2';
  if n <> 0 then
    raise exception 'trainer can see the other crew';
  end if;
  select count(*) into n from public.station_uploads;
  if n <> 0 then
    raise exception 'trainer can see uploads';
  end if;
  begin
    update public.lessons set title = 'changed';
    if found then
      raise exception 'trainer updated a lesson';
    end if;
  end;
end $$;
commit;

-- Other station admin cannot see KNFG people or chunks.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '55555555-5555-5555-5555-555555555555', true);
do $$
declare
  n int;
begin
  select count(*) into n from public.profiles where facility_id = 'KNFG';
  if n <> 0 then
    raise exception 'other station can see KNFG people';
  end if;
  select count(*) into n from public.source_chunks where facility_id = 'KNFG';
  if n <> 0 then
    raise exception 'other station can see KNFG chunks';
  end if;
  select count(*) into n from public.positions where facility_id = 'KNFG';
  if n <> 0 then
    raise exception 'other station can see KNFG positions';
  end if;
end $$;
commit;

-- Owner sees both stations.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '66666666-6666-6666-6666-666666666666', true);
do $$
declare
  n int;
begin
  select count(*) into n from public.facilities;
  if n <> 2 then
    raise exception 'owner should see both stations, saw %', n;
  end if;
end $$;
commit;

-- Station admin sees the draft, and cannot approve a failed cite.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
do $$
declare
  n int;
  lesson bigint;
begin
  select count(*) into n from public.lessons where public_id = 'NFG DRAFT LESSON 1';
  if n <> 1 then
    raise exception 'station admin should see the draft';
  end if;
  select count(*) into n from public.station_uploads where facility_id = 'KNYL';
  if n <> 0 then
    raise exception 'station admin can see another station upload';
  end if;
  select id into lesson from public.lessons where public_id = 'NFG DRAFT LESSON 1';
  begin
    update public.lessons
    set state = 'approved', verify_status = 'failed',
        approved_by = '11111111-1111-1111-1111-111111111111',
        approved_at = now()
    where id = lesson;
    raise exception 'failed cite was approved';
  exception
    when others then
      if sqlerrm not like '%cite passes%' and sqlerrm not like '%verification job%' then
        raise;
      end if;
  end;
  begin
    update public.lessons
    set state = 'approved', approved_by = null, approved_at = null
    where id = lesson;
    raise exception 'approval without an approver was stored';
  exception
    when others then
      if sqlerrm = 'approval without an approver was stored' then
        raise;
      end if;
      if sqlerrm not like '%approver%' and sqlerrm not like '%cite%' then
        raise;
      end if;
  end;
end $$;
commit;

-- The build role cannot approve. It can mark a cite passed.
begin;
set local role service_role;
do $$
declare
  lesson bigint;
  upload bigint;
begin
  select id into lesson from public.lessons where public_id = 'NFG DRAFT LESSON 1';
  select id into upload from public.station_uploads where facility_id = 'KNFG';
  insert into public.citations (facility_id, upload_id, item_kind, item_id, locator, quote)
  values (
    'KNFG', upload, 'lesson', lesson, 'p.1',
    'Ground Control coordinates runway crossings with Local Control'
  );
  update public.lessons set verify_status = 'passed' where id = lesson;
  begin
    update public.lessons
    set state = 'approved',
        approved_by = '11111111-1111-1111-1111-111111111111',
        approved_at = now()
    where id = lesson;
    raise exception 'build job approved an item';
  exception
    when others then
      if sqlerrm not like '%build job cannot approve%' then
        raise;
      end if;
  end;
end $$;
commit;

-- Station admin approves the passed item. Student can then read it.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
update public.lessons
set state = 'approved',
    approved_by = '11111111-1111-1111-1111-111111111111',
    approved_at = now()
where public_id = 'NFG DRAFT LESSON 1';
commit;

begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);
do $$
declare
  n int;
begin
  select count(*) into n from public.lessons where public_id = 'NFG DRAFT LESSON 1' and state = 'approved';
  if n <> 1 then
    raise exception 'student should see the approved lesson';
  end if;
  select count(*) into n from public.citations;
  if n <> 1 then
    raise exception 'student should see the cite on the approved lesson';
  end if;
end $$;
commit;

-- Editing the quote returns the item to draft and the student loses it.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
update public.citations
set quote = 'Ground Control coordinates runway crossings with Local before movement'
where locator = 'p.1';
commit;

begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);
do $$
declare
  n int;
begin
  select count(*) into n from public.lessons where public_id = 'NFG DRAFT LESSON 1';
  if n <> 0 then
    raise exception 'student can still see a lesson whose cite was edited';
  end if;
end $$;
commit;

-- A station admin cannot grant the owner role.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
do $$
begin
  begin
    update public.profiles set role = 'owner' where username = 'stuart';
    raise exception 'station admin granted owner';
  exception
    when others then
      if sqlerrm = 'station admin granted owner' then
        raise;
      end if;
      if sqlerrm not like '%only the owner%' then
        raise;
      end if;
  end;
end $$;
commit;
