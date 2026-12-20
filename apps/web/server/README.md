# Web server

The server half of `apps/web`: the Vercel functions behind `/api/`, their
runtime, and the build that deploys them. Application logic lives in
[`@repo/service`](../../../packages/service/README.md) and tables and queries in
`@repo/database`; this folder holds only the deployment shell.

## Layout

| Path | Purpose |
| --- | --- |
| `routes/` | Function entries, one per route group |
| `runtime.ts` | The single `ManagedRuntime`; `runWeb(effect)` is the only place an Effect runs |
| `route-effect.ts` | Turns a group's `HttpRouter` layer into a function's fetch handler |
| `orpc-route.ts` | The hosted oRPC route that answers every `/api/` path no other rule takes |
| `function-layout.ts`, `function-rewrites.ts`, `function-bundles.ts` | Function paths, the generated `/api/` rewrites, and bundling rules |
| `build-output.ts` | Writes the Vercel Build Output tree |
| `local-deployment.ts`, `local-sign-in.ts` | The local server and its development sign-in |
| `demo-seed.ts`, `seed-clients.ts` | Demo data and the OAuth client seed |

## Local development

Run the web app against a throwaway database:

1. Start Postgres: `node tools/demo-postgres/demo-postgres.ts --url-file <path>`.
   It migrates the database, seeds the OAuth clients, and writes its URL to
   `<path>`.
2. Seed demo data: `DATABASE_URL=<url> pnpm --filter @repo/web demo:seed`.
3. Start the server: `pnpm --filter @repo/web local-server --port <n>` with
   - `DATABASE_URL` and `DATABASE_URL_UNPOOLED` set to the database URL
   - `BETTER_AUTH_SECRET` and `CRON_SECRET` set to random strings
   - `PROVIDER_KEY_ENCRYPTION_KEYS` set to `1:` followed by 32 random bytes in
     base64
   - `BETTER_AUTH_URL` and `APP_DEPLOYMENT_ORIGIN` set to the server's origin
4. Open `/sign-in`, which signs in as a local dev user and lands on `/app`.

The local server listens on 127.0.0.1 only and refuses to start when any
`VERCEL*` variable is set or the database is not on the loopback. Pass
`--built-pages` to serve a production `vite build` instead of Vite middleware.
It serves the live-reads WebSocket but not the terminal, tunnel, or browser
relays, and runs the scheduled jobs in process.

## Database

Postgres is provisioned on Neon through the Vercel integration, which supplies
`DATABASE_URL` (pooled) and `DATABASE_URL_UNPOOLED` (for migrations). Each
Preview deployment gets its own Neon branch.

To change a table, edit its module in `packages/database/src/schemas/`, run
`pnpm db:generate --name=<what_it_does>`, and commit the generated folder under
`packages/database/migrations/` together with the code that needs it.
Conventions:

- Instants are `timestamp with time zone`.
- Typed text columns use `$type<>()` rather than a `pgEnum`.
- Prefer a surrogate key over a new composite one.
- Write backfills and online indexes as idempotent SQL.

Dropping a column takes two deployments, because a build migrates while the
previous deployment still serves and Drizzle names every declared column in an
insert:

1. Delete the declaration, run `pnpm db:generate`, and remove the
   `DROP COLUMN` from the generated `migration.sql`.
2. Once that is live, run `pnpm db:generate --custom --name=<table>_drop_<column>`
   and write `DROP COLUMN IF EXISTS` into the new file.

Every deployment build runs `pnpm db:migrate` and then `pnpm auth:seed` before
Vite. Both are idempotent.

## Deployment

The project deploys to Vercel as a single `web` service declared in the root
`vercel.json`. `pnpm build` bundles each route under `routes/` into a
self-contained ESM function and writes a Build Output tree to
`.vercel/output/`, which Vercel deploys as is. Nothing is committed under
`api/`.

After adding, moving, or removing a route, run
`pnpm --filter @repo/web functions:rewrites` to regenerate
`server/api-rewrites.json` and `vercel.json`. `scripts/repository-checks.sh`
fails on drift and on any client `/api/` path that no route answers.

`apps/web/scripts/preview-probe.ts` checks a deployed Preview for routes that Vercel
itself answers with 404. CI does not run it.

The terminal relay, sandbox tunnel, browser view, and live reads are WebSocket
functions, which need the Vercel team's WebSockets feature and Fluid compute.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL`, `DATABASE_URL_UNPOOLED` | Postgres connection strings (set by the Neon integration) |
| `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` | Better Auth's signing secret and production base URL |
| `BETTER_AUTH_PROXY_SECRET` | Shared secret for OAuth sign-in on Preview deployments |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in |
| `GITHUB_APP_ID`, `GITHUB_APP_SLUG`, `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, `GITHUB_APP_PRIVATE_KEY` | The GitHub App ([docs](../../../packages/service/docs/github-app.md)) |
| `PROVIDER_KEY_ENCRYPTION_KEYS` | Key ring that seals accounts' provider keys |
| `TITLE_ANTHROPIC_API_KEY` | Generates task and agent titles |
| `VOICE_OPENAI_API_KEY` | Transcribes every dictation on Vespin's own OpenAI key; unset turns dictation off |
| `SUGGESTIONS_OPENAI_API_KEY` | Suggests the next reply in a Manager's thread on Vespin's own OpenAI key; falls back to `VOICE_OPENAI_API_KEY`, and unset with both turns suggestions off |
| `CRON_SECRET` | Authenticates scheduled jobs |
| `APP_DEPLOYMENT_ORIGIN` | Overrides the origin agent runners report to |
| `AGENT_PAGES_ORIGIN`, `AGENT_PAGES_SECRET` | The sandboxed origin for agent pages (production only) |
| `RESEND_API_KEY`, `INVITE_FROM`, `WELCOME_FROM` | Invitation and welcome emails; unset disables them |
| `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_PRIVATE_KEY`, `APNS_BUNDLE_ID` | iOS push notifications; unset disables them |
| `POSTHOG_PROJECT_API_KEY`, `POSTHOG_HOST` | Product analytics; unset disables them |
| `POSTHOG_PERSONAL_API_KEY`, `POSTHOG_PROJECT_ID`, `POSTHOG_API_HOST` | Erases a deleted account's analytics |
| `SENTRY_DSN`, `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` | Error reporting (set by the Sentry integration) |

Preview deployments sign in through production with Better Auth's
`oAuthProxy` plugin, so they need the same auth and GitHub App values plus
`BETTER_AUTH_PROXY_SECRET`. Treat that secret as sensitive everywhere it is
stored: any holder can mint sessions.

Further service configuration, including integrations and agents, is in
[`packages/service/docs/`](../../../packages/service/README.md#documentation).
