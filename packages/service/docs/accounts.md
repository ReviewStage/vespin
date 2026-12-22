# Accounts

## The account group

`src/accounts/account-procedures.ts` is the account resource on the hosted oRPC
router (`src/orpc/`): the signed-in desktop's own preferences, access,
provider-key, memory, and ChatGPT-credential procedures, on the paths `@repo/features/contract`'s `account.ts`
declares, each answering from this deployment's own database.
Each procedure resolves the bearer against the deployment's own account store
before touching anything — root AGENTS.md pins that no credential or account
secret ever travels in an answer — and answers only the boolean or the
snapshot the caller's own account carries. `src/accounts/account-seams.ts` is
the one place that hands the procedures a real user table and a real preferences
store, which `apps/web/server/orpc-route.ts` hands the router; the reads and the writes themselves are
`packages/database/src/models/account-store.ts`'s effects over the ambient `SqlClient`,
handed to the procedures as the effects they are rather than run at the seam, and
that store names no database and reaches no auth session, so `apps/web/tests/hosted-account-store.test.ts`
exercises the snapshot's replacement against a real dialect. The erasure itself is Better Auth's own `/delete-user`, which the
Mac and the browser call under their Better Auth session; its `beforeDelete`
and `afterDelete` run the erasure's own steps (`src/accounts/account-deletion.ts`)
on the services the auth route hands them (`src/accounts/deletion-hooks.ts`)
and delete the workspaces the account is the only member of
(`src/auth/auth-policy.ts`'s `accountDeletion`), each through the organization
plugin, whose own hooks delete its agents' conversations
(`src/accounts/workspace-deletion.ts`, `workspaceDeletion`); the analytics erasure key and project are
read from `HostedEnvironment` instead, the way the hosted tier's own key is,
and the erasure call itself runs over the ambient
`HttpClient` rather than an injected transport, so nothing in `AccountProcedureSeams`
carries one — a test provides its own fake `HttpClient` layer instead.

The preferences snapshot carries seventeen parts. `preferences` is the settings
snapshot the desktop syncs, replaced whole by a write that names it.
`linkOpen`, where the account's app links open (null reads as the browser),
`pullRequestOpen`, where its pull requests open (`app` or `github`, null
reads as the app), `agentEnter`, what Enter does in an agent's box while it works (`steer`
or `queue`, null reads as steer), `commitAuthor`, who authors an agent's
commits, `agentPermissionMode`, the mode a new Claude Code agent starts on
(`ask`, `auto`, or `full_access`, null reads as full access),
`setupFinished`, whether the account
finished setup after sign-in (null reads as not yet), `setupPlace`, where
it stands in setup as its JSON (null until setup starts), `soundWhen`, when a
sound plays as an agent finishes (`off`, `background`, or `always`, null
reads as off), `completionSound`, which sound (null reads as `chime`),
`askSound`, which sound plays as something new needs the account (null
reads as `knock`),
`voice`, which voice a call speaks with (null reads as `marin`),
`turnNotifications`, whether a notification is posted then (null reads as
off), and `onboardingSurvey`, what the account answered in setup's survey as
its JSON (null until it answers), are synced settings kept as parts of their
own (`link_open`, `pull_request_open`, `agent_enter`, `commit_author`, `agent_permission_mode`, `setup_finished`,
`setup_place`, `sound_when`, `completion_sound`, `ask_sound`, `voice`, `turn_notifications`,
`onboarding_survey`), so a build that predates them neither
refuses the snapshot nor clears them by writing `preferences` back whole.
`agent` is the account's default model and effort for an agent —
what a click on Start runs on — as `{ model, effort }` in AI Gateway's catalog
spelling, and until the account chooses, the fallback a Start naming no
model runs on (`accountModelChoices`), which follows the provider whose
credential pays: `anthropic/claude-opus-5.6` at `medium` for Anthropic's,
with `contextWindow: "standard"` beside them where the smaller context window
of a model offering two was chosen (absent is the model's whole window).
Settings › Agents and the Start menu's chevron both write it, as one
value rather than two that could disagree. A PUT carries any of the parts,
and one that carries none is `invalid-request`; a part left out stands as it was, so the desktop's settings sync never
resets the chosen model and the Start menu never touches the settings. An
`agent` write is accepted only as the instance's model catalog accepts
it (below): a model it does not offer or an effort that model does not list
is `invalid-request`, and a catalog the instance cannot read is `unavailable`;
and it moves the default to another model only where a credential of the
account's pays for that model's provider, else `invalid-request`.
The store keeps the columns on `account_preference`, and
reads a half-written pair as the default; `agent_context_window` is
null for the model's whole window (migration `20261004033640_coding_agent_context_window`). `updated_at` is the preferences
part's own instant, nullable since migration
`20260930063320_coding_agent_default_model` and left null by a write
that carries no `preferences`: the desktop reads the answer's `updatedAt`
as a snapshot to apply over its own settings, so a row a choice alone opened
must answer none, or a Mac that never synced would take an empty snapshot
over the settings it holds.

`chaptersModel` is the Claude model an earlier desktop let the account pick
for Generate chapters, one of `@repo/features/chapters-model-choice`'s fixed
set, Claude Haiku 5.5 until it chose; any other value is `invalid-request`.
It is kept for the builds that still write it, but Generate no longer reads
it: every Generate runs on Haiku.

`experiments` is the last part: each experiment the account turned on or
back off in Settings › Experimental, keyed by `@repo/settings`'s
`EXPERIMENT`, as `{ "memory": true }`, and `{}` until it chooses one. It is
the server's to hold rather than the desktop's to sync: a write is a patch
whose keys are merged over what stood (`jsonb ||` on the `experiments`
column), so a Mac that knows fewer experiments never erases another's
choice, and it never moves `updated_at`. Both directions read it
tolerantly (`experimentChoicesFrom`): a key this deployment does not list
is passed over rather than refused, because it is an older or newer build's
experiment, and only a value that is not a record at all is
`invalid-request`.

### Workspace memory

Memory stands behind the Memory experiment (`EXPERIMENT.MEMORY`), which a
workspace's owners and admins turn on for everyone in it, read for the
workspace the agent works in by `experimentOnIn`
(`src/agents/workspace-experiment-on.ts`): while it is off the agent is
offered neither tool, its instructions say nothing of the memory, and the
tools' door refuses a call a harness offering every tool still makes, in
words that name no experiment; Settings › Memory stands nowhere in the panel.

The `memory` table (`packages/database/src/schemas/memory.ts`) holds the facts
and conventions a workspace's agents kept, one short statement a row,
keyed by `organization_id` and leaving with the workspace. It is the
workspace's, shared by every member, rather than a task's, a repository's, or
one member's, so every agent in the workspace may recall it and no agent of
another workspace does. Its `user_id` names the member whose words it holds:
the starter of the agent that kept it, or of the one that last corrected it.
Like the workspace's git history it outlives that member: leaving keeps it,
and deleting the account sets `user_id` null, read as a former member.

Recall and Settings read through `listMemories(workspaceId)`, and the same
words stand once.

The agent keeps and searches it through `save_memory` and `search_memory`
(`src/agents/memory-tools.ts`), offered to the `coder` role alone and never a
worker, on Vespin's MCP server through the shared agent door
(`coder-host/agent-doors.ts`). The workspace and the starter are
read from the service's record of the agent (`callerWorkspace`,
`callerUserId`), never from the model. `packages/database/src/models/memory-store.ts`
keeps a memory or corrects one in place under a lock on the workspace's row,
so the same words kept twice stand once, a correction leaves no older version
beside the new one, and the bound of 1,000 memories of 400 characters a
workspace is counted once. Recall ranks the workspace's memories by how many
of the query's words each holds; no index or embedding stands behind it.
Credential-shaped words are refused before the store is reached, and a store
that cannot be reached answers the agent that memory is unavailable rather
than failing the turn.

Settings › Memory reads them through the account resource's `memories` and
`forgetMemory` procedures (`src/accounts/memories-procedures.ts`, on
`/api/account/memories?workspaceId=`), each to a member of the workspace the
query names: an account that is no member is answered `NOT_FOUND`. A forget is
the member's whose words the memory holds, or an owner's or admin's
(`src/accounts/workspace-memories.ts`); any other is `NOT_PERMITTED`.
`src/accounts/memories-procedures.test.ts` answers both over a real dialect.

## Accounts' own provider keys

`src/accounts/provider-keys-procedures.ts` answers `/api/account/provider-keys` on the
hosted oRPC router (`src/orpc/`), the
account's own Anthropic and OpenAI API keys, at most one per provider:
`GET` answers what each is, `PUT` saves one, `DELETE
?provider=<provider>` removes one, and `PATCH` turns a connected plan's
default for the account's agents on or off, each answered with the keys as they then
stand (`@repo/features/provider-key-wire`). No answer carries a key: what
the account is shown is the provider, a hint of the key's prefix and last
four characters (`sk-ant-…abcd`), when it was added, and its status —
`verified`, `invalid`, `quota_exceeded`, or `unreadable` where the ring
below can no longer open it. A save asks the provider first, with one read
of its model list, which bills nothing (`src/providers/provider-key-check.ts`):
a 200 keeps the key as verified, a 401 or 403 keeps nothing and answers
`rejected: invalid`, anything else keeps nothing and answers `unreachable`,
and a key spelled as the other provider's is answered `wrong_provider`
without being sent anywhere. Saves are braked at ten an hour per account
on each instance, so the endpoint is no oracle for keys that are not the
caller's. Neither the key nor what the provider said of it is logged.

A key is kept in `account_provider_key` (migration `20261005002640_account_provider_key`), sealed by
`packages/database/src/models/provider-key-seal.ts`: AES-256-GCM under a data key drawn
for that save, the data key wrapped under the deployment's key-encryption
key, with the account and provider bound as additional data on both seals
and the version on the wrap, so a sealed key copied onto another row does
not open. The row holds the version, the wrapped data key, the sealed key,
the hint, and the status; it is replaced whole by a save, deleted by a
removal, and cascades with the account. `packages/database/src/models/provider-key-store.ts`
reads and writes the rows and never sees a key in the clear.

A ChatGPT plan (`chatgpt_oauth`, `src/accounts/chatgpt-credentials.ts`)
is a row of the same table, kept by the service as Codex's device-code
login connects (`POST /api/account/chatgpt/device`, then its `poll`,
`src/accounts/chatgpt-device-login.ts`). Its seal holds the access, refresh
and ID tokens, Codex's client and the account's subject, bound to the kind;
`access_expires_at` beside it says when a renewal is due. A renewal runs
under the row's lock across OpenAI's token endpoint, so renewals of one plan
are serialized, and replaces the tokens and the expiry together. Removing
it revokes its refresh token at OpenAI first and answers
`revocationUnconfirmed` where OpenAI did not confirm. A row the retired
third-party Sign in with ChatGPT sealed can no longer renew: it is removed
as it is opened, without asking OpenAI anything, and the plan reads as not
connected.

The key-encryption keys are `PROVIDER_KEY_ENCRYPTION_KEYS`, read through
`HostedEnvironment`: comma-separated `<version>:<base64 of 32 random
bytes>` entries, the version new saves wrap under first. Production and
Preview each hold their own. A deployment without it, or with a value that
is no list, answers every request on the path `unavailable` and logs which
shape is wrong, never the value. To set one up:

```
openssl rand -base64 32          # one key; repeat for the other environment
vercel env add PROVIDER_KEY_ENCRYPTION_KEYS production   # value: 1:<key>
vercel env add PROVIDER_KEY_ENCRYPTION_KEYS preview      # value: 1:<another key>
```

A Preview's database is copied from production's, so every key in it is
sealed under production's ring and reads `unreadable` there. A Preview may
hold a stand-in API key per provider, `PREVIEW_ANTHROPIC_API_KEY`,
`PREVIEW_OPENAI_API_KEY`, `PREVIEW_GOOGLE_API_KEY`, and
`PREVIEW_CURSOR_API_KEY`, read through `HostedEnvironment`'s
`previewApiKeys` only where `VERCEL_ENV` is `preview` (its `onPreview`), so
production and a local run never spend one, set or not, and pay exactly as
described above. Only a Vespin admin's account (the `admin` role,
`src/admin/admin-access.ts`) spends a stand-in, read only where the Preview
holds one.

On a Preview, a cloud agent or Manager on Anthropic, OpenAI, or Gemini pays
with that provider's stand-in alone (`agent-runtime-choice.ts`): Start,
a model switch, and every launch count it as the agent's API key ahead of
any plan (`claude setup-token`, ChatGPT, Gemini) or saved API key, and it
reaches the runner's environment as an account's key does. Where the Preview
holds no stand-in for that provider, or the account is no admin, it fails
closed: Start and a switch refuse as missing a credential, and a launch is
refused naming the missing variable, never falling back to the account's
plan or saved key. A stand-in never reaches a member's Mac, in a host VM or
a folder: Start and launch read one key environment for the agent's place
(`keyEnvironmentOn`), so on a Preview a host VM agent on those providers is
refused as missing a credential, while a folder agent on a Mac keeps the
Mac's own sign-in. Cursor agents and the calls beside an agent (chapters, a
replay's summary, dictation) may still pay with an account's own key there,
and spend an admin's stand-in as `src/accounts/own-api-key.ts` and
`account-keys.ts` read it. Give
each stand-in a key of its own with a low spending limit, never a member's:

```
vercel env add PREVIEW_ANTHROPIC_API_KEY preview
vercel env add PREVIEW_OPENAI_API_KEY preview
vercel env add PREVIEW_GOOGLE_API_KEY preview
```

A rotation is two steps. First put a new version at the head of the list,
`2:<new key>,1:<old key>`, and redeploy: new saves wrap under version 2, and
rows on version 1 still open. Then ask that deployment for the rewrap:

```
CRON_SECRET=<the deployment's own> scripts/rewrap-provider-keys.sh https://vespin.dev
```

The script is a `POST /api/maintenance/provider-keys-rewrap` under the
deployment's `CRON_SECRET`, compared in constant time as the sweep's is, so
the rewrap (`src/accounts/provider-key-rewrap.ts`) runs on the deployment
over the ring it holds and the key-encryption keys never leave Vercel. It
unwraps each older row's data key and wraps it under the head version,
leaving the sealed key itself untouched, and moves members' GitHub
personal access tokens (`github_personal_token`, sealed under the same ring
by `src/github/github-token-procedures.ts`) the same way, and answers counts: the version,
moved, already current, changed meanwhile, and unreadable. Run it again
until nothing is changed meanwhile; once nothing names the old version,
and a day and an hour has passed since, drop it from the list and redeploy.
The wait is for a release still serving that kept a runner launch's swaps
in `sandbox_firewall`, sealed under the ring, which the rewrap does not
move; no release since `20261204204105_sandbox_firewall_undeclare` writes or
reads one, and a row is a stopped session's a day and an hour after its last
write. The rewrap
does not move a workspace's environment variables (`workspace_environment_variable`)
or a private Manager's (`agent_environment_variable`) either, and its counts
leave them out: before dropping a version, check that
`select count(*) from workspace_environment_variable where key_version = <old>`
answers none, and the same of `agent_environment_variable`, and keep the
version until each one they count is set again or removed, since dropping it leaves their values unopenable. A row counted unreadable reads
`unreadable` to its account, which is told to replace it. It is not a
migration, since a migration holds no key and runs before the deployment
whose ring it would need.

## Accounts' own sounds

`src/accounts/sounds-procedures.ts` answers `/api/account/sounds` on the
hosted oRPC router, the sounds an account keeps of its own, each a clip
under a name it gave (`@repo/database/models/account-sounds`, the
`account_sound` table, deleted with the account): `GET ?id=` answers one's
bytes in base64 under its type with their SHA-256, or null; `POST` adds one
sent as a `data:` URL under its name, whose label must be the type its bytes
open as (`@repo/features/audio-signature`: WAV, MP3, M4A, AAC, or Ogg), and
chooses it at once for the sound its body names, if any; `PATCH` renames one;
and `DELETE ?id=` removes one with every choice of it.
`/api/account/sounds/choice` (`PUT`) sets which of them one of the account's
two sounds plays (`finish` or `ask`; the `account_sound_choice` table, which
names a sound by its account and id together, so it can name no other
account's). No bound is set on how many sounds an account keeps or how long
one plays; a clip is held only to the 3.3 MB a request sent as base64 can
carry and answer. No file name is sent or kept, and nothing of a sound is
traced, logged, or counted. The account's preferences live read
(`/api/live/account-preferences`) carries each sound's id, name, and hash,
never its bytes, and the choices, so a client fetches a sound again only once
its hash changed.

## Accounts' view choices

`src/accounts/view-choices-procedures.ts` answers `/api/account/view-choices`
(`PUT`) on the hosted oRPC router: one of the account's view choices (a sort,
a filter, a fold), kept for a workspace or for the account, or forgotten
with a null value (`@repo/database/models/account-view-choices`, the
`account_view_choice` table, deleted with its account or its workspace).
Each key is declared once in `@repo/features/view-choice-wire`'s
`VIEW_CHOICE`, with whether it is a workspace's or the account's and the
Schema its value reads through; a value its key does not hold, or a place
that is not its key's, is refused as invalid, and a workspace the account is
not in as not found. The account's live read of them
(`/api/live/view-choices`, `src/live/reads/view-choices.ts`) carries its own
choices alone, none of a workspace it has since left. A value's shape never
changes under its key; a choice whose shape must change is declared again
under a new key, so a released client never reads a shape it does not know.

## The dictation group

`src/dictation/dictation-procedures.ts` answers `POST /api/dictation` on the
hosted oRPC router (`src/orpc/`): one clip the
developer dictated into a message box, `{ audio, durationMs, keywords }`
(`@repo/features/dictation-wire`), answered `{ text }`. The clip is WebM
with Opus in base64, held to two minutes and a megabyte and refused past
either as `request-too-large` before anything goes upstream; `keywords` are
up to fifty words the desktop expects to hear (the repository, the task's
title, the paths it names), each on one line. `src/dictation/transcription.ts`
sends the clip and the words to OpenAI's `gpt-transcribe` on the caller's own
OpenAI API key (`src/accounts/own-api-key.ts`, the key saved in Settings ›
Agents, never Vespin's) as one
multipart `POST /v1/audio/transcriptions`, the words as its `keywords[]`
([OpenAI's speech-to-text guide](https://developers.openai.com/api/docs/guides/speech-to-text)).
Nothing of the clip or the text is stored, logged, traced, or counted as an
event; a failure logs OpenAI's status alone and answers `unavailable`, and a
caller who saved no OpenAI API key is refused `openai-key-missing` (409)
before the clip is read. The day is metered one call and the
seconds OpenAI billed, or the clip's own length where the answer reports none,
and a meter the database refused is logged while the text is still answered.
`src/dictation/dictation-procedures.test.ts`
answers the route over a scripted OpenAI at its HTTP door.

## The models group

`src/accounts/models-procedures.ts` answers `GET /api/models`, the first
procedure of the hosted oRPC router (`src/orpc/`): the models an agent
may run on, as `{ models: [{ id, name, provider, efforts, contextWindows?,
fastNotEnabled?, fastWithheldByPlan?, credentialMissing? }], macs? }`
(`@repo/features/models-wire`). The list is
`src/providers/model-catalog.ts`'s read of AI Gateway's public catalog
(`https://ai-gateway.vercel.sh/v1/models`, no key), Schema-decoded at the
boundary and kept to the Anthropic and OpenAI models whose tags carry both
`tool-use` and `reasoning`; each model's efforts are the `values` of the
`effort` entry among its `reasoning_options`, and a model listing none is
left out, since no Start could name an effort for it. A model offers two
context windows, `contextWindows: { standardTokens, longTokens,
longInputPriceFactor?, longOutputPriceFactor? }`, where its `pricing` tiers
its input past a boundary inside its `context_window` — OpenAI's 272K on the
GPT-5.4 line and after, Anthropic's 100K on Claude Haiku 5.5 — and a model
priced the same across its whole window has the one window; the boundary is
the standard window, which a choice opts into, and the whole window is the
long one, which every choice runs on unless it names the standard one, as
every agent did before the choice existed; the factors are what the tier
past the boundary costs beside the first. No offered model needs a request
option for either window, and neither harness takes a choice of one, so the
choice is the window the context ring reads, nothing more. The read is the
`ModelCatalog` service `src/runtime.ts`'s layer builds once per instance, cached
for an hour on a success and for no time on a failure, so an outage at the
gateway is retried on the next request rather than answered for the hour.
Only a read that needs the models waits on it (a Start's check, the model list,
usage's prices): the agent tools that only name a model by it answer from the
copy the instance holds (`held`) and never fetch, and a Start whose choice is
no Cursor model never reads Cursor's list, which an expired account's list
answers at once and is read again after the response.
The catalog is public and the same for every account, but the answer is the
account's: the bearer is resolved before the read, and the offer is cut to
it. `fastNotEnabled` marks a model whose fast versions are dropped because
Anthropic never granted fast mode to the organization of the key the
account's agents run on, `fastWithheldByPlan` every OpenAI model where the
account's ChatGPT plan pays for its GPT agents, which have no fast mode
there, and `credentialMissing` a model no subscription or key of the
account's pays for, which a Start refuses and the menus draw disabled
(`src/agents/coder-host/agent-runtime-choice.ts`). `macs` lists the Macs
the account registered, newest heard from first, with the providers each
offers, and is left out where there are none. A store the route could not
read is `unavailable`.

`src/providers/model-catalog.ts` also holds the functions the agent routes and the coder
host stand on: `acceptedModelChoice`, which reads the instance's catalog and,
through `validateModelChoice`, accepts a `(model, effort)` only for an
offered model at an effort it lists, keeping the standard window only for a
model that offers two, and `providerModelOf`, which turns a
catalog id into the id the provider's own API takes — model calls go to
Anthropic and OpenAI directly on the account's own keys, or Vespin's for a title, never through the gateway — so
`anthropic/claude-opus-5.6` is `claude-opus-5-6` and an OpenAI id is the
catalog's after its prefix. `src/providers/model-catalog.test.ts` reads the catalog
through a scripted gateway and the test clock.

## Pushes to a phone

`src/push/` is the phone's side of the service: the `pushDevices` resource on
the hosted oRPC router (`push-devices-procedures.ts`), on the paths
`@repo/features/contract`'s `push-devices.ts` declares, and the APNs sender
(`apns.ts`). The iOS app registers the raw device token Apple handed it, never
a push service's own, so what a notification says goes only to Apple; the
register is idempotent and moves a token another account held to the caller,
since the phone is signed in there now, and the unregister on sign-out is done
whether or not the account still holds the token. The rows are
`packages/database/src/models/push-device-store.ts`'s effects over the ambient
`SqlClient`, in the `push_device` table, which is apart from `device`, the Macs
and Linux hosts that run local agents.

The `liveActivities` resource (`live-activities-procedures.ts`, on the paths
`@repo/features/contract`'s `live-activities.ts` declares) registers the
tokens of the one Live Activity a phone shows for its member's running
agents: the push-to-start token, and the update token of the activity that
stands, each beside the phone's device token and gateway, which the account
must already hold or the register answers not found. The app says the
activity ended on the phone, which forgets its update token. The rows are
`packages/database/src/models/live-activity-store.ts`'s, in the
`live_activity` table, one per `push_device` row and leaving with it; a phone
that moves to another account leaves its activity behind.

`live-activities.ts` pushes that activity: it refreshes a member's activity
whole on each of their phones whenever one of their agents starts or settles
a turn (`StartedTurnListener`, `SettledTurnListener`), a thread that waits on
them takes a post or settles, and once a minute from the sweep for every
member with one standing. A push-to-start goes when agents run and none
stands, an update when the state moved, and an end, with a dismissal date,
once none runs. Only a start, an end, and an ask starting to wait go at high
priority; every other update is low priority, at most one per phone per 30
seconds, with a `stale-date`. A token Apple says is gone is forgotten, as is
an activity's update token once it ends.

`ApnsSender` is the one door to a phone: a notification names the phone, its
push type (`alert`, `background`, or `liveactivity`), the JSON Apple delivers,
composed whole by the caller, and the routing Apple reads off the headers
(`apns-topic`, `apns-push-type`, `apns-collapse-id`, `apns-priority`,
`apns-expiration`). The sender signs an ES256 provider token with the
deployment's `.p8` key, reused for fifty minutes, posts to the gateway the
token belongs to over `ApnsTransport`, Node's HTTP/2 client in production
(`apns-http2.ts`, one connection per gateway kept for the instance's life)
and a recording fake in a test (`src/testing/apns-fake.ts`), and answers one
of `APNS_DELIVERY`: a token Apple answers 410, `Unregistered`, or
`BadDeviceToken` is deleted from `push_device`, a 400 or 403 otherwise is
refused for good, and anything else may be retried. It reads `APNS_KEY_ID`,
`APNS_TEAM_ID`, `APNS_PRIVATE_KEY`, and `APNS_BUNDLE_ID`, the app the pushes
are for and their topic; with any unset it answers unavailable and sends
nothing, as the sweep does without `CRON_SECRET`. The key is revealed into
the signer alone, the provider token into the authorization header alone, and
a log line names a status and Apple's reason, never a token, a payload, or a
key.

`inbox-pushes.ts` decides when to push, in four kinds of its own
(`PUSH_KIND`) so one can be dropped alone: an agent's post that asks the
member its thread waits on something (decide, do, or answer), any other post
of an agent's on such a thread, both from the coding agent's thread tool
(`agents/coder-host/inbox.ts`), and a failed turn of an agent the member
started, from the settled-turn listener (`agents/coder-host/settled-turns.ts`);
a Stop and a turn that finished well push nothing. The fourth is a member's
message in a Manager's chat or its threads that mentions a teammate
(`pushChatMentions`): it goes to each member mentioned who can open the
Manager, never the sender, under the sender's name, and a held one is dropped
once its thread or chat is read. A thread waits on one
member, as its Slack DM does, and only that member's phones are pushed. An
alert says the thread's or the agent's title over the message's first line,
its `thread-id` the task (or the agent with none), its `category`
`inbox-decide` for a decide that takes one option, whose labels ride in
`options` for the app's service extension to make buttons of, `inbox-reply`
for any other post, and `agent-run-failed`; it carries `mutable-content`, the
ids the app opens and answers the thread by (`itemId`, `messageId`,
`agentId`, `taskId`, `revision`), the thread's id as its collapse id, and the
member's Inbox count as the desktop's Dock counts it as its badge
(`inbox/inbox-store.ts`'s `inboxWaitingCount`). Once a thread settles, an ask
answered or withdrawn or a notice acknowledged or closed, wherever it was
(`inbox/inbox-procedures.ts`'s `settledForAgent`, the agent's withdrawal), the
member it waits on is sent a background push naming it with the new badge, so
the app removes the delivered notification by the thread's id. No switch of
ours gates a push: the member opts in by granting the app iOS notification
permission, and iOS's own settings silence it.
