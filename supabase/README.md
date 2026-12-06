-- How to apply this schema. This repository does not connect to the hosted
-- project and does not contain a service-role key.

Apply the files in `supabase/migrations/` in filename order. The hosted project
is https://jjvbfasxkcthmmyfwgcj.supabase.co. Use the SQL editor or
`supabase db push` after you link the project yourself. Do not put the database
password or the service-role key in this repo.

Order:

1. `20261201120000_private_helpers.sql`
2. `20261201120100_facilities_and_profiles.sql`
3. `20261201120200_positions_progress_currency.sql`
4. `20261201120300_lessons_and_acads.sql`
5. `20261201120400_quizlets_and_flashcards.sql`
6. `20261201120500_uploads_jobs_chunks.sql`
7. `20261201120600_citations_and_reference.sql`
8. `20261201120700_derived_progress.sql`
9. `20261201120800_demo_seed_knfg.sql`
10. `20261205120000_access_codes.sql`
11. `20261205120100_passkeys.sql`
12. `20261205120200_service_role_is_owner.sql`
13. `20261205120300_profile_contact.sql`

The hosted project already has files 1–9 applied, and file 12 is already
applied there too. Apply 10, then 11. File 12 only grants
`app_private.is_owner()` to `service_role`, and repeating that grant does
nothing. Do not apply them from this repository's tooling. Use the SQL editor
or `supabase db push` after you link the project yourself.

The last of the original files loads station KNFG, Crew 1, Crew 2, the six
catalog positions, and the public FAA order JO 7110.65 as metadata plus its
official URL. It does not load people. File 10 adds sign-up codes. File 11
adds passkey public keys. Neither file stores a personnel identifier or a
private key.

After that, turn off public sign-up in Authentication. Create two Auth users:

- `demo.harris@users.vector.invalid` for MSgt Harris, station admin
- `cs@users.vector.invalid` for Cpl Stuart, student

Choose the passwords in the dashboard. Then run `supabase/seed/demo_knfg.sql`.
That script links the Auth users and copies the demo position entries and
monthly currency already shown in the mock roster. If the Auth users are
missing, it warns and inserts nobody.

The publishable key belongs in the app config. The service-role key stays in
the Cloudflare Worker secret `SUPABASE_SERVICE_ROLE_KEY` and in the Edge
Function environment. It is not in the site.

## Dashboard, for the owner

Public sign-up stays off. Do not turn on Authentication → Providers → Email →
"Allow new users to sign up". Leave the Email provider itself enabled. Passkey
sign-in asks the admin API for a one-time token, and that call needs the Email
provider. No message is sent. Confirm email can stay off, because new accounts
are created already confirmed.

Do not turn on Authentication → Passkeys. That setting allows one relying party
id, and each origin has to be that id or a subdomain of it. These two hosts do
not share one:

- `https://christopherstuart2801-commits.github.io`
- `https://vector-atc.pages.dev`

`github.io` and `pages.dev` are public suffixes, so neither name can be a
parent of the other. The app uses the passkey function instead. The relying
party id is the host that is open. Face ID works on each site. A passkey saved
on one host is not offered on the other. `localhost` is only for a local page.

After the two SQL files are applied, deploy the functions. From the repo root,
after you have linked the project:

```sh
supabase functions deploy join --no-verify-jwt
supabase functions deploy passkey --no-verify-jwt
```

`supabase/config.toml` also sets `verify_jwt = false` for both. The functions
check the Origin header. Registration still requires the signed-in access
token, checked inside the function. No new secret is required. The platform
injects the service-role key. Do not copy it into the site.

The live Worker already has a URL. `workerUrl` in the site config points at
`https://vector-build.vector-atc.workers.dev`. `workers/wrangler.toml` now also
allows `https://vector-atc.pages.dev`. That origin is used only after you
redeploy the Worker.

After an account is created, join asks the Worker at `POST /api/welcome` to
send a note from `vector@vectoratc.dev`. A missing secret or a mail failure
does not undo the account. Before the first note can send:

1. Onboard `vectoratc.dev` to Cloudflare Email Sending. Email Routing SPF and
   DKIM are already on the zone. Email Sending is the separate step:
   `npx wrangler email sending enable vectoratc.dev`
2. Set the same `WELCOME_HOOK_SECRET` on the Worker and on the Supabase
   project. Do not put the value in the repo.
   `npx wrangler secret put WELCOME_HOOK_SECRET`
   `supabase secrets set WELCOME_HOOK_SECRET=<the same value>`
3. Deploy the Worker so the `EMAIL` binding and `/api/welcome` are live:
   `npx wrangler deploy` from `workers/`.
4. Deploy join again so it calls that route. Optional `VECTOR_APP_URL` on
   the join function must be an https URL. If it is missing or not https, the
   note links to `https://vectoratc.dev/`.

## First access code

Sign in as `demo.harris` with the station-admin password you set in the
dashboard. Open Admin. Under Sign-up codes, leave the role as Student and
press Create code. The page shows the code. Sign out, then open the app with
`?join=CODE` or choose "New here? Enter your access code". Create the account,
then turn on Face ID if you want. The password still works.

To make the first code in the SQL editor before the new page is published:

```sql
insert into public.access_codes (code, facility_id, role, max_uses)
values ('PENDLETON', 'KNFG', 'student', 5);
```

Local check, against a disposable database only:

```sh
supabase/tests/run-local.sh
```
