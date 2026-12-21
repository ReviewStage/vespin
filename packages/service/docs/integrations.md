# Integrations

Every agent Vespin runs — the agent and its declared worker —
can use the signed-in account's integrations, each
through the provider's own hosted MCP server with every tool it lists, the
ones that write and the ones that answer a credential among them (`AGENTS.md`'s
carve-out for integrations), and no approval step of Vespin's: Executor
(`https://mcp.executor.sh/mcp`, the apps the developer set up in Executor),
GitHub (`https://api.githubcopilot.com/mcp/x/all`, every toolset), Gmail
(`https://gmailmcp.googleapis.com/mcp/v1`), Google Calendar
(`https://calendarmcp.googleapis.com/mcp/v1`), Google Drive
(`https://drivemcp.googleapis.com/mcp/v1`), Granola
(`https://mcp.granola.ai/mcp`), Linear (`https://mcp.linear.app/mcp`), Mercury
(`https://mcp.mercury.com/mcp`), Neon (`https://mcp.neon.tech/mcp`), Notion
(`https://mcp.notion.com/mcp`), PostHog (`https://mcp.posthog.com/mcp?mode=tools`, each tool by its own
name rather than its default single `exec`), Resend (`https://mcp.resend.com/mcp`),
Sentry (`https://mcp.sentry.dev/mcp`), Slack (`https://mcp.slack.com/mcp`),
Stripe (`https://mcp.stripe.com`), Supabase (`https://mcp.supabase.com/mcp`),
Vercel (`https://mcp.vercel.com`), and Y Combinator's Bookface (`https://api.ycombinator.com/v1/mcp`). What a
grant can do is still the provider's to bound: the scopes its connector asks
for, and the boxes the developer leaves ticked on the provider's own consent
page. Executor bounds it further by its own policy on each app's tools: a
call an app holds for approval answers what the grant's approval mode, chosen
on Executor's consent page and fixed in the grant whatever URL a client later
opens it at, makes of it (https://executor.sh/docs/mcp/approval-modes).
Executor preselects Automatic for the plain `/mcp`, which runs the call and
still honors an app's denials; Through your agent answers the agent
`approval-required` with a request id, which Executor gives the developer no
button for, so the agent asks them in its reply and calls Executor's `resume`
with their answer within the request's 15 minutes; In your browser adds an
`approvalUrl` on `https://app.executor.sh` the developer opens. A call that
needs input answers `input-required` in every mode, and the agent resumes it
with the value the developer gives. In your client asks over an MCP
elicitation, which Vespin's session to Executor does not answer, so the
connection stays on the plain URL. A connection belongs to the account, so it reaches every task and
project the account has. `src/integrations/integrations.ts` is the one table of
providers: the variable each connector's UID is read from, the one naming
the accounts it is offered to, its MCP server
and what the model is told of it, and the name its nested calls are stored
under. Everything below is the same for every provider but GitHub, whose
grant is the account's own GitHub sign-in.

**GitHub's grant** (`src/integrations/github-integration.ts`). GitHub's MCP
server takes a GitHub App user token, and an account that signed in with
GitHub already holds one: the Vespin GitHub App's, which `GitHubApp.userToken`
reads off the `account` row and refreshes ([The Vespin GitHub App](github-app.md)). So
GitHub has no connector, no `integration_connection` row, and no Connect or
Disconnect (`INTEGRATION_GRANT_OF` in `@repo/features/integration-wire`): the
statuses route answers it `connected` while that token reads, `disconnected`
for an account with no usable GitHub sign-in, and `unavailable` on a
deployment without the App, and a turn is handed GitHub's server wherever the
App is configured. The token is read afresh at every call, through
`userToken`, which refreshes it if need be before it lapses. What the agents reach is what the App reaches
for the account, under the App's permissions, on the repositories it is
installed on. Settings › Integrations' GitHub row is where an account links its own GitHub, through the connect
page, or disconnects it, under the Mac's session; that link reaches no
repository of a workspace's, which comes from the workspace's installation
alone. The grant ends with the account's GitHub, when the developer
disconnects or revokes the App or deletes the account.

**Who holds what.** Vercel Connect holds each grant, encrypted, and refreshes
it; Vespin never stores a token, except for a provider whose catalog entry
names `GOOGLE_OAUTH_SCOPES` (Google Calendar) on a deployment that sets
`GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET`. There Vespin's own
Google client signs the account in (`src/integrations/google-oauth.ts`):
Google returns to `/api/account/integrations/connected` with the sign-in's
state, the code is exchanged under a PKCE verifier derived from that state,
and the access and refresh tokens are sealed in `google_oauth_grant` under the
provider key ring, keyed by provider and subject. Disconnecting revokes the
refresh token at Google and deletes the row, even when Google's revoke call
fails. The row carries no foreign key to the user, so deleting the account
leaves it for the after-delete revoke, which revokes and deletes it the same
way. A key version stays in `PROVIDER_KEY_ENCRYPTION_KEYS` while any row is
sealed under it, since nothing rewraps these rows yet. Only an `invalid_grant`
answer from Google expires a connection; any other refusal (a wrong client
secret's `invalid_client`) answers unavailable and leaves it connected.

Vespin holds one row per account and provider in `integration_connection` (`schemas/integration.ts`), which is its own word
on whether its agents may use the grant: `connected` lets them, anything else
or no row does not. Connect has no way to ask whether a sign-in finished and
its SDK caches tokens in process, so this row is also what makes a Disconnect
take effect regardless of any cache. The migration that made the table copied
every row of Linear's own table in as Linear's, and the one after it dropped
that table.

**More than one account at a provider.** A Vespin account may hold more than
one account at a provider (two Notion workspaces), each its own row and its
own grant. Connect keys a grant by connector and subject, so each row keeps
the subject it asks under (`connect_subject`): the Vespin account's own user
id for the first account at a provider, as every ask was before a second
was possible, and a minted `app_acct_…` id for another (`luke_acct_…` on
rows minted before the rename, which stay valid). Each row also keeps
the one name the account goes by everywhere (`connection_name`): the
provider's own for the first (`notion`), the provider and its place for
another (`notion-2`), minted once (`mintIntegrationConnectionName` in
`@repo/features/integration-wire`) and read back from the row after. That
name is the MCP server an agent reaches the account through, an agent's switch and mention, and the routes' `connection` query, so every
name stored before a second account was possible keeps naming the first.
A row also keeps a `label`, the account's name at the provider where
Connect's grant carries one shaped like no credential, or the developer's
own; it is an identity at the provider, never a credential, answered to the
desktop and to no log line, span, counted event, or fixture. An account
that carries no label, one connected before labels were kept among them,
is read for one from its grant's fields at the next statuses read, once: a
grant that names nothing leaves an empty label, and the account is called
by its place ("Account 2"). No account at
a provider is primary: the agents are told each by its label, and to ask
which one where the developer has not said.
A provider offers more than one account where its catalog entry names a
`MULTIPLE_ACCOUNTS_VARIABLE` (Notion, Linear, Slack, Supabase, PostHog,
Executor, Gmail, Google Calendar, Google Drive), unless that variable (`NOTION_MULTIPLE_ACCOUNTS`, …) is `off`,
`false`, or `0`, which switches it back to one at once where a provider
turns out to revoke an earlier grant when a later one completes for the
same user and client; at most `INTEGRATION_ACCOUNTS_MAX` (five) per provider,
counting an account connected or expired and a sign-in still within its
window. A sign-in left past its window holds no place, and adding an account
lets it go, so its name is free again.
Deleting the Vespin account reads every row's subject before the cascade and
revokes each.

**The routes** (the hosted procedures in
`src/integrations/integrations-procedures.ts`, and Connect's return to the
browser in `src/integrations/integrations-app.ts`). Every route about
one account reads it from a `connection` query beside the provider, and
without one means the provider's first account, so a desktop that predates
more than one sees exactly what it saw before:

- `GET /api/account/integrations` answers `{ integrations: { <provider>:
  status }, accounts?: [{ provider, connection, label?, status }],
  addable?: [provider] }`: each provider's first account's word, every
  account the Vespin account holds but one whose first sign-in ended without
  a grant, and the providers it may add another account at; each status
  `connected`, `pending`, `expired`, `disconnected`, or `unavailable` (no
  connector for it on this deployment). For a caller that carries a bearer,
  as the desktop does, a sign-in still under way, begun within the last
  fifteen minutes, is settled here by asking Connect for a token afresh,
  and stands `pending` until it settles or its fifteen minutes run out,
  over an `expired` row as over none. Connect is asked nothing else about
  it: Connect documents no way to read why a sign-in that never came back
  ended, so the service does not ask. A caller with only the browser's
  session cookie is answered where each row stands as stored, a sign-in
  within its window `pending`, and nothing is settled, ended, or labeled,
  and Connect is not asked: a Lax cookie rides a link another site sends
  the browser on, which must not settle the account's sign-in. The
  endpoint reads the `Authorization` header itself (`hostedCarriesBearer`
  in `src/http/http-effect.ts`), since every function holding the group
  answers every path it declares.
- `POST /api/account/integrations/settle` settles every sign-in under way as
  the bearer's read does, for any caller, and answers that read's body. A
  cookie's POST is held to the deployment's own pages by
  `src/http/origin-guard.ts` first, so a page of the web client settles
  here; any other method is refused.
- `POST /api/account/integrations/{provider}/connect` asks Connect's
  `startAuthorization` for the account under its row's subject, with
  `/api/account/integrations/connected?state=…` as the callback, records the
  sign-in's one-time state, and answers the address
  and the account it signs in (`{ url, connection }`). With `add=true` it
  signs in a new account under a minted subject and the next free name,
  where the provider offers more than one and the account holds fewer than
  the most, refused as unavailable otherwise; Linear's asks for its
  documented `prompt=consent`. The desktop's host opens the address through
  the native node; no window draws it and nothing logs it.
- `POST /api/account/integrations/{provider}/rename` names the account a
  `connection` names, `{ label }` trimmed to between 1 and 64 characters,
  and answers `{ account }` as it then stands; one the account does not hold
  is `not-found`.
- `POST /api/account/integrations/{provider}/cancel` ends the sign-in under
  way and nothing else: a first sign-in's row goes, any other row keeps its
  status, and no grant is revoked, so a sign-in that completed just before
  the press stays connected. It answers `{ status }` as it then stands. The
  desktop's Cancel asks it, never a Disconnect.
- `POST /api/account/integrations/{provider}/disconnect` deletes the
  account's row first, then asks Connect to revoke its grant under that
  row's subject; every other account at the provider stands. A failed revoke is logged and
  the account is disconnected all the same. Connect revokes at the provider
  where the provider allows it; otherwise its token stands until it expires,
  though Vespin no longer uses it. Deleting the account revokes every
  provider's grant the same way.
- `GET /api/account/integrations/{provider}/tools` answers the tools the
  provider's server offers the account's agents, `{ tools: [{ name,
  description }] }`, or the problem why it listed none. It reads them as an MCP client does
  (`src/integrations/mcp-tools.ts`: `initialize`, then `tools/list` page by
  page, JSON or event-stream answers), with the account's token from
  Connect. A description is kept whole up to 8,000 characters. It is held in the instance's memory
  for five minutes per account and connection. An account not connected is
  refused as unavailable before any token is read.
- `GET /api/account/integrations/connected` is where Connect returns the
  browser from any provider. The state names the account and the provider,
  Connect is asked for a token afresh, and the browser lands on
  `/integration-connected` with the provider and one word: `connected`,
  `not-completed` (declined or canceled), `expired`, or `unavailable`. A
  `not-completed` ends the sign-in, so the desktop's next read finds it no
  longer pending and says it failed, unless Connect's result names it
  `canceled` or `error`: that one is left for the next statuses read, which
  says why as it ends it. The callback carries the state Vespin put on it and
  nothing of Connect's: no error and no reason. A sign-in that fails on
  Connect's own page ("Connection Failed", a token exchange the provider
  refused) never sends the browser back here at all, and the statuses read
  is what learns how it ended, from Connect's result.

The hosted oRPC router reads the provider from its own path segment, as it
reads a task's id.

**The agents** (`src/integrations/connection-door.ts`,
`src/agents/agent-runtime/servers.ts`). Each connection an agent is handed
is an MCP server of its own at Vespin
(`/api/agents/mcp/integrations/<connection>`, `src/agents/workspace-mcp/app.ts`)
on the runner's bearer, and the launch names them (`nativeAgentConnections`):
every integration offered to the caller that the developer has not switched
off for that agent, the switches naming connections, and a server mentioned
to the agent, which a turn takes as it starts and is handed for that turn
alone. Each account the caller holds at a provider, standing connected or
expired, is a server of its own under its connection name, and a call is
forwarded to the provider on that account's own grant; a provider with none
is handed bare, so its first call says how to connect it. Where a provider
hands more than one account, each server's instructions gain one sentence
naming which account it is and the others, by their labels alone, each
quoted as a string, asking the agent to ask which account before a write
the developer has not pointed at one, and to say which it used; a developer
with one account per provider is told the same bytes as before. Every
request reads the switches again, so a server switched off lists no tools
and refuses its next call, and a warm runner whose integrations changed is
launched again. A connection that cannot be used answers one of
`integrationUnavailable`'s fixed sentences, which fails only the call that
tried it; every other tool, and the run, carries on.

**Transcripts** (`src/integrations/connection-tools.ts`). A Claude Code or
Codex agent's call of a connection (`mcp__linear__list_issues`, or Codex's
`mcpToolCall` on server `linear`) is stored under the provider's fixed name
(`linear_remote` for Linear), whose input is `{ remoteTool, parentCallId,
input }` and, for an account past the provider's first, its `connection`, the
call its own parent, and settled with what the provider answered. Both the
names and that envelope are the wire's
(`@repo/features/integration-wire`'s `INTEGRATION_REMOTE_TOOL` and
`integrationRemoteCallSchema`), because the desktop draws the call as the
provider's tool, under the provider's mark. An eve agent reached a connection
through `connection_search` and `connection_execute`, and its transcript
keeps each remote call nested under the `connection_execute` that ran it, in
the same envelope, the wrapper's row left out of the tab. Every name
is in both agents' tool sets whatever any account's connections stand at, so
a transcript reads back the same after a Disconnect. Rows hold provider
content (Linear's issues and comments, Notion's pages); no token reaches a
row. A turn canceled while a provider was answering leaves the call's
outcome unknown ("it may have run"), never a failure to retry.

**Provisioning a deployment.** For each provider, from the `apps/web` Vercel
project's directory:

```
vercel link
vercel connect create mcp.executor.sh --name executor          # Executor; corrected below
vercel connect create linear --name vespin                     # Linear, Connect's managed connector; scoped below
vercel connect create mcp.notion.com --name notion             # Notion
vercel connect create mcp.sentry.dev --name sentry             # Sentry
vercel connect create mcp.stripe.com --name stripe             # Stripe; asks for its scope below
vercel connect create granola --name granola                   # Granola
vercel connect create mcp.mercury.com --name vespin-mercury    # Mercury, whose clients' names may not begin with "Mercury"
# Neon: an OAuth connector over a client registered by hand, below
vercel connect create posthog --name posthog                   # PostHog
vercel connect create mcp.resend.com --name vespin-resend      # Resend; asks for its scope below
vercel connect create supabase --name supabase                 # Supabase
vercel connect create vercel --target mcp --name vercel        # Vercel, through Connect's own Vercel MCP target
vercel connect create api.ycombinator.com/v1/mcp --name ycombinator   # Y Combinator's Bookface
vercel connect attach <connector-uid> --yes                    # each of the above: production, preview, and development
# Slack: an OAuth connector against Slack's MCP authorization server, created and attached below
# Gmail, Google Calendar, Google Drive: Google OAuth connectors over our own client, below
```

Each of those is a server that publishes its OAuth discovery and registers
clients itself, so Connect registers its own client and no app of ours is
needed; a provider in Connect's catalog is created by its catalog name, the
rest by their server's address. Vercel's MCP server accepts only the clients
Vercel has reviewed, which is why it is created through Connect's own Vercel
target rather than by address. A connector created this way asks for no
scopes, and the provider grants its own default, which is enough for
Notion, Sentry, Granola, and Vercel. Mercury grants a write scope,
and a refresh token (`offline_access`), only when asked; Y Combinator's
server asks for `mcp:access` and Stripe's for `mcp`; and PostHog's and
Supabase's granular scopes are better asked for in full than left to a
default. Those five connectors
ask for every scope their server publishes (`scopes_supported` in its
`/.well-known/oauth-protected-resource`), set on the connector's
`data.userAuthorization.scopes`, less the ones that administer the account
rather than work in it: PostHog's `access_control:write`,
`organization:write`, `account:write`, `user:write`, `integration:write`, and
`llm_provider_key:read`, and Supabase's `secrets:read`, which would hand an
agent a project's API keys, its service role key among them. A token keeps
the scopes it was granted, so a narrowed connector reaches a member only
when they connect again. Resend's resource publishes none, and its
authorization server (`https://api.resend.com`) publishes `full_access`
beside the narrower `emails:send`, so its connector asks for `full_access`
alone:

```
vercel connect list                                        # the connector's scl_ id
vercel api "/v1/connect/connectors/<connector-id>?teamId=<team-id>"   # what it stands at now
# ~/scopes.json: {"data":{"userAuthorization":{"enabled":true,"scopes":["read","offline_access",…]}}}
vercel api "/v2/connect/connectors/<connector-id>?teamId=<team-id>" -X PATCH --input ~/scopes.json
```

Every `vercel api` call on a connector names the team in its URL. The CLI
run by an agent without a terminal ignores the saved team and `--scope`,
and takes the team from `VERCEL_ORG_ID` or the directory's link instead,
so a connector of another team answers 404 ("Connector not found") although
`vercel connect list`, which picks its team itself, lists it; a `teamId`
already in the URL is the one the CLI sends. The PATCH answers the
connector wrapped as `{"connector": {…}}`, the GET bare.

A grant is then bounded by what the developer allows on the provider's
consent page alone. Mercury's `transactions:request` and `transfers:request`
scopes request a payment or transfer that an approver still confirms in
Mercury. Y Combinator's server serves only accounts YC has enabled MCP
access for. Stripe's consent page grants one or more live accounts and
sandboxes, each with its own permissions, and an administrator can turn MCP
access off for the whole Stripe team; a refund or a movement of money
answers the agent with a link for the developer to approve it in Stripe's
Dashboard first (https://docs.stripe.com/mcp). Stripe's authorization
server (`https://access.stripe.com/mcp`) takes public clients alone
(`token_endpoint_auth_method` `none`, PKCE with S256) and publishes no
client ID metadata document support; should the client Connect registers
fail there, a public client is registered by hand at
`https://access.stripe.com/mcp/oauth2/register` and the connector PATCHed to
it, as Granola's is below.

**Linear's connector.** Linear is Connect's managed Linear connector,
created by its catalog name, which registers a Linear OAuth application
named Vespin in the team's Linear workspace and is what Linear's consent page
names. Its tokens are Linear API tokens, which Linear's MCP server takes as
its own. Its user scopes are `read` and `write` alone, the two that server
publishes, and never `admin`, which would let an agent administer the
member's Linear workspace; `write` covers `issues:create` and
`comments:create`. They are set on the connector's `data.userScopes`, and its
`data.appScopes` (the application acting as itself) serve no integration:

```
# ~/linear-scopes.json: {"data":{"userScopes":["read","write"]}}
vercel api "/v2/connect/connectors/<connector-id>?teamId=<team-id>" -X PATCH --input ~/linear-scopes.json
```

**Neon's connector.** Neon's registration endpoint refuses a client that
does not name its `response_types`, which Connect's registration leaves
out, so Neon's client is registered by hand at that endpoint and the
connector is a plain OAuth connector over it, with Neon's two scopes
(Neon's consent page still asks whether to allow writes):

```
(umask 077; curl -s https://mcp.neon.tech/api/register -H 'content-type: application/json' -d '{"client_name":"Vespin","logo_uri":"https://vespin.dev/app-icon-512.png","client_uri":"https://vespin.dev","redirect_uris":["https://connect.vercel.com/callback"],"grant_types":["authorization_code","refresh_token"],"response_types":["code"],"token_endpoint_auth_method":"client_secret_post","scope":"read write"}' > ~/neon-client.json)
# ~/neon.json, from its client_id and client_secret, written under the same umask:
# {"serverUrl":"https://mcp.neon.tech","clientId":"…","clientSecret":"…","tokenEndpointAuthMethod":"client_secret_post","pkceRequired":true,"userAuthorization":{"enabled":true,"scopes":["read","write"]},"refreshTokens":{"enabled":true}}
vercel connect create mcp.neon.tech --name neon --connector-type oauth --data @"$HOME/neon.json" --json
rm ~/neon-client.json ~/neon.json
vercel connect attach <connector-uid> --yes
```

**Executor's connector.** Executor's authorization server
(`https://executor.sh/.well-known/oauth-authorization-server/api/auth`) has
the issuer `https://executor.sh/api/auth` and its endpoints on
`app.executor.sh`, publishes no client ID metadata document support, and
lists `none` among its token endpoint auth methods. So, as for Granola, a
public client is registered by hand at its registration endpoint and the
connector is PATCHed to it, with the two scopes the server's challenge names
(`mcp` and `offline_access`, the latter for a refresh token) and the RFC
8707 resource its protected-resource document answers
(`https://mcp.executor.sh/mcp`, the path included), pinned rather than left
to what Connect derives from the host it was created by, as Y Combinator's
is. Each grant belongs to the one Executor organization the developer picks
on its consent page.

```
(umask 077; curl -s https://app.executor.sh/api/auth/oauth2/register -H 'content-type: application/json' -d '{"client_name":"Vespin","logo_uri":"https://vespin.dev/app-icon-512.png","client_uri":"https://vespin.dev","redirect_uris":["https://connect.vercel.com/callback"],"grant_types":["authorization_code","refresh_token"],"response_types":["code"],"token_endpoint_auth_method":"none","scope":"mcp offline_access"}' > ~/executor-client.json)
jq '{data:{clientId:.client_id,tokenEndpointAuthMethod:"none",pkceRequired:true,codeChallengeMethod:"S256",defaultResource:"https://mcp.executor.sh/mcp",userAuthorization:{enabled:true,scopes:["mcp","offline_access"]}}}' ~/executor-client.json > ~/executor-patch.json
(umask 077; vercel api "/v1/connect/connectors/<connector-id>?teamId=<team-id>" > ~/executor-before.json)   # the backup
vercel api "/v2/connect/connectors/<connector-id>?teamId=<team-id>" -X PATCH --input ~/executor-patch.json
rm ~/executor-client.json ~/executor-patch.json
```

**Google's connectors.** Gmail, Google Calendar, and Google Drive are
Google's own Workspace MCP servers, in Google's Developer Preview
(https://developers.google.com/workspace/guides/configure-mcp-servers).
Google registers no client for Connect, and its servers take only a client
its Cloud project marks as an agent's, so all three connectors share one
client of ours:

1. A Google Cloud project, enrolled in the Workspace Developer Preview
   Program, with the Gmail, Google Calendar, and Google Drive APIs and each
   one's MCP service enabled.
2. Its OAuth consent screen. While Google is offered only to the team's own
   accounts (`*_ALLOWED_ACCOUNTS`, below), either user type serves without
   Google's verification: Internal, for a project inside the team's
   Workspace organization, which admits every account of it; or External,
   published unverified, which shows an "unverified app" warning on the
   consent page and admits at most 100 accounts over the project's life. An
   External screen left in Testing admits only its listed test users, and
   Google expires their refresh tokens after seven days, so a grant stands
   expired each week. Opening it to customers means Google's verification,
   and Gmail's and Drive's restricted scopes add an annual CASA security
   assessment.
3. A Web application OAuth client with "Use this client for an AI-powered
   agent" ticked and `https://connect.vercel.com/callback` among its
   redirect URIs.
4. One connector per product, each `vercel connect create google` over that
   client's ID and secret, asking for its product's scopes alone, so
   connecting Calendar never asks for mail:
   - `gmail`: `https://www.googleapis.com/auth/gmail.readonly` and
     `https://www.googleapis.com/auth/gmail.compose`. The server lists no send
     tool, so none of `gmail.send` is asked for.
   - `google-calendar`: `https://www.googleapis.com/auth/calendar.calendarlist.readonly`,
     `https://www.googleapis.com/auth/calendar.events.freebusy`, and
     `https://www.googleapis.com/auth/calendar.events`. Google's guide names
     `calendar.events.readonly` in the last one's place, but the server's
     `create_event`, `update_event`, `delete_event`, and `respond_to_event`
     need `calendar.events` to write.
   - `google-drive`: `https://www.googleapis.com/auth/drive.readonly` and
     `https://www.googleapis.com/auth/drive.file`.

   Each connector must hold a refresh token: Google issues one only to an
   authorization that asks for `access_type=offline`, and without one a
   grant lapses within the hour. Sign in once, and if the connection stands
   expired an hour later, the connector is not asking for offline access.

Set `GMAIL_ALLOWED_ACCOUNTS`, `GOOGLE_CALENDAR_ALLOWED_ACCOUNTS`, and
`GOOGLE_DRIVE_ALLOWED_ACCOUNTS` to the team's `@domain`s, comma separated,
until the app is verified, so no other account is offered a sign-in Google
would refuse or count against the unverified cap.

**Granola's, Mercury's, PostHog's, Supabase's, and Y Combinator's
connectors.** Each is created as above and then corrected in place, its UID
unchanged, because the client Connect registers for it fails at the
provider or names us wrongly there:

- Mercury's consent page names a client "Mercury MCP for" its
  `client_name`, and Connect's registration names it after the connector,
  so it read "Mercury MCP for vespin-mercury". A public client named
  `Vespin` is registered by hand at `https://mcp.mercury.com/register`
  (`"token_endpoint_auth_method":"none"`, with the connector's scopes as
  its `scope`), and the connector is PATCHed to it as Granola's is below.
  Mercury drops its `logo_uri`.

- Granola and PostHog publish client ID metadata documents and
  `private_key_jwt`, and Connect signs a client assertion whose audience
  they refuse at the code exchange (Granola: "client_assertion aud must be
  the authorization server issuer"). Both accept a public client, so one is
  registered by hand at the provider's registration endpoint
  (`https://mcp-auth.granola.ai/oauth2/register`,
  `https://oauth.posthog.com/oauth/register/`) with
  `"token_endpoint_auth_method":"none"`, and the connector is PATCHed to it:
  `{"data":{"clientId":"…","tokenEndpointAuthMethod":"none","pkceRequired":true,"codeChallengeMethod":"S256"}}`.
  PostHog's registration also names our logo (below).
- Supabase's authorization server publishes no client ID metadata document
  support and answered Connect's client "Unrecognized client_id". It takes
  confidential clients alone, so one is registered by hand at
  `https://api.supabase.com/platform/oauth/apps/register` with
  `"token_endpoint_auth_method":"client_secret_post"`, and the connector is
  PATCHed to its `clientId` and `clientSecret` with
  `"tokenEndpointAuthMethod":"client_secret_post"` and `"pkceRequired":true`.
  Supabase has since forgotten a client registered this way, although its
  secret never expires (`client_secret_expires_at` 0): its authorize answered
  "Unrecognized client_id" (422) and every grant stood expired. A Supabase
  sign-in that fails so is mended by registering again and PATCHing the
  connector to the new client.
- Y Combinator's protected resource is its origin
  (`https://api.ycombinator.com/.well-known/oauth-protected-resource`
  answers `"resource":"https://api.ycombinator.com"`, and the path-scoped
  document is absent), so the RFC 8707 resource Connect derived from
  `/v1/mcp` was refused ("The requested resource is missing, unsupported,
  or does not match the authorization grant"). The connector pins it:
  `{"data":{"defaultResource":"https://api.ycombinator.com"}}`.

Each registration names `https://connect.vercel.com/callback`, the redirect
a connector without a `redirectUri` of its own replays, and
`"logo_uri":"https://vespin.dev/app-icon-512.png"` with
`"client_uri":"https://vespin.dev"`, the logo the client metadata documents
Connect publishes for its own clients carry, so a consent page that draws a
client's logo draws ours rather than a placeholder. PostHog's and Executor's
registrations keep it; Granola's, Mercury's, Neon's, and Supabase's drop
it, and Supabase's consent page draws its own mark instead. No provider here lets a registered client be changed, so
giving one a logo means a new client and the connector PATCHed to it, and
every member who connected it signs in again, since a refresh token answers
only the client it was issued to. Each registration is written under
`umask 077`, and every registration file is deleted once its PATCH is in,
as Neon's is, since nothing reads it again and Supabase's holds its secret.
The backup a PATCH is taken against is written the same way, since a
connector's read may carry its credentials too, and is kept until the
provider connects, the one way back if it does not
(`rm ~/granola-before.json` after a sign-in succeeds).
Granola's, for example:

```
(umask 077; curl -s https://mcp-auth.granola.ai/oauth2/register -H 'content-type: application/json' -d '{"client_name":"Vespin","logo_uri":"https://vespin.dev/app-icon-512.png","client_uri":"https://vespin.dev","redirect_uris":["https://connect.vercel.com/callback"],"grant_types":["authorization_code","refresh_token"],"response_types":["code"],"token_endpoint_auth_method":"none"}' > ~/granola-client.json)
jq '{data:{clientId:.client_id,tokenEndpointAuthMethod:"none",pkceRequired:true,codeChallengeMethod:"S256"}}' ~/granola-client.json > ~/granola-patch.json
(umask 077; vercel api "/v1/connect/connectors/<connector-id>?teamId=<team-id>" > ~/granola-before.json)   # the backup
vercel api "/v2/connect/connectors/<connector-id>?teamId=<team-id>" -X PATCH --input ~/granola-patch.json
rm ~/granola-client.json ~/granola-patch.json
```

A sign-in can still fail once right after a connector changes, Granola's
did, and connects on a second try. Supabase's consent page asks which
organization to grant before it returns, and a sign-in that waited there
came back to Connect as "Callback state not found or expired"; signing in
again straight through connects.

Then set the provider's variable (`EXECUTOR_CONNECTOR_UID`, `GMAIL_CONNECTOR_UID`,
`GOOGLE_CALENDAR_CONNECTOR_UID`, `GOOGLE_DRIVE_CONNECTOR_UID`, `GRANOLA_CONNECTOR_UID`,
`LINEAR_CONNECTOR_UID`, `MERCURY_CONNECTOR_UID`, `NEON_CONNECTOR_UID`,
`NOTION_CONNECTOR_UID`, `POSTHOG_CONNECTOR_UID`, `RESEND_CONNECTOR_UID`, `SENTRY_CONNECTOR_UID`,
`SLACK_CONNECTOR_UID`, `STRIPE_CONNECTOR_UID`, `SUPABASE_CONNECTOR_UID`,
`VERCEL_CONNECTOR_UID`, `YCOMBINATOR_CONNECTOR_UID`) to that UID in the `vespin` project for
production, preview, and development. The web is that project's one service
(the root `vercel.json`'s `services`), so its variables and the connector's
link reach every function, the agents' own MCP door among them
(`/api/agents/mcp/integrations/<connection>`, `src/agents/workspace-mcp/app.ts`),
which reads the member's token on the service's side and never hands it to
the agent (`src/integrations/connection-door.ts`). Asking Connect about an arbitrary user id needs the deployment's
own Vercel OIDC token, which the SDK reads from the request
(`x-vercel-oidc-token`) or `VERCEL_OIDC_TOKEN`. Keep OIDC enabled for the
project. For local development, `vercel env pull` writes a
short-lived `VERCEL_OIDC_TOKEN`. A deployment without a provider's variable
runs every agent without that provider, and neither Settings nor the
composer's MCP servers popover draws a row for it. Every token request is
billed by Connect and rate-limited per team.

**Slack's connector.** Slack's MCP server serves user tokens alone, and only
ones issued by its own authorization server
(`https://mcp.slack.com/.well-known/oauth-authorization-server`: Slack's
`oauth/v2_user/authorize` and `oauth.v2.user.access`). Vercel's managed
Slack connector (`vercel connect create slack`) signs in through Slack's
classic app OAuth instead, so its tokens are refused by the server
(`invalid_token`), and its app's default user scopes mix Sign in with
Slack's `identity.*` scopes with the rest, which Slack refuses to grant in
one authorization ("Invalid permissions requested"). Slack's connector is
therefore a plain OAuth connector against the MCP server's own
authorization server, credentialed by a Slack app of the team's workspace:

1. The app is internal, never publicly distributed, since the server serves
   Marketplace and internal apps alone.
2. Its Redirect URLs (OAuth & Permissions) include Connect's callback,
   `https://connect.vercel.com/callback`, which is the one a connector uses
   unless its own `redirectUri` names another (`vercel api
   /v1/connect/connectors/<connector-id>`).
3. Its User Token Scopes are the ones below, and none is an `identity.*`
   scope.
4. Its Model Context Protocol switch is on (Agents & AI Apps,
   `https://api.slack.com/apps/<appId>/app-assistant`). Without it the
   server answers every request 400 ("App is not enabled for Slack MCP
   server access", which Settings shows on Slack's row), and a token issued
   before the switch went on keeps that 400, so whoever connected before
   connects again.
5. Its App Credentials go into `~/slack-mcp.json`, outside the checkout so
   an interrupted setup cannot leave the secret where a commit picks it up,
   and written by hand rather than through a shell command so it stays out
   of shell history; the connector is created from it and linked to the
   project:

```json
{
  "serverUrl": "https://mcp.slack.com",
  "clientId": "<Client ID>",
  "clientSecret": "<Client Secret>",
  "tokenEndpointAuthMethod": "client_secret_post",
  "pkceRequired": true,
  "userAuthorization": {
    "enabled": true,
    "scopes": [
      "search:read.public", "search:read.private", "search:read.mpim", "search:read.im",
      "search:read.files", "search:read.users", "emoji:read",
      "channels:history", "groups:history", "mpim:history", "im:history",
      "channels:read", "groups:read", "mpim:read", "im:read",
      "chat:write", "reactions:read", "reactions:write",
      "channels:write", "groups:write", "mpim:write", "im:write",
      "canvases:read", "canvases:write", "lists:read", "lists:write",
      "files:read", "files:write", "users:read", "users:read.email"
    ]
  },
  "refreshTokens": { "enabled": true }
}
```

```
vercel connect create mcp.slack.com --name slack-mcp --connector-type oauth --data @"$HOME/slack-mcp.json" --json
rm "$HOME/slack-mcp.json"
vercel connect attach mcp.slack.com/slack-mcp --yes   # production, preview, and development
```

Those are the user scopes every tool of Slack's MCP server needs
(`https://docs.slack.dev/ai/slack-mcp-server/`: search, read, send and
schedule messages, react, create conversations, write canvases and lists,
and upload files), and the Slack app's User Token Scopes hold the same list.
A scope added later goes on the app first, then on the connector, whose
`userAuthorization.scopes` a PATCH changes (`vercel api
/v2/connect/connectors/<connector-id> -X PATCH --input <file>`); a token
keeps the scopes it was granted, so everyone connected before connects
again. `SLACK_CONNECTOR_UID` is the UID this create prints
(`mcp.slack.com/slack-mcp`). A developer who connected under another
connector disconnects and connects again, because a grant belongs to the
connector it was made under.

**Offering a provider to some accounts.** An internal Slack app works for
its own workspace alone, so production offers Slack only to the accounts
that workspace's people sign in with. Each provider has an optional
allowlist variable beside its connector's (`<PROVIDER>_ALLOWED_ACCOUNTS`:
`EXECUTOR_ALLOWED_ACCOUNTS`, `GRANOLA_ALLOWED_ACCOUNTS`, `LINEAR_ALLOWED_ACCOUNTS`,
`MERCURY_ALLOWED_ACCOUNTS`, `NEON_ALLOWED_ACCOUNTS`,
`NOTION_ALLOWED_ACCOUNTS`, `POSTHOG_ALLOWED_ACCOUNTS`, `RESEND_ALLOWED_ACCOUNTS`,
`SENTRY_ALLOWED_ACCOUNTS`, `SLACK_ALLOWED_ACCOUNTS`,
`STRIPE_ALLOWED_ACCOUNTS`, `SUPABASE_ALLOWED_ACCOUNTS`,
`VERCEL_ALLOWED_ACCOUNTS`, `YCOMBINATOR_ALLOWED_ACCOUNTS`): comma-separated entries, each `@domain.com` for
every account whose email is at that domain, or one exact email, matched
without regard to case against the email on the account's user row.
Unset or empty, the provider is offered to every account. The list fails
closed: one of nothing but blanks offers the provider to nobody, and an
entry of neither shape (a bare `@`, a domain without its `@`) is ignored
rather than read as matching anything. The list lives in the project's
Vercel environment alone, never in code:

```
vercel env add SLACK_ALLOWED_ACCOUNTS production   # e.g. @example.com,someone@example.org
```

The server enforces it for every read and agent
(`accountIntegrationConnect` in `integration-connect.ts`): an account the
list leaves out is answered `unavailable` by the statuses read, refused by
Connect and the tools read as a provider with no connector is, lands a
sign-in it began earlier on `unavailable`, and no agent of its is handed
the provider's server (`src/agents/agent-runtime/servers.ts`); the desktop draws no row
for it. Disconnect and deleting the account still revoke its grant.
