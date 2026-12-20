# Automations

An automation is an account's saved agent Start in one of its workspaces,
on no task, fired by a trigger. The account, the workspace
(`organization_id`), its `scope` (`personal`, the default, or `workspace`,
which every member reads and runs), its `repositories` (the first is where
a run's agent starts), the trigger, the action, and the guards are an
`automation` row
(`packages/database/src/schemas/automation.ts`), the trigger, the action,
and the guards as `@repo/features/automation-wire`'s own JSON; every
firing is an `automation_run` row, kept whatever came of it, under a
dedupe key unique per automation, so the same firing claimed twice is one
run. The store is `packages/database/src/models/automation-store.ts`: every
statement an account makes names the automation and is gated on the
account's membership of its workspace (`allowedTo`), as its scope and the
account's role there allow, so an account that leaves keeps its automations
there, unread, and their runs fail as they fire.

A schedule is five-field cron read in an IANA zone
(`@repo/features/automation-schedule`), so nine o'clock stays nine o'clock
in that zone across a daylight-saving change; one that would fire more
often than every fifteen minutes is refused. On production each scheduled
automation is one Vercel schedule (`src/automations/automation-cadence.ts`),
named by the automation's id in its workspace's namespace, on its own cron
and zone, kept as the automation is saved, paused, and deleted; it
publishes to the `automation-runs` queue topic, as a webhook's call, a
GitHub delivery, and a Sentry event publish their firings. The queue's
consumer (`src/automations/automation-run-consumer.ts`) records each firing
under its dedupe key, a schedule's `executionId` among them, so a firing
delivered twice is one run, writes a schedule's next instant to
`next_run_at` for the list to show, and acts on the run while it is still
queued; a delivery that throws is left unacknowledged and the queue delivers
it again. Off production nothing is scheduled or published, and a firing is
recorded queued for nothing to start, since a Preview's database is a branch
of production's.

A queued run is acted on by `src/automations/automation-runs.ts`, one
automation's runs decided one after another under its row lock, so each
run's guards read what the one before settled.
Its guards come first: a run whose automation was paused after it was
queued is skipped as `paused` (the owner's own "Run now" still runs), and
a run past the daily cap (runs started in the last twenty-four
hours) or past the concurrency guard (agents its runs started still
starting or running, read as each agent's tab reads it) is skipped, never
queued. Then it is a Start with a prompt, on the one path a Start takes
(`src/agents/coder-host/start.ts`): the owner's membership of the workspace,
the automation's repository and the reach of it through the workspace's
installation, and the model are checked as for the developer's own
Start, the agent runs as the owner on the owner's keys, and its session is
reached through `routedSessions` acting for the owner, never on a
caller's bearer, as an agent's own `start_agent` reaches one. The prompt is the
automation's own prompt with a closing line naming the automation and why it
fired. The run's id is the Start's key, so a run two deliveries both act on
starts one agent, and a named model does not become the account's default.
The MCP servers the action switches off (`disabledServers`) are switched off
for the run's new agent, as a Start's draft switches them off; every other
server the owner connected is handed to it. A server mentioned in the
automation's own prompt is handed to the run's first turn whatever its
switch says, as a Start's prompt hands it, and a run sent to the same agent
hands its next turn the same; a server mentioned in a webhook's body or a
GitHub event's title, words an outsider wrote, is handed to none.
A refused start is a failed run with one fixed word
(`AUTOMATION_RUN_REASON`), and nothing pauses an automation for failing:
the next firing tries again. The newest failed run of each of the owner's
automations in the last week rides the account's inbox read
(`GET /api/inbox`'s `failedRuns`, `src/agents/coder-host/inbox-page.ts`)
and moves its cursor, so the owner's desktop announces it as it fails and
marks Automations until that automation is opened; it is no inbox item. A
row an older build paused for its failures stands turned off, its reason's
column read no longer (and dropped by the release after), and the answer's
`pausedReason` is always null, kept for the desktops that read it. The agent's
questions reach the Inbox and its end the finished-agent notification as
any agent's do.

The guards are read, and the run claimed, under the automation's row lock
(`withAutomationLocked`), so two acts on one automation's runs, a sweep and
a "Run now" in another function among them, never both read room for one
more agent: a claimed run stands started with no agent yet, which the next
act's concurrency counts, and takes its agent once the start answers, or
fails with the start's refusal. A claim left without its agent for ten
minutes, its function gone, is settled by the sweep as the agent its key
made where one stands, and failed as `unavailable` where none does.

The routes are procedures of the hosted oRPC router
(`src/automations/automations-procedures.ts`), under the account bearer, every
row gated by the store on the account's membership of the automation's
workspace and what its scope lets the account do there, so another
account's personal automation, or one in a workspace the account left, is
`not-found`:

- `GET /api/automations` answers the automations the account may read
  newest first, or one workspace's under `?workspaceId=`, each with its
  newest run, and `[]` under `?taskId=`, kept for the released desktops
  that still send it;
  `POST /api/automations` makes one (`201`) in the workspace its
  `workspaceId` names, on its `repositories`, each reached through the
  workspace's installation (`standingOf`). A schedule that does not
  read (five-field cron, a known zone, no more often than every fifteen
  minutes), a model the catalog does not offer the account, a key the
  frame does not name, a `taskId`, no workspace or no repositories, or the
  `workspace` scope in the account's personal workspace is
  `invalid-request`, a workspace the account is not in is `not-found`, and
  a GitHub trigger with no repository is `no-repository`
  (`checkTriggerRepositories`). A webhook trigger's secret is minted here, answered
  once as `webhookSecret`, and kept only as its SHA-256.
- `GET`, `PATCH`, and `DELETE /api/automations/{id}` read, change, and
  delete one. A resume, or a new trigger, computes a schedule's next due
  instant afresh, a pause clears it, and a resume clears any reason an
  older build paused it for. `{ webhookSecretHash }` replaces a webhook
  trigger's secret with one the caller minted, by its SHA-256, so the
  caller holds the new secret before the one before stops admitting calls
  and the service never sees it; it is `invalid-request` for any other
  trigger.
- `POST /api/automations/{id}/run` takes `{ idempotencyKey }`, records a
  manual firing under it, and acts on it at once through the same guards
  and start a scheduled run takes, reaching the agent's session as the
  developer under the request's own bearer; `201` with the run, or `200` with the run the same
  key made before, starting nothing again.
- `GET /api/automations/{id}/runs` answers its runs newest first, fifty at
  most, each with its agent's title and status as the agent's tab reads
  them; with `?before=` naming one of them, the page fired before it.
- `GET /api/automation-workspace-runs?workspaceId=&before=` answers the page
  of a workspace's runs, of every automation the account reads there, fired
  before the run `before` names, a hundred at most, newest first, each with
  its automation's id and name: the page below the newest the live read
  follows, which a Runs tab reads as it scrolls. A cursor naming no run the
  account reads in the workspace answers none.

A webhook trigger's address is `POST /api/automations/{id}/webhook`
(`src/automations/automation-webhook-app.ts`), called by whatever the
developer hands it to under the trigger's own secret rather than an account
bearer: the `Authorization: Bearer` value, never the address, whose query a
platform's request log keeps, hashed and compared in constant time against
the SHA-256 the row keeps. An id that names no webhook automation, one whose
owner left its workspace, and a secret that does not hold are all
`invalid-token`, so the address says nothing of what stands behind it. A
paused automation answers `200 { queued: 0 }` before its body is read, so a
sender does not retry;
otherwise the call is `202 { queued }`, the run recorded under the SHA-256 of
the caller's `Idempotency-Key` where it sends one. The body, UTF-8, at most
64 KiB, and holding no NUL, is kept on the run's `payload`, read only by the act that starts the
run, and handed to the agent fenced as the caller's own text, its angle
brackets spelled as entities, cut with a note where it would push the prompt
past its bound. The body reaches the run's agent task, transcript, and traces
by the carve-out in root `AGENTS.md`; nothing of it or the secret is logged.

`@repo/features/automation-wire` declares every body and `service-paths.ts`
the addresses, `@repo/features/contract`'s `automations.ts` the procedures;
`src/automations/automations-procedures.test.ts` holds the routes over a fake
of the agents' sessions, a scripted GitHub, a fixed catalog, and PGlite.

A GitHub trigger fires on the Vespin App's own webhook
(`src/github/github-webhook-app.ts`, through `src/automations/automation-github.ts`): a
pull request opened or labeled, a pull request ready for review opened,
reopened, marked ready, or pushed to (`pull-request-updated`; a draft fires
nothing until it is marked ready, and an opened pull request is both this and
`pull-request-opened`), a pull request merged (`pull-request-merged`: a
`pull_request` delivery closed with `merged` true), an issue opened or
labeled, a check suite that completed as `failure` or `timed_out`, a push to
a branch, and a release published (`release-published`, which the App must
subscribe to `release` deliveries for), each in any of
the automation's repositories (matched the way GitHub folds a name's case),
of an owner still a member of
the automation's workspace, filtered by the trigger's labels (the label just applied, or
any label of what was opened) and branches (a pull request's base, a check
suite's or a push's branch), and a release by its tags, exactly as named.
Only the repository, the number, title, and
address of the issue or pull request, the branch, a release's tag, name, and
address, and a failed check's commit by its address are read; never a body. The run's agent starts in the
repository the event named, as the automation spells it among its
repositories; a run whose automation no longer lists that repository by the
time the sweep acts on it is skipped as `repository-changed`. A run is queued under the delivery's `X-GitHub-Delivery`, which a
redelivery carries again, so each automation records one run per
delivery, and the sweep starts its agent within the minute rather than
inside GitHub's ten seconds. Each event is read with who sent it: Vespin's
agents where the sender is the App's own bot (`<slug>[bot]`), another bot,
or a person; and, for a pull request, its moment (opened or reopened, marked
ready, pushed to), whether it is a draft, and whether it comes from a fork
(its head in another repository, or in none); and, for a release, whether it
is a prerelease. A merged pull request is read by whose pull request it is,
by the same rules, never by who merged it, which is most often the merge
queue's bot. The trigger's settings choose
among them (`senders`, `moments`, `drafts`, `forks`, `prereleases` in
`@repo/features/automation-wire`): people's events alone, every moment, and
no draft, fork, or prerelease where it names none. A failed check on an agent's
branch (`agent/`) fires nothing whatever the settings say,
since that is where an agent works and already watches its checks.
The agent is handed the event by number, address, and branch, its title
fenced as the event's own text to read as data, its angle brackets spelled
as entities so it cannot close the fence, and reads the rest with `gh`. The App must subscribe to the Issues, Push, and Release events beside the pull
request and check events it already reads, a setting of the App on GitHub
rather than of this repository; until it does, those triggers never
fire.
