# Agents

## The agent service

Every agent runs on Claude Code or Codex, the harness its model's provider
names, chosen once at its Start and kept on its row
(`src/agents/coder-host/agent-runtime-choice.ts`). An agent is one harness
session over an `agent` conversation
(`packages/database/src/models/agent-store.ts`), and every call on it, a
Start, a message, a Stop, a retune, or a delete's retire, is answered by the
harness the conversation runs on (`sessionsRouter` in
`src/agents/coder-host/runtime-sessions.ts`, over the sessions
`native-agent-sessions.ts` builds from each harness's `HARNESS_ADAPTERS` entry). An agent that ran on eve has
ended for good: every call on it is refused as `agent-retired`, and only a
new agent goes on from its work. Every caller reaches the session for the
account its route resolved, whether a bearer or a browser's session cookie
named it (`routedSessions`), and the harness acts for the agent's starter.

The agent is offered Vespin's own tools on Vespin's MCP server
(`src/agents/workspace-mcp/app.ts`, at `/api/agents/mcp`), which admits the
runner's bearer, minted at each launch and kept on the agent's row only as
its hash (`workspace-mcp/bearer.ts`), and runs each call as the agent's starter
through the shared doors (`src/agents/coder-host/agent-doors.ts`): Claude
Code sees them as `mcp__team__<tool>`, Codex as the `team` server. Its shell,
files, search, and page reads are the harness's own. Among Vespin's tools,
`edit_description` (`src/agents/coder-host/description-edit.ts`) takes notes
(`@repo/features/description-notes`'s `descriptionNotesSchema`)
into the description of the task the call names, the agent's own or any other of
its workspace, through the description's one write (`description-notes.ts`): an open
question the agent met with the assumption it goes on under, a fact it
corrected in the code, a decision it made. The save is journaled on the task's
row and on the revision it went into (`agent_edits`, the last fifty, the agent's id and its notes as
taken) and named from the agent's row at read time, so the window's "Updated
by" line and the "recent edits by agents" every agent on the task
is handed say what the row says now, and a turn may take only so many
notes. Every agent is offered `edit_description`, `show_page`, `look_at_picture`,
and the comment tools, one on no task among them, as an automation's run
starts one: its pages stand on the agent itself, a look names its description by
the picture's address, and every `edit_description` and comment call names its
task, any of its workspace.
Beside them stand
the agent tools (`src/agents/agent-tools.ts`): `list_agents`, every other agent on
any task and by any member, each with its task, narrowed to one task or its
own where asked, archived ones marked; `read_agent`, one agent of the
workspace by its id, with what its branch published, the messages waiting
in its queue by id, and a tail of its transcript, as many entries as asked,
to a bound; `message_agent`, which
sends another agent of the workspace, on any task, a message by its id that
lands in its conversation under the caller's name, opening with the caller's
mention and closing with how to answer it, which the service writes and
leaves out where the receiver cannot message the caller back, such as a
teammate's coding agent that a Chief of Staff messages (the caller's answer then
says so in a `note`; a public Manager messages any member's Chief of Staff back
by its whole id, and still reads nothing of it),
seen in those two transcripts alone, read by a running agent at its next step and
starting a turn of an idle one, and answered `accepted` once its session
takes it, never itself, an archived agent, or one whose starter left the
workspace (`src/agents/coder-host/agent-message.ts`); `start_agent`, which starts
another on its own task, or on another task of its workspace by the
`taskId` that `list_tasks` answers, by the one path every start takes
(`src/agents/coder-host/start.ts`), telling
it which agent started it; `stop_agent`, which stops the turn
under way of an agent of the workspace, never itself or an archived one, by
the Stop button's own path (`src/agents/coder-host/stop.ts`), the agent
staying available and an idle one answered as idle; `update_agent`, which
renames an agent of the workspace, moves it to another model and effort the
catalog takes, pins one on no task for the starter, or switches its MCP
servers, every change asked in one transaction; `archive_agent`, which
archives an agent of the workspace, never itself, on the rule the Archive
agent menu keeps for the agent's starter, a turn still under way stopped
first as the Stop button stops it, recording the archiving agent and its
reason on the archived agent's row (`archived_by`), and `unarchive_agent`,
which brings one back; `read_page`, a page shown on any task
of the workspace by its id and the version named, its number or `newest`, its HTML cut on a line to a bound, which a
mention of a page points the agent at; `list_tasks`, the workspace's
open tasks, and its archived ones too where asked, each with the sidebar
section the agent's starter keeps it in, and those sections; `read_task`
and `create_task` (`src/agents/task-tools.ts`), which read one task of the
workspace with its description and its brief, and
make one for the starter, on the repository named or the agent's own,
confirmed through the workspace's installation, with a brief and a description to
start from and no agent on it, under an id drawn from the call's key
(`src/agents/called-id.ts`), so a call run again makes one, which
`start_agent` then starts on by its id;
`create_section` and `delete_section`
(`src/agents/task-section-tools.ts`), which make and delete the starter's
own sections of the workspace's sidebar by the sidebar's own write
(`PUT /api/task-sections`), a section made under an id drawn from the call's
key, so a call run again makes one; `update_task`, which renames a
task of the workspace, sets or clears its repository (confirmed through the
workspace's installation), pins it for the agent's starter, moves it into
one of the starter's sections or out of them by that same write, or
archives it or brings it back, by the task
menu's own path (`updateTask`, as `src/tasks/tasks-procedures.ts`'s PATCH runs it)
for that starter, never archiving the task the agent works on, stopping no
agent, as the menu's archive stops none, and recording no reason, since a
task's archive keeps only when it stands from; `list_automations`,
`save_automation` (with `create_automation` and `update_automation` still
served as unlisted aliases), `delete_automation`, and
`run_automation`
(`src/agents/automation-tools.ts`), which list the workspace's automations
the starter may read, or read one whole with its newest runs, and make,
change, pause, resume, delete, and run one now for the starter through the
automations routes' own writes (`src/automations/automation-writes.ts`),
under the same checks and access, an automation made under an id drawn from
the call's key, so a call run again makes one, and never with a
webhook trigger, whose secret is shown only in the window that minted it;
a write answers the start of the prompt, as the list does, and a
switched-off connection named by no connection's name is refused; a run now
records a manual firing under a key drawn from the call's and acts on it
through the same guards and start a Run now takes, reaching the new
agent's session as the deployment acting for the starter; and `list_models`, the models and efforts the agent's starter may
start one on and their default, read from the one source a start is checked
against (`accountModelChoices` in `src/agents/coder-host/start.ts`), so a
choice it lists is one `start_agent` takes; and `list_machines`, where a start may run an agent (the cloud and the starter's own Macs and hosts, each with the `runsOn` to pass) and the machines `run_on_mac` and `computer` may reach from the conversation, by the rule they route by (`src/agents/machines-tool.ts`). A list, a read, or a start of an agent, a list of tasks,
`show_page`, and `read_page` answer each thing's mention ready to write, `[@name](link)` under
the workspace's slug (`src/agents/written-mentions.ts`), and the agent's
instructions show it the mention of every kind it names, under its own
task's link, so its replies, Inbox items, and description notes draw them as chips.
A line from another agent hands the agent it reaches no MCP server it
mentions, since an agent's servers are its developer's to switch.
`gh` and `git` run through the shell, authenticated by the GitHub token
written into the agent's home (`src/agents/github-credential.ts`).

A Claude Code agent's worker is the runner's one declared subagent
(`CLAUDE_CODE_WORKER`, in `@repo/agent-runner`): it runs on the agent's own
model, read-only, denied every edit, the Agent tool, and Vespin's MCP server,
and the agent hands it work through Claude Code's Agent tool. A Codex agent
uses Codex's own subagents. Neither opens a conversation of its own in the
store: the agent's transcript keeps the call and its answer, and the tab draws
the call as a subagent's row. An eve agent's workers were recorded as child
conversations under the agent's, which its transcript still reads.

The model and effort are the agent's row's, handed to the harness at each
launch and again ahead of every message, so a change to them is the next
model call's. A cloud agent's credential is settled at the Start as its payer
(`AGENT_PAYER`): the developer's Claude or ChatGPT plan where Settings has
it on for agents, otherwise the account's own API key for the model's
provider, and a Start with neither is refused. Each is opened from its sealed row under
`PROVIDER_KEY_ENCRYPTION_KEYS` and handed to the runner in its launch's
environment, as the runner's bearer is, never in its config or a line it
pulls. A Codex
agent on a ChatGPT plan asks the service for the plan's access token as it
needs one (`src/agents/native-events/runner-token-app.ts`), to sign Codex in
on host-supplied ChatGPT tokens and to answer Codex's refresh after a 401, so
app-server holds the access token, and the sign-in that renews it stays with
the service. A local agent runs on its machine's own Claude Code or Codex login
(`AGENT_PAYER.MAC_SIGN_IN`), so its Start needs no saved credential and its
launch carries none; a turn that login refused fails as
`AGENT_FAILURE.MACHINE_SIGN_IN`, which says to sign in on that machine.
Neither harness runs a
command sandbox of its own, in a sandbox or on a host, so the agent's commands
in a sandbox can read every credential its launch holds: the model's key or
plan token, the runner's bearer, and the GitHub token in its home. Codex's commands inherit neither the bearer nor its credential's
variable (`shell_environment_policy`). The deployment holds one model key of
its own, Vespin's Anthropic key for titles (`TITLE_ANTHROPIC_API_KEY`), and
every title, an agent's, its task's, or an inbox thread's, runs on it, on
Anthropic's small model (Haiku), whether or not the account saved a key
(`src/agents/coder-host/model.ts`'s `deploymentTitleModel`); a deployment
holding none titles each from the first words of its opening's first line,
with no model call, and never falls back to the account's key. The other
calls beside an account's agents run on its own key, through `ownKeyOf`
(`src/agents/coder-host/account-keys.ts`), the provider they prefer first and
the other where it saved only that, and never on Vespin's but for a
Preview's stand-in, for a Vespin admin, where no key of the account's opens: a pull request's
chapters on the key of the member who asks for them, whatever the agent
runs on: Haiku at Anthropic on their Anthropic key, or OpenAI's `gpt-6-luna`
at OpenAI where they saved only an OpenAI key; and a Continue's or Fork's
replay summary on the new agent's own model, or the other provider's balanced
model. An account that saved no API key, as one on a plan alone, has its
replays carried without a summary.

The sandbox is one Vercel Sandbox per agent
(`src/agents/machine/sandbox-machine.ts`), booted from the agents' base
snapshot and kept alive while the runner reports. The base snapshot is a
blank sandbox that `apps/web/agent-image/provision.sh` provisioned (Node, git,
pnpm, Python, Playwright's Chromium, Claude Code, Codex, `gh`, and the `agent`
user), then snapshotted; `src/agents/base-snapshots.ts` builds it on a queue
for the active provider alone, keyed in Postgres's `base_snapshot` by the
provider, the hash of the files `provision.sh` installs (never the runner,
which every launch uploads), and the size. While a new hash builds, launches
boot from the provider's newest ready one; only a provider with none ready
waits for its first. A Preview boots from production's ready one of the same
hash and size, read from its database's copy of `base_snapshot`, and may only
restore it; where it is gone the Preview builds its own. A turn whose first
build outlasts one open's wait is delivered again for
`TURN_DELIVERY.IMAGE_RETRIES_FOR`. A launch that finds its snapshot expired
marks it so and asks for it to be built again. The runner starts as the `agent` user
(`asUser`), whose environment the SDK writes on `sudo`'s
command line, so the credentials in it are readable there by any process in
the sandbox while it runs. As it opens, the agent's repository is
checked out at its default branch, from the workspace's snapshot of the
repository where one stands or by a whole clone through `repository-shell.ts`
(`cloneRepository`), whose command alone carries the token as a git header held
to that repository, on a token
`repositoryWriteToken` mints for that one repository with contents and pull
requests write, plus checks, statuses, and Actions read where the
installation has granted the App those (`CI_READ_PERMISSIONS`; a mint naming
a permission the installation never granted fails whole, so they are asked
only where granted). The token is minted again at each launch and each
message to a running runner, and `gh` is signed in with it from a file
that the sign-in deletes (`src/agents/github-credential.ts`,
`src/agents/sandbox-github-setup.ts`). Git asks for it through git's own
credential helper protocol: `~/.gitconfig` names, for `https://github.com`
alone, git's in-memory `cache` helper and then
`~/.config/vespin/git-credential`, which posts git's ask to
`/api/agents/git-credential` (`src/agents/sandbox-git-credential-app.ts`)
with a box token, a signed claim of the session, the sandbox's name, and its
running boot (`src/agents/sandbox-git-credential-token.ts`, keyed from
`BETTER_AUTH_SECRET`). The route answers only where that session's recorded
sandbox is that name and is up on that same boot, and mints the agent's token
afresh; it signs `gh` in again with each answer. So a turn past the token's
hour still pushes, since git asks again once GitHub refuses the cached one;
`gh` alone is renewed only when git asks or a message lands. A member's own
token answers only for the repository's own path. Before an end-of-turn
snapshot every credential file is deleted from both homes, `gh` signed out,
and the port proxy's bearer removed (`src/agents/sandbox-credentials.ts`), so
a snapshot and a fork of it hold none; the next launch writes them afresh.
Nothing of it is kept in the store. Who the
agent writes as is settled once, as its first session starts, and kept on its
row (`coder-host/checkout.ts`, `AGENT_AUTHOR`). It writes as its requester:
the member its first origin with one names (`@repo/database/models/origins`),
the member who wrote the line a Manager started it from, inherited by its
workers, else the agent's owner. An agent writes as its requester where their
GitHub sign-in may push to the repository and their Commit author choice
(`@repo/settings`'s `COMMIT_AUTHOR`) has them author, its commits authored as
their GitHub account and ending on a `Co-authored-by` trailer naming the App's
bot where the choice credits it; an automation's agent, and one whose
requester chose the bot, has no GitHub sign-in, or may not push, writes as the
App's bot, its commits ending on a trailer naming the requester's GitHub
account where they chose the bot with themselves credited. Every other member
among its origins' requesters is credited in a `Co-authored-by` trailer of
their own, unless their choice is the bot alone. Whether a trailer is written is read as each session starts. The
agent opens its pull request with `open_pull_request`
(`coder-host/pull-request.ts`), which the service runs with the requester's
own GitHub App token where the agent writes as them, in one
`POST /repos/{owner}/{name}/pulls` on the agent's repository, and with the
App's token otherwise; where GitHub refuses the requester's token the App
opens it in their place and the row records why. No developer's GitHub App token is written into the sandbox, because the sandbox is the
workspace's: any member may steer the agent or open a terminal in it. The
session's instructions say whether the CI read was granted
(`repositoryCiReadable`): where it was, the agent watches its pull request's
checks with `gh pr checks` and fixes what fails for at most
`CODER.CI_FIX_ROUNDS` rounds; where it was not, it says CI was not watched.

The runner (`@repo/agent-runner`) runs in the sandbox as an unprivileged
user and drives Claude Code through its Agent SDK or Codex through its app
server. It posts numbered batches of the harness's events to
`/api/agents/runner-events` (`src/agents/native-events/runner-events-app.ts`),
which reads them into the store through the store writer under the
conversation's lock, so an agent's turns land as `turns` rows naming its model
and effort and its `messages` rows as `UIMessage`s, and a batch posted again
writes nothing twice; and it takes the developer's lines from
`/api/agents/runner-lines` (`runner-lines-app.ts`), a held read woken through
Sync. The sandbox stops as soon as its turn
ends unless an open chat, a Terminal, the browser, a shared port, or a
repository copy holds it (`AGENT_SANDBOX_BEAT_KIND` and the terminal rows)
(`sandboxStoppedIfUnheld` in `src/agents/coder-host/runner-sessions.ts`);
the provider's timeout, five minutes past the last touch
(`@repo/sandbox`'s `SANDBOX_LEASE_TTL`), is only the backstop should that
stop miss. The instructions (`src/agents/coder-host/instructions.ts`, worded for the
harness and handed to it at every launch) tell the agent to read `AGENTS.md`
and `CLAUDE.md` first, reread the code the description names and say where it no
longer fits, run the repository's checks, work on an `agent/<slug>` branch and
never push the default branch, and decide on a pull request and its draft
state itself; the description is the session's first message, or for an agent started
on a developer's prompt, the prompt is, the agent is never handed the description,
and the instructions are worded for a prompt in the description's place. The service
needs `PROVIDER_KEY_ENCRYPTION_KEYS`, under which each account's own keys are
sealed, `DATABASE_URL`, the GitHub App's variables, and the Vercel Sandbox
credentials, and names agents by a model only where it holds
`TITLE_ANTHROPIC_API_KEY`.

## The agent routes

The desktop starts, lists, reads, messages, re-models, and stops a task's
agents through procedures of the hosted oRPC router:
`src/agents/agents-procedures.ts`, `src/agents/messages-procedures.ts`, and
`src/agents/agent-pull-request-procedures.ts`, on the paths
`@repo/features/contract`'s `agents.ts`, `messages.ts`, and
`agent-pull-requests.ts` declare. `src/agents/agents-app.ts` serves only
what an agent's window reads as bytes: a picture a tool answered the agent
or one of its workers, a file of a message queued for it, an inbox item's
attachment, and an image its pull request's overview names. An agent
belongs to its task's workspace: every route reads it through the task's
membership gate (`agent-store.ts`), so any member lists, reads,
messages, renames, re-models, and stops an agent a teammate started, while
its conversation stays its starter's, the row's `userId`, under which its
turns and lines are read and written, and its Start's retry key stays the
starter's own; `packages/features/src/agent-wire.ts`
declares every request and answer, and `service-paths.ts` the addresses.
`POST /api/tasks/{id}/agents` takes `{ idempotencyKey, model?, effort?, task? }`:
both of the choice or neither, the account's default (`/api/account/preferences`)
where neither, checked against the catalog with `acceptedModelChoice`, which
also refuses a stored default that has since left the catalog. On a task
with no repository the agent works in none, with no checkout and nothing
asked of GitHub; it refuses a task whose repository the installation of
the task's workspace no longer reaches, read at the start rather than when
the task named it (`repository-not-reachable`, 403;
`src/github/workspace-repository.ts`), snapshots the
task's description as the Markdown Copy puts on the clipboard
(`@repo/features/description-markdown`); then
makes the agent and its conversation
(`createAgent`), and opens the agent's session on its harness under the
developer's own bearer with the snapshot as the first message of a typed
turn. A Start
naming a prompt (`task`), the developer's own words bounded as a message is, opens the
session with the prompt as that first message instead: the agent is never
handed the description, its row keeps the prompt and no snapshot, and it still works
in the task's repository under the same checks; a session that
did not open discards the agent again (`discardAgent`) and answers
`unavailable`, so a retry starts afresh. A retry under the same key answers
the agent the first Start made, 200 rather than 201, and opens nothing. A
model a Start names runs that agent alone: only Settings' write
(`PUT /api/account/preferences`) changes the account's default.

Every Start, a fresh one, one from another agent (`POST /api/agents/{id}/agents`,
a continue or a fork), the agent a task's start names, and `start_agent`,
takes an optional `runsOn`, `{ machine: "vercel" }` for the cloud or
`{ machine: "device", deviceId }` for one of the starter's own devices, and
its agent runs there (`machineOfStart` in `src/agents/coder-host/start.ts`).
One that names none runs where the agent it is started from runs, for a
continue or a fork; else where the starter's newest agent on the task runs,
never a teammate's, since a device is one member's; else where the starter
last named a place (`account_preference.runs_on_*`,
`packages/database/src/models/runs-on-pick.ts`); else in the cloud. A task
holds no place of its own. An automation's run reads neither of its owner's
own and runs in the cloud, since no member chose for it and a Mac its owner
last picked may be asleep when it fires. A device, named or defaulted, must
be the starter's, registered, not removed, and there lately, or the Start is
refused by name and makes no agent; nothing falls back to the cloud on its
own. A place a Start names is kept as the starter's last pick once its agent
is made, which is what a later Start naming none runs at.

Released desktops still send a `runsOn` on a task's create and change. On a
create it runs the agent the create starts where that agent names none, and
with no agent it is kept as the starter's last pick, where it is the cloud or
one of their own devices; on a change it is read and changes nothing. A
task's summary still answers `runsOn` for them, read from the task's newest
agent, any member's, absent for the cloud or a task with none. The task's own
`machine` and `device_id` columns are no longer read or written, and a later
migration drops them.

`GET /api/tasks/{id}/agents` answers each agent's id, model, effort, start
instant, status, `brief` (`plan` or `task`, what it was handed first, so its
tab draws a description as the description's card and a prompt as the developer's message),
and `turnId`, the newest turn the status is read from
(null before the first), so a reader keying an agent's run by agent and
turn sees the run a message opens as its own (`src/agents/coder-host/status.ts`):
`starting` before one, `running`, `completed`, `failed`, or `cancelled`,
with a running turn carrying a Stop stamp reading as canceled already, an
agent still without a turn row five minutes after its Start
(`CODER.STARTING_GRACE`) reading as failed rather than starting forever.
A message of the developer's is written with the turn it awaits, queued
for its runner (`packages/database/src/models/turn-state.ts`), so the
newest turn alone says where the agent stands.
`GET /api/agents/{id}/messages?after=<seq>:<revision>` answers the
conversation's rows past the cursor as `UIMessage`s, the cursor to read on
from, the agent's status as the page was read, and, where that status is
`failed`, `failureReason` as one of the wire's fixed words (`model`,
`sandbox`, `github`, `abandoned`, `other`), mapped by
`src/agents/coder-host/status.ts`'s `agentFailureOf` from the turn row's failure
word and the host's own refusal sentences in its detail, so nothing a
harness or a provider said reaches the desktop
(`src/agents/coder-host/transcript.ts`): a row is new past a cursor when its sequence
is higher or it was amended in place at a later journal revision, which is
how a turn's journal is heard again as it grows; a read with nothing new is
held open while the agent is starting or its newest turn runs, looked at
every half second and let go at twenty seconds, so the desktop's loop of
held reads ends on the page whose status says the agent ended and a tab on
a starting agent costs one held read per hold; an agent that has ended
answers at once.
`POST /api/agents/{id}/messages` takes `{ text, clientKey }`, the words
trimmed and at most `AGENT_BOUNDS.MAX_MESSAGE_CHARS` long
(`message-too-long`, 400, past that) and the client's own key for the send,
at most `MAX_KEY_CHARS` long. The message is queued for the agent's runner
(`src/agents/coder-host/runner-sessions.ts`): a running harness takes it into
the agent's turn, running it once the model turn under way ends, and an idle
agent's runner is launched again on the harness's own session and opens a new
turn on it. The route first reads whether a line already stands under the
key (`sentLineStands`, by the `messages` row's `client_id`, which is
`sentLineId(clientKey)`), and answers the agent as it stands with nothing
sent again where one does, which is what makes a send repeated after a lost
answer safe; then confirms the task's workspace still reaches the repository
(`repository-not-reachable`, as a Start does),
writes the words as a user row with no turn yet together with the
conversation's dispatch claim, in one short transaction under its row lock
(`writeAwaitingLine`, which reads the key again under that lock so two sends
racing under one key send once; `dispatch-claim.ts`), hands them to the
agent's session under the developer's own bearer with no transaction
open, and in a second short transaction releases the claim and withdraws the
row where the session did not take them, so no write of the conversation
waits on the hand-over. The transcript shows the line at once, and the turn
that takes it finds the row standing, since it was written before the runner
heard it; the runner's receipt of the line takes the oldest turnless row with
those words into the turn in place, bumping its revision (`takeAwaitingLine`),
rather than writing it again. An agent whose session has not claimed the
conversation, or whose session is still coming up past the client's
twenty-second loop, is `agent-not-ready` (409, tried again); a session that
has ended for good, as every agent that ran on eve has, is `agent-retired`
(409); any other answer is `unavailable`, and none of them leaves a row
behind. A send meeting another hand-over's claim asks
for it again a moment apart for five seconds at most, holding nothing
meanwhile: a hand-over another send holds longer is `unavailable` too, with
the session told nothing, and a wait of a second or more is logged by the
conversation's id. A claim whose holder died expires a minute on, and the
next send takes it over without handing on what the dead one handed. The
client asks under a deadline (`HOSTED_DEADLINE.STEER`, 45 seconds) that
outlasts that wait, so a send that lands slowly is not shown as unanswered.
`GET /api/agents/{id}/subagents/{callId}/messages?after=` reads the
transcript of a worker an eve agent delegated to the same way, under the
agent and the id of the `delegate` call that started it, which the call's tool part carries as `toolCallId`:
the child conversation is `childConversationId` of the two, and only a
delegation recorded under an agent the account reaches answers, so an agent
of a workspace the account is not in, or a call that made no delegation, is
`not-found`.
`PATCH /api/agents/{id}` takes `{ model, effort }`, checked against the
catalog exactly as a Start checks its own, and writes the choice on the
agent's row (`updateAgentChoice`), answering the agent's summary with
it; the runner is handed the choice at once where it runs, and ahead of the
agent's next message otherwise (`retune`), so a change mid-turn is the next
model call's and an idle agent's next turn takes it. It
refuses an agent of a workspace the account is not in as not found and a model or effort the
catalog does not offer as `invalid-request`, and leaves the account's
default as it was. The same PATCH taking `{ pinned }` pins the agent, on a
task or on none, for the asking member alone, or unpins it (`pinAgent`),
gated as the member's read of the agent is (`agentVisibleTo`), its task's
reach among it, so an agent they cannot see is neither pinned nor unpinned:
a pin is the account's own row of `agent_pin`, as a task's is of
`plan_pin`, kept from the first pin's instant and gone with the agent or the
account, and the task list's live follow carries the reader's pins of agents
on a task as `taskAgentPins`.
`POST /api/agents/{id}/stop` is the harness's cancel of the turn under way, a
stop line the runner hands on as an interrupt, then the row's stamp; a turn
still running `CODER.STOP_CONFIRM` later has its runner ended and is settled
canceled, and anything the agent pushed stays.
`GET /api/agents/{id}/pull-request` answers what the agent published
(`src/agents/coder-host/published.ts`): the repository, the branch it pushed, and the
pull request from it with its state (`open`, `draft`, `merged`, `closed`),
its checks as one word (`pending`, `passing`, `failing`, `none`), and its
additions, deletions, and changed files; null for a branch or a pull
request it has not. The agent pushes through `git` and `gh` in its shell
and opens its pull request with `open_pull_request`, which writes the branch
it was opened from on the agent's row (`agent.branch`,
`src/agents/coder-host/pull-request.ts`'s `recordOpened`) and reads the pull
request back onto the row at once. A row with no branch published nothing, and
GitHub is not asked; a row still on the repository's default branch, as
an agent that only read leaves it, published nothing either. GitHub then says what stands, once the
installation of the task's workspace is confirmed to reach the repository as
a Start confirms it (`repository-not-reachable`, 403, otherwise), on a token
the App mints for that repository with pull requests read
(`src/github/pull-requests.ts`): the newest pull
request from the branch, else whether the branch was pushed at all, with
the head's check runs and commit statuses read together for the one word,
and a head whose checks the App may not read reading as `none` with a
warning rather than failing the answer. Every answer read is written on the
agent's row (`agent.published`, the pull request or null), which is
what the task list's `agents` reads. The answer is kept
per agent for `CODER.PUBLISHED_TTL` (thirty seconds) in an Effect `Cache`
built once with the routes, under a key that says whether the agent had
ended, so the first read after a turn ends is fresh rather than the running
turn's kept answer; a failed read is kept for no time. A tab reading beside
every held page thus asks GitHub a few times a minute at most.
`GET /api/agents/{id}/changes` answers the agent's changes for its Changes
tab: the files of the pull request that kept answer names, with its page,
read from GitHub's `pulls/{n}/files` afresh on each ask on that same token
(`src/github/pull-requests.ts`), a hundred to a page up to
`CHANGES_BOUNDS.MAX_FILES`, each with its path, the path it moved from,
what became of it, its lines added and removed, and its patch; a file
GitHub sends no patch for, or whose patch runs past
`CHANGES_BOUNDS.MAX_PATCH_CHARS`, says `binary` or `too-large` instead of
reading as unchanged, a file only moved carries an empty patch, and a
list cut at the bound says so. An agent with no pull request yet answers
a null one. The agent's sandbox is no source: nothing outside its session
reaches it and its diff is not kept in the store.
`src/agents/agents-app*.test.ts` (with `src/testing/agents-app-support.ts`) answer the routes over a fake of the
agents' sessions, a scripted GitHub, a fixed catalog, and PGlite;
`src/agents/coder-host/checkout.test.ts` holds the checkout over the sandbox
double, reading every run for the token and never finding it.
