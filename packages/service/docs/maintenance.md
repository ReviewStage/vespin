# Maintenance

## The scheduled sweep

`apps/web/server/routes/maintenance/sweep.ts` is what Vercel's scheduler calls:
the root `vercel.json`'s `maintenance-sweep` schedule calls it every minute (`* * * * *`) and
`apps/web/server/function-durations.ts` gives its function group, `maintenance-sweep`,
a 60-second duration (`MAINTENANCE_SWEEP.MAX_DURATION_SECONDS` in
`src/maintenance/maintenance-bounds.ts`). The logic lives in
`src/maintenance/maintenance-sweep.ts`; the route, through
`src/maintenance/maintenance-app.ts`, hands it the deployment's seams. A static
schedule runs only on production unless it is enabled on a Preview branch by hand.

Once a day, at 08:00 UTC, the `workspace-drive-reconcile` schedule calls
`apps/web/server/routes/maintenance/workspace-drives.ts` under the same
`CRON_SECRET`. It only asks: a build of the drive of each workspace that
connects a repository (`src/maintenance/workspace-drive-reconcile-app.ts`),
so a drive whose build was lost, or whose repositories failed to copy, is
brought whole again. A build is a run of the drive's Vercel Workflow
(`apps/web/server/workflows/workspace-drive-build.ts`), at most one a
workspace, whose steps (`src/agents/workspace-drive-build.ts`) prune what the
workspace no longer connects and copy what the drive misses as a detached
command in the build's own sandbox (`src/agents/repository-copies.ts`), each
repository recorded as it lands or fails. That daily job's endpoint is
`src/maintenance/scheduled-call-app.ts` over its own path and job.

Vercel's sandbox sessions are charged to the usage ledger (`usage_charge`)
and sent to Metronome through two Vercel Queues topics, with no cron
(`src/billing/usage-queues.ts`; charged in
`src/billing/sandbox-session-charges.ts`, priced at Vercel's Pro rates for
the session's region in `src/billing/sandbox-session-price.ts`). Vercel
forgets a deleted sandbox's sessions, and a resume deletes the stopped sandbox
it makes again on its own drive, so the Vercel adapter reads a sandbox's ended
sessions just before any delete of it, stopping a running one first, and
hands them to `EndedSessionsOnDelete`, which this runtime answers by charging
them; a read that fails is logged and the delete goes on. For the sandboxes
never deleted, each open of one, an agent's sandbox or a workspace drive's
build, records its `sandbox_owner` row and books a check on the
`sandbox-usage-checks` topic before the sandbox is opened, delayed past its
idle stop; an open whose check the queue did not take is refused. The check's
consumer reads that sandbox's sessions by name, charges those that ended with
their figures in, and books itself again five minutes on while one is still
up or awaits its figures; a sandbox gone has nothing left to read. The ledger
takes an item once by its kind and source id, so the two never double-count,
and a session no `sandbox_owner` row names is logged and passed by. It always
runs, whether or not billing is live.

Every charge, the check's and a delete's, publishes the ledger ids of its
sessions' charges not yet sent to the `usage-sends` topic, whose consumer
sends them to Metronome (`src/billing/usage-sending.ts`, over
`src/billing/metronome.ts`), which rates and invoices them: each workspace is
one Metronome customer, its ingest alias the workspace's id, with one
contract on our rate card from the 1st of the month of its earliest unsent
charge, billed on the 1st with a recurring credit of the included usage. Both
are made the first time a workspace has usage to send and kept in
`workspace_billing`. Each charge is one event whose transaction id is the
charge's id, so Metronome counts one sent twice once, and a charge is stamped
`sent_at` once Metronome took it. A 429, a 5xx, or no answer in time fails
the delivery and the queue delivers it again; Metronome's other refusals are
logged and their charges left unsent. Each check also publishes every charge
of its sandbox still unsent (read by the sandbox's name, which a charge's
figures carry), so a send a delete failed to publish is published again by
the sandbox's next check. The queues are Vercel's on production and on a
Preview, and anywhere else each message is delivered in the process. Unless
`METRONOME_ENABLED` is `true`, and without `METRONOME_API_TOKEN`,
`METRONOME_RATE_CARD_ID`, and `METRONOME_CREDIT_PRODUCT_ID`
(`src/billing/billing-environment.ts`), nothing is sent to Metronome, and the
ledger is written all the same: a check publishes no send, a delete's
delivery is acknowledged with its charges left unsent, and Stripe's webhook refuses a finished Checkout as unavailable
rather than link it. Metronome's webhook
(`apps/web/server/routes/billing/metronome-webhook.ts`,
`src/billing/metronome-webhook-app.ts`) is verified under
`METRONOME_WEBHOOK_SECRET` and logs an invoice Metronome failed to hand to
Stripe as an error; every other event is acknowledged unread.

Billing is on only where `BILLING_LIVE` is `true` (`src/billing/billing-environment.ts`),
and `billing.status` is the one way a client learns it. While it is off,
usage still reaches Metronome where `METRONOME_ENABLED` lets it, which keeps its invoices to itself, and
nothing calls Stripe: `billing.setup` and `billing.portal`
(`src/billing/billing.ts`) refuse, and Stripe's webhook acknowledges every
event unread. While it is on, an owner or admin sets billing up on a Stripe
Checkout page in setup mode, and manages it in Stripe's Customer Portal.
Stripe's webhook (`apps/web/server/routes/billing/stripe-webhook.ts`,
`src/billing/stripe-webhook-app.ts`), verified under `STRIPE_WEBHOOK_SECRET`,
makes the saved card the customer's default, links the workspace's
Metronome customer and contract to Stripe from the start of the current
period, and records the Stripe customer; it keeps a default card after a
Portal change, and sets `workspace_billing.blocked_at` while an invoice is
marked uncollectible, clearing it once one is paid.

The sweep ends what no request will. `MaintenanceSweeps`
(`src/maintenance/maintenance-sweep.ts`) runs its sweeps in turn and
answers what each did; one that fails is logged and answered as failed while
the rest still run, and any failure fails the cron's check-in. In order:

- `turns`: the coding agents' turns past their deadline failed with why
  (`src/agents/coder-host/reconcile.ts`), a sweep's worth of agents at a time.

A turn's row holds the deadline of the state it stands in
(`packages/features/src/turn-deadline.ts`), written by its one writer
(`packages/database/src/models/turn-state.ts`): its pickup while queued, its
progress deadline while it runs, which only its progress pushes on, a Stop's,
and a cap from its start. The sweep is the one reaper; a send or a Stop
reconciles its own agent before it writes, and no read settles a turn.
No sweep retires a local runner left warm past its device's window: the
runner ends itself (`CODER.RUNNER_WARM`), and a host waiting to update retires
its own. Nor does one hand on an agent's queue: every settle of a turn, whichever
path made it, hands the queue on through the store writer's settled-turn
listener (`src/agents/coder-host/settled-turns.ts`).

A one-off scrub takes the workspace's current secret variables out of
transcripts stored before agents' runners scrubbed them
(`src/maintenance/transcript-secret-scrub.ts`), replacing them as the runner
does:

```
CRON_SECRET=<the deployment's own> scripts/scrub-transcript-secrets.sh https://vespin.dev
CRON_SECRET=<the deployment's own> scripts/scrub-transcript-secrets.sh https://vespin.dev --write
```

Without `--write` it only counts, by store and by workspace. With it, it
rewrites the rows it finds and counts nothing; count again before and after.
Each call walks a few of a workspace's conversations at a time and stops after
about 20 seconds, answering 202 with an opaque cursor of counts so far, which
the script sends back until the job answers 200 with the totals. A row whose
match lies outside any string, such as inside a number, is counted but left
alone. It answers counts and value shapes, never a value.

The sweep needs `CRON_SECRET`, which Vercel sends as the bearer on every
scheduled call once it is set in the project. It guards the maintenance
routes alone, this one and the provider-key rewrap asked by hand, so the
scheduler's secret opens nothing else. Without it the route answers 503 and the schedule is
simply off, the same kill switch every other hosted endpoint keeps; a wrong
bearer is 401, compared in constant time, and any method but GET is 405.

## The retention sweep

The root `vercel.json`'s `retention-sweep` schedule calls
`apps/web/server/routes/maintenance/retention.ts` once an hour, under the same
`CRON_SECRET`. `src/maintenance/retention-app.ts` runs its list of sweeps in
turn, and one that fails is logged while the rest still run. A sweep deletes
only where its own environment variable is `true`. Anywhere else it counts what
the run would delete, up to the run's cap, and logs the count. Each batch
(`src/maintenance/retention-batches.ts`) is its own transaction, with a pause
after it; a run ends when nothing is left, or at its cap of rows or its time.

- `sessionEntries` (`SESSION_ENTRY_RETENTION_LIVE`,
  `packages/database/src/models/session-entry-retention.ts`) deletes
  `claude_session_entries` rows 14 days on, at most 200,000 a run: every row of
  an agent archived that long ago, and in an agent last compacted that long ago
  the conversation rows its newest compaction left behind. An agent unarchived
  later resumes by replaying its transcript. A compacted session keeps the
  other rows from before the compaction that a resume still reads: its opening
  row, its entries outside the conversation such as titles, and its subagents'
  transcripts.

The other three (`packages/database/src/models/operational-row-retention.ts`)
delete at most 20,000 rows a run each:

- `runnerLines` (`RUNNER_LINE_RETENTION_LIVE`) deletes the `runner_line` rows of
  agents archived more than 30 days ago.
- `agentSandboxes` (`AGENT_SANDBOX_RETENTION_LIVE`) deletes `agent_sandbox` rows
  that are released and were last used more than 90 days ago. The
  `sandbox_owner` row, which charges are attributed by, stays.
- `automationRuns` (`AUTOMATION_RUN_RETENTION_LIVE`) deletes `automation_run`
  rows settled more than 90 days ago. It keeps each automation's newest run, and
  any run that started an agent that still exists, is named by a task, is the
  origin of other work, or handed an agent words from outside the workspace,
  which `run_on_mac` refuses on.

## The maintenance group

`src/maintenance/maintenance-app.ts` is a route group of one path —
`apps/web/server/routes/maintenance/sweep.ts` mounts `maintenanceApp()` — since
the root `vercel.json` already sends the function only the requests for its own path.
The path is declared with `HttpRouter.add` under `ANY_METHOD` rather than a
method-specific builder, because the handler enforces its own method and
answers its own 405; only a path it does not declare reaches the group's own
wildcard route, `hostedNotFoundRoute`, and the hosted vocabulary's
`not-found`. The handler's own logic, `src/maintenance/maintenance-sweep.ts`,
sits behind a passthrough shaped like the auth group's (`effectPassthrough` in
`src/http/http-effect.ts`): the `HttpServerRequest` becomes the `Request`
the handler takes, and its `Response` is carried back with
`HttpServerResponse.raw`.

The desktop's product events are no route group: `POST /api/events` is the
oRPC procedure in `src/events/events-procedures.ts`, over `src/events/events.ts`,
and its PostHog person read is `src/accounts/account-person.ts`'s
`readAccountPerson`.
