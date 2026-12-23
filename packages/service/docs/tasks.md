# Tasks

## The tasks group

`src/tasks/tasks-procedures.ts`, on the hosted oRPC router, is the Mac's Tasks tab's
route group over the account's named tasks (`docs/TASKS.md`): `GET /api/tasks` lists them, newest
started first and the archived ones left out unless `?archived=include` asks
for them, so a build from before archiving never draws one, `POST /api/tasks`
starts one with its name, the untouched
template as its document, and the repository it is about where one is
chosen, in the workspace its `workspaceId` names, which the account must be
a member of (`isWorkspaceMember`; one it is not in answers `not-found`), or
in the account's first workspace, ensured first, where it names none,
`GET /api/tasks/{id}` opens one with its saved document,
`GET /api/workspaces/{workspace}/tasks/{number}` answers the id of the one a
link names by its number in its workspace, by slug or id, the number it
held before a move still finding it (`task_number_forward`), and
`not-found` for a workspace the account is no member of, a number naming no
task, or a task it does not reach,
`PATCH /api/tasks/{id}` changes its name, its repository, whether it is
pinned, whether it is archived, the workspace it belongs to, or several at
once, an archive a stamp on the row (`archived_at`) and a pin the
account's own row of `plan_pin`, so one member's pin of a shared task is
theirs alone, answered as `archivedAt` and `pinnedAt` only where it stands;
a move
(`workspaceId`) is the task's owner's alone (`not-permitted` for a
teammate), into a workspace they are a member of (`not-found` otherwise)
whose installation reaches the task's repository, refused as a repository
change would be otherwise, and its agents go with it, its number in the
workspace it left kept for the links written with it, and
`DELETE /api/tasks/{id}` stops each of its agents for good, then deletes
it, its agents' rows going with it and their conversations deleted with them
(`deleteTask`), or answers `agent-not-ready` where an agent started
meanwhile,
the id read from the path by the hosted oRPC router.
Each row of the list carries `agents` where the task has an agent
(`src/agents/task-agents.ts`): how many it has and how many are starting
or running, the three it names (those at work first, then the newest), each
with its title, model, effort, status, since when, and the member who
started it while their account stands, and the pull requests they opened,
each number once and at most three, as GitHub last answered a read of them.
Four statements answer the whole list: the agents of every task listed with
`agent.published` (migration `20261004103320_coding_agent_published`), their newest turns, the lines
awaiting a turn, and their starters' names; the list asks GitHub nothing.
`packages/features/src/task-wire.ts` declares every request and answer. Each
endpoint resolves the bearer first, and every statement in
`packages/database/src/models/task-store.ts` names the account beside the task and gates on
its membership of the task's workspace, so a teammate's task reads and
writes as the account's own, and a task of a workspace the account is not in
answers exactly as none does.

`src/github/repository-pins-procedures.ts` answers `/api/repository-pins` on
the hosted oRPC router, the
repositories the account pinned in the sidebar, whose groups of tasks stand
above the rest: `GET` reads them newest pinned first, and `PUT` pins or
unpins one and answers them all as they then stand. A pin is a row of
`pin` keyed by the account and the repository's `github_repository` id
(`packages/database/src/models/repository-pin-store.ts`), stamped the first time it is made,
deleted when it is undone, bounded at fifty an account, and gone with the
account. It asks GitHub nothing: a name `github_repository` does not hold is
refused, and a renamed repository's pin answers its new name. It is a path of its own rather than one under `/api/tasks/`, where the
next segment is a task's id.

`src/accounts/workspaces-procedures.ts`, on the hosted oRPC router, answers
the account's workspaces (`packages/features/src/workspace-wire.ts`), with
their GitHub in `workspace-github-procedures.ts` and their invitations in
`workspace-invitations-procedures.ts`; `src/accounts/workspaces-app.ts`
serves only a workspace's photo, as its bytes. Membership has nothing to do with
GitHub: a teammate joins a workspace by invitation, and a workspace's
repositories come from the Vespin GitHub App installations an owner or
admin connects to it, one per GitHub account, and from those its members add
on their own GitHub token ([The Vespin GitHub App](github-app.md)). Every request resolves the bearer first and ensures the
account's first workspace.

- `GET /api/workspaces` answers `{ workspaces }`, every workspace the account
  is a member of, its first one first and the rest by name, each
  `{ id, name, role, github: { login, active } | null, githubInstallations:
  [{ installationId, login, active }] }`: every installation the workspace
  holds, the first linked first, and `github` the first still active, else
  the first, or null,
  which is all a desktop from before several reads. It asks GitHub nothing.
- `POST /api/workspaces { name }` creates a workspace through the plugin's
  server-only `auth.api.createOrganization` (`body.userId`, no session
  headers; [docs](https://www.better-auth.com/docs/plugins/organization#create-an-organization)),
  so the caller is its owner, and answers `{ workspace }` (201). The slug is
  spelled from the name and never takes the `personal-` prefix a first
  workspace is made under; a slug the plugin
  refuses as taken is never adopted (`createLinkedOrganization`), and the
  workspace takes it with a random suffix.
- `POST /api/workspaces/github/connect { workspaceId }`, for an owner or admin,
  writes a `github_install_intent` row (the SHA-256 of a random state, the
  account, the workspace, an hour's expiry) and answers `{ url }`: the App's
  install address with that `state`. A member is `not-permitted` (403); a
  workspace the account is not in is `not-found`.
  Where GitHub sends the browser back with `setup_action=request`, because an
  organization owner has to approve the install, the intent is spent and a
  `github_approval_request` row stands for the workspace, which
  `GET /api/workspaces` carries as `githubApprovalRequestedAt`. The next
  installation linked to the workspace deletes it.
- `POST /api/workspaces/github/disconnect { workspaceId }`, which a desktop
  from before several installations still sends, is `not-permitted` (403) to
  every account and removes nothing: which installations and repositories a
  workspace holds is managed on GitHub, where an uninstall reaches the
  webhook, and the old press must not remove every installation at once.

A `github_installation` row (`packages/database/src/schemas/github-installation.ts`)
ties one installation to one workspace, keyed on GitHub's installation id and
account id (both unique), with the account's login and kind and the
installation's status, which the installation webhook keeps and a read of
GitHub mends. The connect's callback links it (above, under the install
group) in one statement keyed on the account: a new account's row is added
beside the workspace's others, the account's own row in the same workspace
takes a reinstall's new id and keeps its first moment and, for the same
installation, its status, and an account standing for another workspace is
refused and stays there. `src/accounts/workspaces-app.test.ts` holds
all of it over the plugin on PGlite and a scripted GitHub.

`GET /api/tasks/{id}/file?path=&first=&last=` reads a window of one file of
the task's repository for the Mac's File tab (`src/tasks/task-file.ts`),
at most 500 lines a window. It reads GitHub's contents API at the head of
the default branch, not an agent's checkout, or with `ref=` at that commit, a whole 40-character
lowercase SHA and nothing a branch or a path could spell, as an inbox item's
code block pins its lines, on a token `repositoryReadToken` mints for that one
repository with contents read, after the same reach check an agent's
checkout makes. The token is used for the one read and enters no answer, log line,
or trace. What is shown is decided by one rule
(`src/tasks/shown-file.ts`): a secret file is refused before GitHub is
asked, and so is a path with an empty, `.`, or `..` segment; a link, a
directory, a missing file, a file past a megabyte, or one with a NUL among
its first bytes is refused by name, a path GitHub finds nothing at with the
branch or the commit it was looked for at; and each line is cut to 400
characters.
`packages/features/src/task-wire.ts` declares the request and the answer
(`taskFileRequestSchema`, `taskFileAnswerSchema`). The file's `path` query
reaches the route because the grouped function's dispatcher reads its own
path override from `route-path` (`apps/web/server/function-dispatch.ts`): it once
read `path`, and every File tab read was answered 404.

`GET /api/tasks/{id}/description/revisions` reads the description's history for the Mac's
version history (`packages/database/src/models/description-revisions.ts`): fifty revisions a page,
newest first, each its writer as the "Edited by" line names it, when it
began and last moved, how many changes it made, and for a restore the
revision it brought back; `?before=<seq>` reads the page before that
revision, and the answer names the revision the next older page is read
before while one stands. `GET /api/tasks/{id}/description/revisions/{seq}` reads one
revision's content and the content before it, null for the first, each
formatted under the task's name as it stands now, so a rename since is no
difference between them. `POST /api/tasks/{id}/description/revisions/{seq}/restore`
puts that revision's text back through the description's one
locked save (`src/tasks/description-notes.ts`'s `restoreRevision`), kept as a
revision of the developer's naming the one restored, and answers the description.
It takes no body and no base: what it replaced is the revision before it,
so a restore over a save that landed meanwhile is undone by restoring that.
Every member of the task's workspace reads the history any of them wrote;
a task of a workspace the account is not in reads as an empty history and
restores as `not-found`. `packages/features/src/task-wire.ts` declares the answers
(`descriptionRevisionsAnswerSchema`, `descriptionRevisionAnswerSchema`).

A task's repository is `task.repository` (migration `20260930133000_plan_repository`), the full name
`owner/name` as GitHub spells it, or null for a task with none, which is
where every task from before repositories stands and is no error. It is
kept only once `workspaceRepository` on the `GitHubApp` confirms the
installation connected to the task's workspace reaches it, read from GitHub
before the row is written, so a task never names a repository its workspace
could not reach at the moment it was named; the stored spelling is GitHub's,
whatever case the request used. A start or a change naming one outside that
installation, or any in a workspace with nothing connected, is
`repository-not-reachable` (403) with nothing written, the name beside it
included; a GitHub that did not answer is `github-unanswered` (502), and an
App or store the service could not read `unavailable`, the task standing as
it was. A change naming null clears it.

A `repository-not-reachable` refusal says why in `unreached`
(`@repo/features/repository-reach-wire`, read by `repositoryReach` on the
`GitHubApp`), naming the repository: the workspace has nothing connected
(`not-connected`); the installation GitHub no longer knows or its account
suspended (`connection-lapsed`); the installation is on another account
than the repository's owner (`other-owner`, naming that account where the
workspace holds one alone); the
installation on the owner was not given the repository (`not-selected`,
with the installation's settings page on GitHub); or one given every
repository of the owner still does not list it, which a rename, a
transfer, or a delete leaves (`gone`). Where the task's owner asks and the
workspace has nothing connected or another account's installation, and the
owner's installation stands for another workspace they are in, the reason
is `other-workspace`, naming that workspace, since an installation stands
for one workspace alone and moving the task there is what reaches the repository:
a task a personal workspace held before #2524 is left that way.

A description's text has one write, `src/tasks/description-notes.ts`, and three
writers. `POST /api/tasks/{id}/description` takes the developer's edit of the
whole text against the base it was made on (`saveDeveloperEdit`), saved
where the text still holds that base, laid over what others wrote meanwhile
where it can be, and answered as a conflict with the text as it stands and
the description's last edit, naming who wrote it, with nothing saved, where it cannot (`packages/features/src/description-edit.ts`); a
restore above is the second. An agent's
`edit_description` (`src/agents/coder-host/description-edit.ts`), the third, answers with notes
(`packages/features/src/description-notes.ts`): a point added under a heading, a
phrase corrected, or a line struck. `saveNotes` takes them in order over the
text as it stands, passing over a note that names a phrase the description does not
hold, and saves it under a binding of account and task the service built
rather than anything the model sends, answering the document as saved or
why nothing was: a text past its bound,
a task deleted meanwhile, which a save never recreates because it is an
`update` over the row that stands, and a store that could not be reached,
each leaving the prior document in place.`src/tasks/tasks.test.ts` and `apps/web/tests/tasks-app.test.ts` hold both halves
against a real dialect.
**One tool name set** (`AGENT_TOOL` in `@repo/features`'s
`agent-tools.ts`). Every tool Vespin offers its agents is named once there,
and every module takes the name from it. The names only eve's agents used
(`EVE_TOOL`, `CONNECTION_TOOL`) and the retired ones (`RETIRED_TOOL`) stay
beside it, so a transcript that names them reads back.

An agent's harness finds the skills its repository keeps in its own
checkout, as Claude Code and Codex look for them, and, in the cloud, the
skills its member installed into the app in a folder of its sandbox written
as it opens (`src/agents/coder-host/native-skills.ts`,
`src/agents/coder-host/skills.ts`). A local agent is handed none of those, and
its harness finds whatever skills the machine's own home holds.

A search and a page read are the harness's own tools (Claude Code's
WebSearch and WebFetch, or Codex's own web search), run on the agent's own
model account; Vespin offers neither.

## The chapters group

`src/chapters/chapters-generator.ts` tells a pull request's diff as chapters
(`@repo/features/pull-request-chapters`): `generateChapters(model, input)`
groups, orders, and narrates the hunks in one structured call
(`Output.object`, its JSON Schema emitted from the Effect Schema that decodes
the answer), holds the answer to the diff, asks once more for any hunk it left
out, and closes the story with "Other changes": the files a reader reads past,
those with no hunk, and whatever is still outside. The model is a seam: the
route hands in `chaptersModelOf(own, modelId)` on the API key the member who
pressed Generate saved (`ownKeyOf`), Claude Haiku on an Anthropic key and
OpenAI's model of its tier on an OpenAI key alone, never Vespin's
key; a member who saved none reads `generatable: false`. A test hands in a
scripted one. An input past `CHAPTERS_BOUNDS.MAX_INPUT_TOKENS` is refused before any
call, the whole run is bounded by `CHAPTERS_BOUNDS.TIMEOUT`, and a failure is
one of the store's `PULL_REQUEST_CHAPTERS_FAILURE` kinds, logged by its kind alone. The prompt,
ReviewStage's rules in one pass, and the diff laid out as stage-cli's `prep`
lays it out are `src/chapters/chapters-prompt.ts`.

## Hosted conversation store

The `conversations`, `messages`, and `turns` tables hold the agents'
conversations per account: an agent's conversation and its workers',
their messages, and the turns that ran over them.
Every row is keyed by
`user_id` and cascades with the user row, so
the account `delete` procedure (`src/accounts/account-procedures.ts`)
erases them with the account.
`packages/database/src/models/` is the store the coder host composes against; every
module there is an `Effect<A, SqlError | Schema.SchemaError, SqlClient>`
whose rows a `Schema` decodes and whose path rule is that schema too, which
`HostedStore`, the store writer, and the ask record all
answer as it came, and which a route handler composes into the one effect
`runWeb` answers for the request.

`20261013123642_dead_tables_drop` dropped the tables and columns nothing
read or wrote any more — `events`, `provider_cursors`, `provider_key` (not
the BYOK keys, which are `account_provider_key`), `roster_snapshot`,
`transcript_mark`, `observation_pass`, `workspace_file`,
`workspace_embedding`, `devices`, `account_workspace_preference`,
`introduction_usage`, `account_preference.default_workspace_provider`, and
the conversation row's observed-session, event-sequence, completion-sweep,
and memory-flush columns. A child's `parent_conversation_id`, `label`,
`title`, and `expects_completion` are live: a subagent's and an agent's worker's child conversation writes them.

The conversation tables have no `prompts` table and no `tool_sets` table
(`20260921141320_dead_tool_sets` dropped the second): a turn keeps the
composed prompt's hash and the tool set's and nothing else of either, because nothing replays them, and the
tool set is the build's own and read from the build that offered it. A
conversation row names its kind (`CONVERSATION_KIND` in
`packages/database/src/storage-vocabulary.ts`: `agent`, which
`packages/database/src/models/agent-store.ts` opens, is the one any
code still opens, and `child` a subagent's or worker's; `main` and
`observed` are older rows' kinds), the
runtime's own session id and the counter that
numbers its messages. A message is one AI SDK `UIMessage`, its parts and
metadata as plain `jsonb`, unique on `(conversation_id, client_id)` as its
idempotency key; a turn is one run's origin, status, model, prompt and
tool-set hashes, response ids, usage, timings, and failure, with why the
runtime failed one in `failure_detail`: for a Claude Code or Codex turn, the
runner's words for how its launch ended, the harness's failure, and any rate
limit it met; for an eve agent's turn, eve's failure code, the key names of
its details, the error's class name, eve's catalog id, and status codes where
eve's details carried them, and eve's message cut to 200 characters with every
credential-shaped run replaced by `[redacted]`, no other value of the
details; either cut to 500 characters by the writer and read by nothing but a
query. A prompt and a tool set are content-addressed, the hash of the text or
the schemas as the key, and the turn row carries that hash and nothing else
of either, naming no row and holding no foreign key. Nothing in these tables
is sealed: the content is readable by an operator.

The store writer, `packages/database/src/models/writer.ts`, is the one path by which a
`messages` or `turns` row is written: the writer is the one server module
with an insert, an update, or a delete over `messages` or `turns`, whether as a
Drizzle table imported from the schema or in the text of a statement, and the
modules that name one at all are the writer and the two readers. It
consumes the turn run event stream (`RunEvent`, every kind of turn)
for a conversation the caller names by its row id and account. A turn row
goes from queued (written ahead of the stream by `enqueueTurn`, or at the
turn's start where nothing queued it) through running to settled, canceled,
or failed, carrying the origin it was queued under, the runtime's own id for
the turn where one queued it (the store's id is a digest of it that nothing
reverses, and a Stop on the row is scoped to that turn by reading it back),
its usage split four ways, its response ids where the runtime has them, and
its failure word. Each user
message the turn opened with lands as its own row by the message's id. The
turn's answer is one assistant message keyed by the turn's id, and while the
turn runs that row is its journal: a tool call is written in `input-available`
before it executes and moved to `output-available` or `output-error` as its
result lands, a reasoning summary is written as it completes, and the turn's
completed message replaces the journal's parts whole and sets `finished_at`
once, after which the row is immutable and a late event for it is refused. A
turn that ends with a call still unanswered settles the call as an answer
whose envelope says its effect is unknown, since the call was dispatched and
nothing will answer it now, and closes the row; a writer that dies between
the call and its result leaves the part in `input-available`, which is what
a resume reads. Only a refusal — a call the tool or the host's admission
refused — is an `output-error` part; an unknown outcome is an
`output-available` part carrying its envelope, so the record can tell "Vespin
declined" from "Vespin does not know", which are opposite claims. Because any
call may answer with that envelope, a tool's declared output schema has to
admit it, and the writer holds the catalog to that once, when it is
composed, refusing to exist over a catalog that fails it rather than leaving
a row nothing could read back. Every write is
idempotent — a message by `(conversation_id, client_id)`, a turn by its id, a
tool part by its call id, a reasoning part by its item's id — so an event
delivered twice writes one row and a replayed stream changes nothing, and
every message is held to the vocabulary before it lands, through the same
`readStoredUIMessages` a read goes through, so no row can carry a tool the
catalog does not register, an input its schema refuses, or metadata outside
the set; a message the reader would refuse is refused whole and reported,
never cut down to the parts that would pass. Every write runs under a lock on
the conversation row, which no write reaches once it is deleted; the
sequence comes from the row's counter, each allocation landing on the first
position no row holds, so the unique `(conversation_id, seq)` constraint is
the backstop for a writer outside the lock and nothing the writer retries.

Calls an earlier version took left their spoken lines as rows of the
conversation on the voice channel, which a transcript still reads as ordinary
lines.

The store tests run the generated migrations on PGlite in process, so
`check.sh` and CI's test jobs need no service. The `postgres` CI job
("Postgres migrations and store") proves only what PGlite cannot: it runs
`db:migrate` against a fresh Postgres container and then
`apps/web/tests/storage-schema.test.ts` and `drizzle-schema.test.ts` against
what that migrated, so a
statement PGlite accepts and Postgres refuses, or migrations that do not end
at the declared schema, fail there. Every one of those is Postgres 18, the
major production runs: Neon serves 18.x, PGlite 0.5.8 embeds PostgreSQL
18.3, and the CI image is `postgres:18`, so a local `check.sh` is a
reproduction on 18 already. On either dialect an opening of the test
database is a database of that opening's own: a fresh PGlite, or a clone of
the database `APP_STORE_TEST_DATABASE_URL` names, made with
`create database ... template ...` on the cluster's `postgres` maintenance
database and dropped when the file closes it (`@repo/database/testing`, the
one door that reads the variable). Nothing writes to the named database
itself after `db:migrate`, so a statement a test forgets to scope by account
or conversation reaches its own file's rows and no other file's. To run a
store test against a real Postgres by hand, use an 18 of your own whose role
may `create database`, migrated by `db:migrate` alone, because that is the
runner which records what it applied and the tests copy what it recorded:

```sh
DATABASE_URL_UNPOOLED=postgresql://... pnpm --filter @repo/web db:migrate
APP_STORE_TEST_DATABASE_URL=postgresql://... pnpm exec vitest run <file>
```

## Vespin Sync

`src/sync/` is what a wait on the database waits through. A reader opens a
watch on the topics its rows notify (`src/sync/watch.ts`; the topics and the
triggers that send them are `@repo/database/sync`), reads, and waits on the
watch's `next` before each read after; `heldUntil` (`src/http/held-read.ts`)
holds every held read this way. The watch is opened before the first read, so
a write that commits while that read runs still wakes the next look.

`src/sync/hub.ts` is the instance's hub: one `LISTEN` on the sync channel per
function instance, over `DATABASE_URL_UNPOOLED`, since a pooler cannot hold a
`LISTEN`. It is opened with the first watch on topics and closed thirty
seconds after the last. It notifies itself over that same connection every
fifteen seconds, reading the notification queue's usage in the same round
trip, and reconnects where that notification does not come back within
fifteen more; a watch opened on a listener nobody was watching proves it with
the same round trip before it answers. Losing a connection and opening its
replacement each wake every watch, so its reader reads again.

`webServices` always provides the hub. While no listener stands, as while one
reconnects or where the deployment has no `DATABASE_URL_UNPOOLED`, every
`next` waits its caller's own poll, as every held read did before Vespin Sync;
a watch on no topics always does, and a runtime that provides no hub, as a
test may, stands on the clock. The hub's metrics (`app.sync.*`) count
notifications, wakes, fallback wakes, reconnects, and the milliseconds the
listener stood down, and gauge the notification queue's usage; none carries a
topic, an id, or a transaction id.
