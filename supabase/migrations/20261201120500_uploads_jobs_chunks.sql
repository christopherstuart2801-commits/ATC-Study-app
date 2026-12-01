-- Uploads, jobs, and the text chunks the cite check uses.
-- The file itself lives in private R2. This table stores the key, not the bytes.
-- Students and trainers have no policies on these tables.

create table public.station_uploads (
  id bigint generated always as identity primary key,
  facility_id text not null references public.facilities (id) on delete cascade,
  uploaded_by uuid references public.profiles (id),
  original_filename text not null,
  r2_key text,
  file_type text not null,
  byte_size bigint not null,
  doc_type text not null,
  attestation_accepted boolean not null,
  attestation_text text not null,
  attestation_at timestamptz not null,
  status text not null,
  created_at timestamptz not null default now(),
  constraint station_uploads_filename_check check (
    length(original_filename) between 1 and 200
    and original_filename !~ '[\\/]'
  ),
  constraint station_uploads_r2_key_check check (r2_key is null or r2_key !~* '^https?://'),
  constraint station_uploads_size_check check (byte_size >= 0 and byte_size <= 20000000),
  constraint station_uploads_doc_type_check check (
    doc_type in ('local_lq', 'strip_guide', 'facman_chapter', 'qual_sheet', 'other')
  ),
  constraint station_uploads_attestation_check check (
    attestation_accepted = true
    and attestation_text = 'unclassified, not Distribution C, not NATOPS'
  ),
  constraint station_uploads_status_check check (
    status in ('received', 'rejected', 'processing', 'processed', 'failed')
  ),
  constraint station_uploads_rejected_has_no_object check (
    status <> 'rejected' or r2_key is null
  )
);

create index station_uploads_facility_id_idx on public.station_uploads (facility_id);
create index station_uploads_uploaded_by_idx on public.station_uploads (uploaded_by);

create table public.generation_jobs (
  id bigint generated always as identity primary key,
  facility_id text not null references public.facilities (id) on delete cascade,
  status text not null,
  stage text,
  started_at timestamptz,
  finished_at timestamptz,
  error text,
  note text,
  model text,
  prompt_tokens integer,
  completion_tokens integer,
  created_at timestamptz not null default now(),
  constraint generation_jobs_status_check check (status in ('queued', 'running', 'succeeded', 'failed')),
  constraint generation_jobs_stage_check check (
    stage is null or stage in ('extract', 'chunk', 'generate', 'verify')
  ),
  constraint generation_jobs_error_check check (error is null or length(error) <= 500),
  constraint generation_jobs_note_check check (note is null or length(note) <= 500),
  constraint generation_jobs_tokens_check check (
    (prompt_tokens is null or prompt_tokens >= 0)
    and (completion_tokens is null or completion_tokens >= 0)
  )
);

create index generation_jobs_facility_id_idx on public.generation_jobs (facility_id);

create table public.generation_job_uploads (
  job_id bigint not null references public.generation_jobs (id) on delete cascade,
  upload_id bigint not null references public.station_uploads (id) on delete cascade,
  primary key (job_id, upload_id)
);

create index generation_job_uploads_upload_id_idx on public.generation_job_uploads (upload_id);

create table public.source_chunks (
  id bigint generated always as identity primary key,
  facility_id text not null references public.facilities (id) on delete cascade,
  upload_id bigint not null references public.station_uploads (id) on delete cascade,
  chunk_index integer not null,
  locator text not null,
  body text not null,
  created_at timestamptz not null default now(),
  constraint source_chunks_unique unique (upload_id, chunk_index),
  constraint source_chunks_index_check check (chunk_index >= 0),
  constraint source_chunks_locator_check check (length(locator) between 1 and 200),
  constraint source_chunks_body_check check (length(body) between 1 and 12000)
);

create index source_chunks_facility_id_idx on public.source_chunks (facility_id);
create index source_chunks_upload_id_idx on public.source_chunks (upload_id);

alter table public.positions
  add constraint positions_job_id_fkey
  foreign key (job_id) references public.generation_jobs (id);

alter table public.lessons
  add constraint lessons_job_id_fkey
  foreign key (job_id) references public.generation_jobs (id);

alter table public.acads
  add constraint acads_job_id_fkey
  foreign key (job_id) references public.generation_jobs (id);

alter table public.quizlets
  add constraint quizlets_job_id_fkey
  foreign key (job_id) references public.generation_jobs (id);

alter table public.flashcards
  add constraint flashcards_job_id_fkey
  foreign key (job_id) references public.generation_jobs (id);

create index positions_job_id_idx on public.positions (job_id);
create index lessons_job_id_idx on public.lessons (job_id);
create index acads_job_id_idx on public.acads (job_id);
create index quizlets_job_id_idx on public.quizlets (job_id);
create index flashcards_job_id_idx on public.flashcards (job_id);

alter table public.station_uploads enable row level security;
alter table public.station_uploads force row level security;
alter table public.generation_jobs enable row level security;
alter table public.generation_jobs force row level security;
alter table public.generation_job_uploads enable row level security;
alter table public.generation_job_uploads force row level security;
alter table public.source_chunks enable row level security;
alter table public.source_chunks force row level security;

revoke all on public.station_uploads from public, anon;
revoke all on public.generation_jobs from public, anon;
revoke all on public.generation_job_uploads from public, anon;
revoke all on public.source_chunks from public, anon;

-- The browser may read job and upload rows. The Worker inserts them with the
-- server key. Authenticated users do not get insert on these tables.
grant select on public.station_uploads to authenticated;
grant select on public.generation_jobs to authenticated;
grant select on public.generation_job_uploads to authenticated;
grant select on public.source_chunks to authenticated;
grant select, insert, update, delete on public.station_uploads to service_role;
grant select, insert, update, delete on public.generation_jobs to service_role;
grant select, insert, update, delete on public.generation_job_uploads to service_role;
grant select, insert, update, delete on public.source_chunks to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

create policy uploads_select on public.station_uploads
for select to authenticated
using (
  (select app_private.is_owner())
  or (
    facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
);

create policy jobs_select on public.generation_jobs
for select to authenticated
using (
  (select app_private.is_owner())
  or (
    facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
);

create policy job_uploads_select on public.generation_job_uploads
for select to authenticated
using (
  exists (
    select 1 from public.generation_jobs j
    where j.id = job_id
  )
);

create policy chunks_select on public.source_chunks
for select to authenticated
using (
  (select app_private.is_owner())
  or (
    facility_id = (select app_private.my_facility())
    and (select app_private.is_station_admin())
  )
);

comment on table public.generation_jobs is
  'Build status only. error and note stay short and must not hold document text.';
comment on table public.source_chunks is
  'Station text used to check cites. Students and trainers cannot read these rows.';
