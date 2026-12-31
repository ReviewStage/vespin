# Setting up a deployment

Dashboard and command-line steps the code cannot do. Local development and
the environment variables are in
[`apps/web/server/README.md`](../../../apps/web/server/README.md).

## Key ring

`PROVIDER_KEY_ENCRYPTION_KEYS` seals every stored secret. It is a comma
separated list of `<version>:<base64 of 32 random bytes>`, and new saves use
the first. Give production and Preview their own.

```sh
openssl rand -base64 32
vercel env add PROVIDER_KEY_ENCRYPTION_KEYS production   # value: 1:<key>
```

To rotate, put the new version first and keep the old one
(`2:<new>,1:<old>`), redeploy, then move the old rows:

```sh
CRON_SECRET=<the deployment's own> scripts/rewrap-provider-keys.sh https://vespin.dev
```

Run it until it answers with nothing moved, changed, or unreadable. A row
counted unreadable did not open under any listed version and has to be saved
again. Two days later, drop the old version and redeploy: the rewrap leaves
out the kinds marked `SHORT_LIVED` in `src/accounts/provider-key-rewrap.ts`,
which are read for at most 26 hours.

A Preview's database is a copy of production's, so production's keys read as
unreadable there. Give each `PREVIEW_*_API_KEY` a key of its own with a low
spending limit, never a member's.

## GitHub App

- Permissions: metadata, checks, commit statuses, Actions, and email addresses
  read; contents, pull requests, issues, and discussions read and write.
- Setup URL: `https://vespin.dev/api/github/installed`, with "Redirect on
  update" on.
- Callback URLs: the sign-in's, and
  `https://vespin.dev/api/github/installed/authorized`.
- "Request user authorization (OAuth) during installation" stays off: it
  disables the Setup URL.
- Webhook URL: `https://vespin.dev/api/github/webhook`. Set
  `GITHUB_APP_WEBHOOK_SECRET` to the App's webhook secret, or every delivery is
  refused.
- Events, beside the installation ones GitHub always sends: Issues, Push,
  Release, Repository, and those `src/github/github-webhook-event.ts` lists. A
  trigger whose event is missing never fires, and nothing says so.
- Production exchanges a Preview's sign-in, so both hold the same App client.

## Slack bot

At `https://api.slack.com/apps`, the app's manifest holds:

- `oauth_config.redirect_urls`: `https://<deployment>/api/slack/oauth/callback`
- `oauth_config.scopes.bot`: exactly `SLACK_BOT_SCOPES`
- `settings.event_subscriptions.request_url` and
  `settings.interactivity.request_url`: `https://<deployment>/api/slack/events`,
  with interactivity enabled
- Bot events: `app_mention`, `message.im`, `message.channels`,
  `message.groups`, `reaction_added`, `reaction_removed`, `app_uninstalled`,
  `tokens_revoked`, `app_home_opened`
- `features.agent_view`, which cannot be undone once chosen

Set `SLACK_APP_CLIENT_ID`, `SLACK_APP_CLIENT_SECRET`, and
`SLACK_APP_SIGNING_SECRET` from its Basic Information.

## Sentry integration

In Sentry's Settings › Developer Settings › Custom Integrations, create a
public integration:

- Webhook URL `https://<deployment>/api/triggers/sentry`, and redirect URL the
  same with `/installed` after it
- Verify Installation, the Issue webhook, and Alert Rule Action on
- Issue & Event and Project read, nothing else

Set `SENTRY_APP_SLUG`, `SENTRY_APP_CLIENT_ID`, and `SENTRY_APP_CLIENT_SECRET`.

## Discord server

Managers can read one Discord server. The bot's token stays in a Vercel Connect
connector attached to the project, and two variables name what it reads. With
either unset, no workspace has the tools.

- `DISCORD_CONNECTOR_UID`: the connector's UID
- `DISCORD_GUILD_ID`: the server's id

The bot needs View Channels and Read Message History, and the Message Content
intent on, or Discord answers its messages with no text. The tools show
only channels `@everyone` can view, and their threads.

The PostHog flag `discord-server-tools` opens the tools to a workspace. Make it
a plain feature flag, never an early access feature, which any member can turn
on. Match it on the `workspace` group's key and never on a person or a
property: a member's client can write properties, and a person's flag follows
them into every workspace they join.

## Integration connectors

Each integration is a Vercel Connect connector, named to the service by
`<PROVIDER>_CONNECTOR_UID`. A provider with no variable is not offered.
`<PROVIDER>_ALLOWED_ACCOUNTS` (comma separated `@domain.com` or whole emails)
offers it to some accounts alone. Keep the list in Vercel, never in code.

Run these from the `apps/web` project's directory:

```sh
vercel link
vercel connect create linear --name vespin
vercel connect create mcp.notion.com --name notion
vercel connect create mcp.sentry.dev --name sentry
vercel connect create mcp.stripe.com --name stripe
vercel connect create granola --name granola
vercel connect create mcp.luma.com --name luma
vercel connect create mcp.mercury.com --name vespin-mercury   # a name may not begin with "Mercury"
vercel connect create posthog --name posthog
vercel connect create mcp.resend.com --name vespin-resend
vercel connect create supabase --name supabase
vercel connect create vercel --target mcp --name vercel       # the server refuses any other client
vercel connect create api.ycombinator.com/v1/mcp --name ycombinator
vercel connect create mcp.executor.sh --name executor
vercel connect attach <connector-uid> --yes                   # each: production, preview, development
```

Then set each `<PROVIDER>_CONNECTOR_UID` to its connector's UID in the Vercel
project, for production, preview, and development.

Keep OIDC enabled on the project, or every integration fails. Connect bills
and rate-limits each token request.

### Changing a connector

```sh
umask 077
vercel connect list                                                              # its scl_ id
vercel api "/v1/connect/connectors/<id>?teamId=<team-id>" > ~/before.json         # the way back
vercel api "/v2/connect/connectors/<id>?teamId=<team-id>" -X PATCH --input ~/patch.json
rm ~/patch.json                                                                  # and before.json once a sign-in works
```

- Name `teamId` in the URL. Without a terminal the CLI ignores the saved team
  and answers 404.
- These files hold secrets: write them outside the checkout under `umask 077`,
  and delete them.
- A token keeps the scopes it was granted, so a member reconnects to gain or
  lose one. Moving a connector to a new client signs every member out of it.
- A sign-in can fail once right after a change. Try it twice.

### Scopes

Set these at `data.userAuthorization.scopes`. A provider not listed grants
enough by default.

| Provider | Scopes |
| --- | --- |
| Linear | `read`, `write`, at `data.userScopes`. Never `admin` |
| Mercury | All it publishes, with `offline_access` |
| PostHog | All but `access_control:write`, `organization:write`, `account:write`, `user:write`, `integration:write`, `llm_provider_key:read` |
| Resend | `full_access` |
| Stripe | `mcp` |
| Supabase | All but `secrets:read`, which hands an agent the service role key |
| Y Combinator | `mcp:access` |

What a server publishes is `scopes_supported` in its
`/.well-known/oauth-protected-resource`.

### Clients registered by hand

The client Connect registers fails at these providers. Register one, then point
the connector at it:

```sh
umask 077
curl -s <registration endpoint> -H 'content-type: application/json' -d '{
  "client_name":"Vespin",
  "logo_uri":"https://vespin.dev/app-icon-512.png",
  "client_uri":"https://vespin.dev",
  "redirect_uris":["https://connect.vercel.com/callback"],
  "grant_types":["authorization_code","refresh_token"],
  "response_types":["code"],
  "token_endpoint_auth_method":"none"}' > ~/client.json
jq '{data:{clientId:.client_id,tokenEndpointAuthMethod:"none",pkceRequired:true,codeChallengeMethod:"S256"}}' \
  ~/client.json > ~/patch.json
```

| Provider | Registration endpoint | Differs by |
| --- | --- | --- |
| Granola | `https://mcp-auth.granola.ai/oauth2/register` | |
| PostHog | `https://oauth.posthog.com/oauth/register/` | |
| Mercury | `https://mcp.mercury.com/register` | Send the connector's scopes as `scope` |
| Executor | `https://app.executor.sh/api/auth/oauth2/register` | `scope` is `mcp offline_access`; patch the same scopes and `defaultResource` `https://mcp.executor.sh/mcp` |
| Stripe | `https://access.stripe.com/mcp/oauth2/register` | Only if Connect's own client fails |
| Supabase | `https://api.supabase.com/platform/oauth/apps/register` | `client_secret_post`, and patch `clientSecret` too. If sign-in answers "Unrecognized client_id", it forgot the client: register again |
| Neon | `https://mcp.neon.tech/api/register` | `client_secret_post`, scopes `read write`; create the connector from the client, below |

Y Combinator needs no client, only its resource:
`{"data":{"defaultResource":"https://api.ycombinator.com"}}`.

Neon and Slack are plain OAuth connectors over a client of ours:

```sh
# ~/oauth.json: {"serverUrl":"…","clientId":"…","clientSecret":"…",
#   "tokenEndpointAuthMethod":"client_secret_post","pkceRequired":true,
#   "userAuthorization":{"enabled":true,"scopes":[…]},"refreshTokens":{"enabled":true}}
vercel connect create mcp.neon.tech --name neon --connector-type oauth --data @"$HOME/oauth.json" --json
vercel connect create mcp.slack.com --name slack-mcp --connector-type oauth --data @"$HOME/oauth.json" --json
```

Once a connector works, delete `~/client.json`, `~/patch.json`, and
`~/oauth.json`: they hold client secrets.

### Slack

Vercel's managed Slack connector signs in through the wrong server and its
tokens are refused. Use an internal Slack app of the workspace instead:

1. Add `https://connect.vercel.com/callback` to its Redirect URLs.
2. Turn on its Model Context Protocol switch
   (`https://api.slack.com/apps/<appId>/app-assistant`). A token issued before
   the switch keeps failing with 400, so its member reconnects.
3. Give it these User Token Scopes, and the connector the same list. None may
   be an `identity.*` scope. A new scope goes on the app first.

   ```
   search:read.public search:read.private search:read.mpim search:read.im
   search:read.files search:read.users emoji:read
   channels:history groups:history mpim:history im:history
   channels:read groups:read mpim:read im:read
   chat:write reactions:read reactions:write
   channels:write groups:write mpim:write im:write
   canvases:read canvases:write lists:read lists:write
   files:read files:write users:read users:read.email
   ```

4. Write its client secret into `~/oauth.json` by hand, so it stays out of
   shell history.

An internal app serves its own workspace alone, so set
`SLACK_ALLOWED_ACCOUNTS`.

### Google

Gmail, Calendar, and Drive share one client of ours:

1. A Google Cloud project in the Workspace Developer Preview Program, with each
   product's API and MCP service enabled.
2. A consent screen that is Internal, or External and published. One left in
   Testing expires every refresh token after seven days. An unverified External
   one admits 100 accounts over the project's life.
3. A Web application client with "Use this client for an AI-powered agent"
   ticked and Connect's callback among its redirect URIs.
4. One `vercel connect create google` per product, with its scopes under
   `https://www.googleapis.com/auth/`:
   - Gmail: `gmail.readonly`, `gmail.compose`
   - Calendar: `calendar.calendarlist.readonly`, `calendar.events.freebusy`,
     `calendar.events`
   - Drive: `drive.readonly`, `drive.file`

A connection that expires within the hour is one that did not ask for
`access_type=offline`.

Until Google verifies the app, keep `GMAIL_ALLOWED_ACCOUNTS`,
`GOOGLE_CALENDAR_ALLOWED_ACCOUNTS`, and `GOOGLE_DRIVE_ALLOWED_ACCOUNTS` set to
the team's domains.
