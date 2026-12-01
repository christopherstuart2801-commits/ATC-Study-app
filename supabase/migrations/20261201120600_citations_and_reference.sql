-- Citations and shared reference metadata. No file bytes.
-- A title that names a controlled manual is rejected by a check constraint.

create table public.citations (
  id bigint generated always as identity primary key,
  facility_id text not null references public.facilities (id) on delete cascade,
  upload_id bigint not null references public.station_uploads (id) on delete cascade,
  item_kind text not null,
  item_id bigint not null,
  locator text not null,
  quote text not null,
  created_at timestamptz not null default now(),
  constraint citations_kind_check check (
    item_kind in ('position', 'lesson', 'acad', 'quizlet', 'flashcard')
  ),
  constraint citations_locator_check check (length(locator) between 1 and 200),
  constraint citations_quote_check check (length(btrim(quote)) between 12 and 2000)
);

create index citations_facility_id_idx on public.citations (facility_id);
create index citations_upload_id_idx on public.citations (upload_id);
create index citations_item_idx on public.citations (item_kind, item_id);

create or replace function app_private.item_facility(kind text, item_id bigint)
returns text
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  found text;
begin
  if kind = 'position' then
    select p.facility_id into found from public.positions p where p.id = item_id;
  elsif kind = 'lesson' then
    select l.facility_id into found from public.lessons l where l.id = item_id;
  elsif kind = 'acad' then
    select a.facility_id into found from public.acads a where a.id = item_id;
  elsif kind = 'quizlet' then
    select q.facility_id into found from public.quizlets q where q.id = item_id;
  elsif kind = 'flashcard' then
    select f.facility_id into found from public.flashcards f where f.id = item_id;
  end if;
  return found;
end;
$$;

revoke all on function app_private.item_facility(text, bigint) from public;
grant execute on function app_private.item_facility(text, bigint) to authenticated, service_role;

create or replace function app_private.guard_citation()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  upload_facility text;
  item_facility text;
begin
  if tg_op = 'UPDATE' and (
    new.facility_id is distinct from old.facility_id
    or new.upload_id is distinct from old.upload_id
    or new.item_kind is distinct from old.item_kind
    or new.item_id is distinct from old.item_id
  ) then
    raise exception 'a citation cannot be moved to another item';
  end if;
  select u.facility_id into upload_facility
  from public.station_uploads u
  where u.id = new.upload_id;
  if upload_facility is distinct from new.facility_id then
    raise exception 'citation upload is not from this station';
  end if;
  item_facility := app_private.item_facility(new.item_kind, new.item_id);
  if item_facility is distinct from new.facility_id then
    raise exception 'citation item is not from this station';
  end if;
  return new;
end;
$$;

revoke all on function app_private.guard_citation() from public;
grant execute on function app_private.guard_citation() to authenticated, service_role;

create trigger citations_guard
before insert or update on public.citations
for each row execute function app_private.guard_citation();

create or replace function app_private.citation_touch()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  kind text := coalesce(new.item_kind, old.item_kind);
  target bigint := coalesce(new.item_id, old.item_id);
begin
  if current_user = 'service_role' and tg_op = 'INSERT' then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and new.quote is not distinct from old.quote
     and new.locator is not distinct from old.locator then
    return new;
  end if;
  if kind = 'position' then
    update public.positions
    set verify_status = 'needs_review',
        state = case when state = 'approved' then 'draft' else state end,
        approved_by = case when state = 'approved' then null else approved_by end,
        approved_at = case when state = 'approved' then null else approved_at end
    where id = target and origin = 'generated';
  elsif kind = 'lesson' then
    update public.lessons
    set verify_status = 'needs_review',
        state = case when state = 'approved' then 'draft' else state end,
        approved_by = case when state = 'approved' then null else approved_by end,
        approved_at = case when state = 'approved' then null else approved_at end
    where id = target and origin = 'generated';
  elsif kind = 'acad' then
    update public.acads
    set verify_status = 'needs_review',
        state = case when state = 'approved' then 'draft' else state end,
        approved_by = case when state = 'approved' then null else approved_by end,
        approved_at = case when state = 'approved' then null else approved_at end
    where id = target and origin = 'generated';
  elsif kind = 'quizlet' then
    update public.quizlets
    set verify_status = 'needs_review',
        state = case when state = 'approved' then 'draft' else state end,
        approved_by = case when state = 'approved' then null else approved_by end,
        approved_at = case when state = 'approved' then null else approved_at end
    where id = target and origin = 'generated';
  elsif kind = 'flashcard' then
    update public.flashcards
    set verify_status = 'needs_review',
        state = case when state = 'approved' then 'draft' else state end,
        approved_by = case when state = 'approved' then null else approved_by end,
        approved_at = case when state = 'approved' then null else approved_at end
    where id = target and origin = 'generated';
  end if;
  return coalesce(new, old);
end;
$$;

revoke all on function app_private.citation_touch() from public;
grant execute on function app_private.citation_touch() to authenticated, service_role;

create trigger citations_touch
after insert or update or delete on public.citations
for each row execute function app_private.citation_touch();

create table public.reference_pubs (
  id text primary key,
  title text not null,
  scope text not null,
  version_label text,
  official_url text,
  created_at timestamptz not null default now(),
  constraint reference_pubs_scope_check check (scope in ('universal')),
  constraint reference_pubs_controlled_check check (
    id !~* 'natops'
    and id !~* 'navair'
    and title !~* 'natops'
    and title !~* 'distribution statement c'
    and coalesce(version_label, '') !~* 'natops'
    and coalesce(official_url, '') !~* 'natops'
  )
);

create table public.facility_pubs (
  id bigint generated always as identity primary key,
  facility_id text not null references public.facilities (id) on delete cascade,
  code text not null,
  title text not null,
  version_label text,
  note text,
  created_at timestamptz not null default now(),
  constraint facility_pubs_unique unique (facility_id, code),
  constraint facility_pubs_note_check check (note is null or length(note) <= 300),
  constraint facility_pubs_controlled_check check (
    code !~* 'natops'
    and title !~* 'natops'
    and title !~* 'distribution statement c'
    and coalesce(note, '') !~* 'natops'
    and coalesce(note, '') !~* 'distribution statement c'
  )
);

create index facility_pubs_facility_id_idx on public.facility_pubs (facility_id);

alter table public.citations enable row level security;
alter table public.citations force row level security;
alter table public.reference_pubs enable row level security;
alter table public.reference_pubs force row level security;
alter table public.facility_pubs enable row level security;
alter table public.facility_pubs force row level security;

revoke all on public.citations from public, anon;
revoke all on public.reference_pubs from public, anon;
revoke all on public.facility_pubs from public, anon;

grant select, insert, update, delete on public.citations to authenticated, service_role;
grant select on public.reference_pubs to authenticated;
grant insert, update, delete on public.reference_pubs to authenticated;
grant select, insert, update, delete on public.reference_pubs to service_role;
grant select, insert, update, delete on public.facility_pubs to authenticated, service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

create policy citations_select on public.citations
for select to authenticated
using (
  (select app_private.is_owner())
  or (
    facility_id = (select app_private.my_facility())
    and (
      (select app_private.is_station_admin())
      or (
        item_kind = 'position' and exists (
          select 1 from public.positions p where p.id = item_id and p.state = 'approved'
        )
      )
      or (
        item_kind = 'lesson' and exists (
          select 1 from public.lessons l where l.id = item_id and l.state = 'approved'
        )
      )
      or (
        item_kind = 'acad' and exists (
          select 1 from public.acads a where a.id = item_id and a.state = 'approved'
        )
      )
      or (
        item_kind = 'quizlet' and exists (
          select 1 from public.quizlets q where q.id = item_id and q.state = 'approved'
        )
      )
      or (
        item_kind = 'flashcard' and exists (
          select 1 from public.flashcards f where f.id = item_id and f.state = 'approved'
        )
      )
    )
  )
);

create policy citations_write on public.citations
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

create policy reference_pubs_select on public.reference_pubs
for select to authenticated
using (true);

create policy reference_pubs_write on public.reference_pubs
for all to authenticated
using ((select app_private.is_owner()))
with check ((select app_private.is_owner()));

create policy facility_pubs_select on public.facility_pubs
for select to authenticated
using (
  (select app_private.is_owner())
  or facility_id = (select app_private.my_facility())
);

create policy facility_pubs_write on public.facility_pubs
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

comment on table public.reference_pubs is
  'Shared publication metadata and an official URL when one exists. No file bytes.';
comment on table public.facility_pubs is
  'Station publication metadata only. No file bytes and no controlled-manual titles.';
