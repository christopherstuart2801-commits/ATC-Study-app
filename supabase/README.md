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

The last file loads station KNFG, Crew 1, Crew 2, the six catalog positions, and
the public FAA order JO 7110.65 as metadata plus its official URL. It does not
load people.

After that, turn off public sign-up in Authentication. Create two Auth users:

- `demo.harris@users.vector.invalid` for MSgt Harris, station admin
- `cs@users.vector.invalid` for Cpl Stuart, student

Choose the passwords in the dashboard. Then run `supabase/seed/demo_knfg.sql`.
That script links the Auth users and copies the demo position entries and
monthly currency already shown in the mock roster. If the Auth users are
missing, it warns and inserts nobody.

The publishable key belongs in the app config. The service-role key stays in
the Cloudflare Worker secret `SUPABASE_SERVICE_ROLE_KEY`.

Local check, against a disposable database only:

```sh
supabase/tests/run-local.sh
```
