-- WebAuthn public keys for Face ID / fingerprint. The private key stays on
-- the device. This table never has a column for it. Challenges are for the
-- join and passkey functions only.

create table public.passkeys (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  credential_id text not null,
  public_key text not null,
  counter bigint not null default 0,
  rp_id text not null,
  transports text[] not null default '{}',
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  constraint passkeys_credential_id_check check (
    length(credential_id) between 16 and 512
    and credential_id ~ '^[A-Za-z0-9_-]+$'
  ),
  constraint passkeys_public_key_check check (length(public_key) between 16 and 4096),
  constraint passkeys_counter_check check (counter >= 0),
  constraint passkeys_rp_id_check check (rp_id ~ '^[a-z0-9.-]{1,253}$')
);

create unique index passkeys_credential_id_idx on public.passkeys (credential_id);
create index passkeys_profile_id_idx on public.passkeys (profile_id);

comment on table public.passkeys is
  'One platform passkey public key. Own rows only. The private key is never stored.';
comment on column public.passkeys.public_key is
  'WebAuthn public key, base64url. The private key stays on the device and is never stored.';

create table public.passkey_challenges (
  id bigint generated always as identity primary key,
  profile_id uuid references public.profiles (id) on delete cascade,
  kind text not null,
  challenge text not null,
  rp_id text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  constraint passkey_challenges_kind_check check (kind in ('registration', 'authentication')),
  constraint passkey_challenges_challenge_check check (length(challenge) between 16 and 512)
);

create index passkey_challenges_profile_id_idx on public.passkey_challenges (profile_id);
create index passkey_challenges_expires_at_idx on public.passkey_challenges (expires_at);

comment on table public.passkey_challenges is
  'Short-lived WebAuthn challenges. Not readable by signed-in users.';

alter table public.passkeys enable row level security;
alter table public.passkeys force row level security;
alter table public.passkey_challenges enable row level security;
alter table public.passkey_challenges force row level security;

revoke all on public.passkeys from public, anon;
revoke all on public.passkey_challenges from public, anon, authenticated;

grant select, delete on public.passkeys to authenticated;
grant select, insert, update, delete on public.passkeys to service_role;
grant select, insert, update, delete on public.passkey_challenges to service_role;
grant usage, select on sequence public.passkeys_id_seq to service_role;
grant usage, select on sequence public.passkey_challenges_id_seq to service_role;

create policy passkeys_select on public.passkeys
for select to authenticated
using (profile_id = (select auth.uid()));

create policy passkeys_delete on public.passkeys
for delete to authenticated
using (profile_id = (select auth.uid()));
