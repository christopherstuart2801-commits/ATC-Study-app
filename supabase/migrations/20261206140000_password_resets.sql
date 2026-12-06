-- One-time password reset tokens. Only the hash is stored. The service
-- role writes and reads this table. No one else can.

create table if not exists public.password_resets (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz
);

create index if not exists password_resets_user_idx
  on public.password_resets (user_id, used_at);

alter table public.password_resets enable row level security;
alter table public.password_resets force row level security;
revoke all on public.password_resets from public, anon, authenticated;
grant select, insert, update, delete on public.password_resets to service_role;
