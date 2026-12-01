-- Quizlets are study sets. Flashcards are the cards in a set.
-- There is no exam-answer table. A card answer is a cited study fact, not a key.

create table public.quizlets (
  id bigint generated always as identity primary key,
  facility_id text not null references public.facilities (id) on delete cascade,
  position_id bigint references public.positions (id),
  title text not null,
  origin text not null default 'generated',
  state text not null default 'draft',
  approved_by uuid references public.profiles (id),
  approved_at timestamptz,
  verify_status text,
  job_id bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint quizlets_origin_check check (origin in ('catalog', 'generated')),
  constraint quizlets_state_check check (state in ('draft', 'approved', 'rejected')),
  constraint quizlets_verify_check check (verify_status is null or verify_status in ('passed', 'failed', 'needs_review')),
  constraint quizlets_title_check check (length(title) between 1 and 200)
);

create index quizlets_facility_id_idx on public.quizlets (facility_id);
create index quizlets_position_id_idx on public.quizlets (position_id);
create index quizlets_approved_by_idx on public.quizlets (approved_by);
create index quizlets_approved_read_idx
  on public.quizlets (facility_id, state)
  where state = 'approved';

create trigger quizlets_publish
before insert or update on public.quizlets
for each row execute function app_private.enforce_publication('quizlet');

create trigger quizlets_updated
before update on public.quizlets
for each row execute function app_private.set_updated_at();

create table public.flashcards (
  id bigint generated always as identity primary key,
  facility_id text not null references public.facilities (id) on delete cascade,
  quizlet_id bigint not null references public.quizlets (id) on delete cascade,
  prompt text not null,
  answer text not null,
  origin text not null default 'generated',
  state text not null default 'draft',
  approved_by uuid references public.profiles (id),
  approved_at timestamptz,
  verify_status text,
  job_id bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint flashcards_origin_check check (origin in ('catalog', 'generated')),
  constraint flashcards_state_check check (state in ('draft', 'approved', 'rejected')),
  constraint flashcards_verify_check check (verify_status is null or verify_status in ('passed', 'failed', 'needs_review')),
  constraint flashcards_prompt_check check (length(prompt) between 1 and 1000),
  constraint flashcards_answer_check check (length(answer) between 1 and 2000)
);

create index flashcards_facility_id_idx on public.flashcards (facility_id);
create index flashcards_quizlet_id_idx on public.flashcards (quizlet_id);
create index flashcards_approved_by_idx on public.flashcards (approved_by);
create index flashcards_approved_read_idx
  on public.flashcards (facility_id, state)
  where state = 'approved';

create or replace function app_private.guard_flashcard()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  quiz_facility text;
begin
  select q.facility_id into quiz_facility from public.quizlets q where q.id = new.quizlet_id;
  if quiz_facility is distinct from new.facility_id then
    raise exception 'flashcard and quizlet are not at the same station';
  end if;
  return new;
end;
$$;

revoke all on function app_private.guard_flashcard() from public;
grant execute on function app_private.guard_flashcard() to authenticated, service_role;

create trigger flashcards_same_station
before insert or update on public.flashcards
for each row execute function app_private.guard_flashcard();

create trigger flashcards_publish
before insert or update on public.flashcards
for each row execute function app_private.enforce_publication('flashcard');

create trigger flashcards_updated
before update on public.flashcards
for each row execute function app_private.set_updated_at();

alter table public.quizlets enable row level security;
alter table public.quizlets force row level security;
alter table public.flashcards enable row level security;
alter table public.flashcards force row level security;

revoke all on public.quizlets from public, anon;
revoke all on public.flashcards from public, anon;

grant select, insert, update, delete on public.quizlets to authenticated, service_role;
grant select, insert, update, delete on public.flashcards to authenticated, service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

create policy quizlets_select on public.quizlets
for select to authenticated
using (
  (select app_private.is_owner())
  or (
    facility_id = (select app_private.my_facility())
    and ((select app_private.is_station_admin()) or state = 'approved')
  )
);

create policy quizlets_insert on public.quizlets
for insert to authenticated
with check (
  (select app_private.is_owner())
  or (
    facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
);

create policy quizlets_update on public.quizlets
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

create policy quizlets_delete on public.quizlets
for delete to authenticated
using (
  (select app_private.is_owner())
  or (
    state <> 'approved'
    and facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
);

create policy flashcards_select on public.flashcards
for select to authenticated
using (
  (select app_private.is_owner())
  or (
    facility_id = (select app_private.my_facility())
    and ((select app_private.is_station_admin()) or state = 'approved')
  )
);

create policy flashcards_insert on public.flashcards
for insert to authenticated
with check (
  (select app_private.is_owner())
  or (
    facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
);

create policy flashcards_update on public.flashcards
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

create policy flashcards_delete on public.flashcards
for delete to authenticated
using (
  (select app_private.is_owner())
  or (
    state <> 'approved'
    and facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
);
