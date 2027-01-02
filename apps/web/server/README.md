# Web server

The server half of `apps/web`: the Vercel functions behind `/api/`, their
runtime, and the build that deploys them. Application logic lives in
[`@repo/service`](../../../packages/service/README.md) and tables and queries in
[`@repo/database`](../../../packages/database/README.md).

## Local development

Run the web app against a throwaway database:

1. Start Postgres: `node tools/demo-postgres/demo-postgres.ts --url-file <path>`.
   It migrates the database, seeds the OAuth clients, and writes its URL to
   `<path>`.
2. Set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` to an Upstash
   Redis of your own. The seed and the server both read them.
3. Seed demo data: `DATABASE_URL=<url> pnpm --filter @repo/web demo:seed`.
4. Start the server: `pnpm --filter @repo/web local-server --port <n>` with
   - `DATABASE_URL` and `DATABASE_URL_UNPOOLED` set to the database URL
   - `BETTER_AUTH_SECRET` and `CRON_SECRET` set to random strings
   - `PROVIDER_KEY_ENCRYPTION_KEYS` set to `1:` followed by 32 random bytes in
     base64
   - `BETTER_AUTH_URL` and `APP_DEPLOYMENT_ORIGIN` set to the server's origin
5. Open `/sign-in`, which signs in as a local dev user and lands on `/app`.

The local server listens on 127.0.0.1 only and refuses to start when any
`VERCEL*` variable is set or the database is not on the loopback. Pass
`--built-pages` to serve a production `vite build` instead of Vite middleware.
It serves the live-reads WebSocket but not the tunnel or browser relays,
and runs the scheduled jobs in process.

## Dropping a column

It takes two deployments, because a build migrates while the previous
deployment still serves, and Drizzle names every declared column in an insert:

1. Delete the declaration, run `pnpm db:generate`, and remove the
   `DROP COLUMN` from the generated `migration.sql`.
2. Once that is live, run `pnpm db:generate --custom --name=<table>_drop_<column>`
   and write `DROP COLUMN IF EXISTS` into the new file.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL`, `DATABASE_URL_UNPOOLED` | Postgres connection strings (set by the Neon integration) |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Redis address and token (set by the Upstash integration), without which the service does not start; `KV_REST_API_URL` and `KV_REST_API_TOKEN` are read where these are unset |
| `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` | Better Auth's signing secret and production base URL |
| `BETTER_AUTH_PROXY_SECRET` | Shared secret for OAuth sign-in on Preview deployments |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in |
| `GITHUB_APP_ID`, `GITHUB_APP_SLUG`, `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_APP_WEBHOOK_SECRET` | The GitHub App ([setup](../../../packages/service/docs/setup.md#github-app)) |
| `PROVIDER_KEY_ENCRYPTION_KEYS` | Key ring that seals stored secrets ([setup](../../../packages/service/docs/setup.md#key-ring)) |
| `TITLE_OPENAI_API_KEY` | Generates task, agent, and Inbox thread titles on Vespin's own OpenAI key; unset uses `SUGGESTIONS_OPENAI_API_KEY` |
| `VOICE_OPENAI_API_KEY` | Opens every voice call on Vespin's own OpenAI key; unset turns calls off |
| `DICTATION_OPENAI_API_KEY` | Transcribes every dictation on Vespin's own OpenAI key; unset uses `VOICE_OPENAI_API_KEY`, and with neither dictation is off |
| `SUGGESTIONS_OPENAI_API_KEY` | Suggests the next reply in a manager's thread on Vespin's own OpenAI key; unset turns suggestions off |
| `CRON_SECRET` | Authenticates scheduled jobs |
| `APP_DEPLOYMENT_ORIGIN` | Overrides the origin agent runners report to |
| `AGENT_PAGES_ORIGIN`, `AGENT_PAGES_SECRET` | The sandboxed origin for agent pages (production only) |
| `RESEND_API_KEY`, `INVITE_FROM`, `WELCOME_FROM` | Invitation and welcome emails; unset disables them |
| `FEEDBACK_FROM`, `FEEDBACK_TO` | Sender and recipient of feedback emails, which also need `RESEND_API_KEY`; unset refuses feedback |
| `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_PRIVATE_KEY`, `APNS_BUNDLE_ID` | iOS push notifications; unset disables them |
| `POSTHOG_PROJECT_API_KEY`, `POSTHOG_HOST` | Product analytics; unset disables them |
| `POSTHOG_PERSONAL_API_KEY`, `POSTHOG_PROJECT_ID`, `POSTHOG_API_HOST` | Erases a deleted account's analytics |
| `LINEAR_APP_CLIENT_ID`, `LINEAR_APP_CLIENT_SECRET`, `LINEAR_APP_WEBHOOK_SECRET` | The Linear app behind Linear automation triggers |
| `LINEAR_APP_ALLOWED_WORKSPACES` | Comma separated workspace ids that may use the Linear app; unset allows every workspace |
| `SENTRY_DSN`, `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` | Error reporting (set by the Sentry integration) |

Preview deployments sign in through production with Better Auth's
`oAuthProxy` plugin, so they need the same auth and GitHub App values plus
`BETTER_AUTH_PROXY_SECRET`. Treat that secret as sensitive everywhere it is
stored: any holder can mint sessions.

Further service configuration, including integrations and agents, is in
[`packages/service/docs/`](../../../packages/service/README.md#documentation).
