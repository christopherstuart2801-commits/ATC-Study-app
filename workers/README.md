# VECTOR workers

This folder is the upload and draft pipeline. It is not deployed. Nothing here
creates a Cloudflare account, an R2 bucket, or a queue.

The static site is still the `site/` folder. Its Pages config is
`site/wrangler.toml`.

## What it does

A station admin sends a file to `POST /api/uploads` with the attestation
`unclassified, not Distribution C, not NATOPS`. The Worker checks the caller's
Supabase session, stores the file in a private R2 bucket, and queues a job.
The queue reads that station's file only, asks the xAI Grok API for drafts,
and checks that every quote appears in the extracted text. Rows are inserted
as drafts. The job cannot set `state` to approved.

`POST /api/verify` runs the quote check again for one item and leaves it a draft.

## Accounts and secrets

Create these yourself. Do not put the secret values in the repo or in
`site/data/vector-config.js`.

| Name | Where it lives |
| --- | --- |
| Cloudflare account | Workers Paid if you want the queue and R2 together |
| R2 bucket `vector-station-docs` | Private. No public URL and no custom domain |
| Queue `vector-build` | Producer and consumer are both this Worker |
| `XAI_API_KEY` | Worker secret. xAI key for `https://api.x.ai/v1` |
| `SUPABASE_SERVICE_ROLE_KEY` | Worker secret. Supabase service-role key |
| `XAI_MODEL` | Optional var. Defaults to `grok-4` |
| Publishable key | Already in `workers/wrangler.toml` and the site config |

The service-role key bypasses row-level security. The Worker still reads the
caller's role with the user's own token before it writes.

## Deploy, when you choose to

From this folder, after `npx wrangler login`:

```sh
npx wrangler r2 bucket create vector-station-docs
npx wrangler queues create vector-build
npx wrangler secret put XAI_API_KEY
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler deploy
```

Pages, from the repo root:

```sh
npx wrangler pages deploy site --config site/wrangler.toml --project-name vector-atc
```

Then set `workerUrl` in `site/data/vector-config.js` to the Worker URL, add
that site origin to `ALLOWED_ORIGINS`, and turn `useSupabase` on only after
the schema and the two demo Auth users exist.

## Check

```sh
node --test workers/test/pipeline.test.js
```
