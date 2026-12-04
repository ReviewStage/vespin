/**
 * automations-fixture.ts -- the synthetic automations a fixture run's Automations profiles open, and the follows their pages hold in place of the service's.
 *
 * Under an Automations profile (`RUN_PROFILE.AUTOMATIONS*`) the account
 * signed in (`settings-fixture.ts`) holds three automations in the listed
 * workspace, one on a schedule, one on its pull requests, and one called by
 * a webhook, each with a history of runs, the webhook's newest run failed,
 * and two one-time automations that ran, which stand under Finished, the
 * workspace's smoke test and the account's own DNS check. The window opens on their list, on the first one's editor, or on
 * the failed one's with that run marked. The sweep and the reviews hand
 * every run to one of the workspace's two Managers, which the list carries
 * as the live task list would, Managers turned on for the workspace. Each read their pages hold is
 * laid here on main's document (`use-app-state.ts`), the list and the runs
 * as they stand, as the host lays them; nothing moves after. Every name,
 * repository, and prompt here is invented; nothing is read from an account.
 */

import {
  AGENT_KIND,
  AGENT_RUNTIME,
  AGENT_STATUS,
  type ListedAgent,
} from "@repo/features/agent-wire";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_FIRING,
  AUTOMATION_RUN_REASON,
  AUTOMATION_RUN_STATUS,
  AUTOMATION_SCOPE,
  AUTOMATION_TARGET,
  AUTOMATION_TRIGGER,
  type AutomationRunSummary,
  type AutomationSummary,
  type AutomationWorkspaceRun,
  GITHUB_TRIGGER_EVENT,
} from "@repo/features/automation-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_COLOR,
  type ManagerFace,
} from "@repo/features/manager-face";
import type { ListedTasksView } from "@repo/features/tasks-view";
import { type AppAutomationReads, type AppStateSnapshot, RUN_PROFILE } from "@repo/host/app-state";
import { EXPERIMENT } from "@repo/settings";
import { AUTOMATIONS_PAGE, type AutomationsPlace } from "./automations-place.js";

/** When the fixture stands, from which every instant here is counted: a fixed one, never the clock. */
const NOW = Date.parse("2026-10-24T09:00:00Z");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The account signed in, as `settings-fixture.ts` names it, which created two of the three. */
const ACCOUNT_ID = "user-ada";

function uuid(series: string, n: number): string {
  return `${series}-${String(n).padStart(12, "0")}`;
}

const AUTOMATION_ID = {
  SWEEP: uuid("3f0e6f5c-7d1a-4f6e-9a55", 1),
  REVIEW: uuid("3f0e6f5c-7d1a-4f6e-9a55", 2),
  DEPLOY: uuid("3f0e6f5c-7d1a-4f6e-9a55", 3),
  SMOKE: uuid("3f0e6f5c-7d1a-4f6e-9a55", 4),
  CUTOVER: uuid("3f0e6f5c-7d1a-4f6e-9a55", 5),
} as const;

/** A one-time schedule `agoDays` before the fixture stands, on the hour, as it is spelled in UTC and as its run was due. */
function onceAgo(agoDays: number) {
  const dueAt = Math.floor((NOW - agoDays * DAY) / HOUR) * HOUR;

  return { at: new Date(dueAt).toISOString().slice(0, 16), dueAt };
}

/** When the two one-time automations ran: the launch's smoke test four days back, the DNS cutover's check nine. */
const SMOKE_ONCE = onceAgo(4);
const CUTOVER_ONCE = onceAgo(9);

/** The workspace's two Managers, whose ids the automations aimed at them name. */
const MANAGER_ID = {
  RELEASE: uuid("6b1f0c2d-4e3a-4b5c-9d6e", 1),
  REVIEW: uuid("6b1f0c2d-4e3a-4b5c-9d6e", 2),
} as const;

/** A Manager of `workspaceId`, started `agoDays` before the fixture stands, its face picked as the service picks one. */
function manager(
  id: string,
  title: string,
  face: ManagerFace,
  workspaceId: string,
  agoDays: number,
): ListedAgent {
  return {
    id,
    taskId: null,
    workspaceId,
    kind: AGENT_KIND.MANAGER,
    face,
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    title,
    createdAt: NOW - agoDays * DAY,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
    runStartedAt: NOW - agoDays * DAY,
    startedBy: { userId: ACCOUNT_ID, name: "Dean Stratakos" },
    runtime: AGENT_RUNTIME.CLAUDE_CODE,
    repository: "acme/relay",
    settledAt: NOW - agoDays * DAY,
  };
}

/** One run, fired `agoHours` before the fixture stands and settled a few minutes after. */
function run(
  n: number,
  agoHours: number,
  firing: AutomationRunSummary["firing"],
  patch: Partial<AutomationRunSummary> = {},
): AutomationRunSummary {
  const firedAt = NOW - agoHours * HOUR;

  return {
    id: uuid("1c2d3e4f-5a6b-4c7d-8e9f", n),
    firing,
    status: AUTOMATION_RUN_STATUS.STARTED,
    reason: null,
    agent: {
      id: uuid("8c1a6a4f-3d2e-4d8b-8b66", n),
      title: null,
      status: AGENT_STATUS.COMPLETED,
    },
    firedAt,
    settledAt: firedAt + 4 * MINUTE,
    ...patch,
  };
}

const SCHEDULED = (agoHours: number) => ({
  kind: AUTOMATION_FIRING.SCHEDULE,
  dueAt: NOW - agoHours * HOUR,
});

/** The sweep's runs, every weeknight, the newest still at work. */
const SWEEP_RUNS: readonly AutomationRunSummary[] = [
  run(1, 7, SCHEDULED(7), {
    agent: {
      id: uuid("8c1a6a4f-3d2e-4d8b-8b66", 1),
      title: "Fix the flaky invite expiry test",
      status: AGENT_STATUS.RUNNING,
    },
    settledAt: NOW - 7 * HOUR + MINUTE,
  }),
  run(2, 31, SCHEDULED(31), {
    agent: {
      id: uuid("8c1a6a4f-3d2e-4d8b-8b66", 2),
      title: "Quarantine the billing export timeout",
      status: AGENT_STATUS.COMPLETED,
    },
  }),
  run(3, 55, SCHEDULED(55), {
    status: AUTOMATION_RUN_STATUS.SKIPPED,
    reason: AUTOMATION_RUN_REASON.CONCURRENCY,
    agent: null,
  }),
  run(4, 79, SCHEDULED(79), {
    agent: {
      id: uuid("8c1a6a4f-3d2e-4d8b-8b66", 4),
      title: "Retry the usage alert webhook once",
      status: AGENT_STATUS.COMPLETED,
    },
  }),
];

/** The reviews' runs, one per pull request pushed to. */
const REVIEW_RUNS: readonly AutomationRunSummary[] = [
  run(
    5,
    2,
    {
      kind: AUTOMATION_FIRING.GITHUB,
      event: GITHUB_TRIGGER_EVENT.PULL_REQUEST_UPDATED,
      repository: "acme/relay",
      number: 118,
      title: "Accept an invite from its link",
    },
    {
      agent: {
        id: uuid("8c1a6a4f-3d2e-4d8b-8b66", 5),
        title: "Review #118",
        status: AGENT_STATUS.COMPLETED,
      },
    },
  ),
  run(
    6,
    26,
    {
      kind: AUTOMATION_FIRING.GITHUB,
      event: GITHUB_TRIGGER_EVENT.PULL_REQUEST_UPDATED,
      repository: "acme/ledger",
      number: 64,
      title: "Export invoices as CSV",
    },
    {
      agent: {
        id: uuid("8c1a6a4f-3d2e-4d8b-8b66", 6),
        title: "Review #64",
        status: AGENT_STATUS.COMPLETED,
      },
    },
  ),
];

/** The deploy check's runs, the newest of which could not start its agent. */
const FAILED_RUN_ID = uuid("1c2d3e4f-5a6b-4c7d-8e9f", 7);

const DEPLOY_RUNS: readonly AutomationRunSummary[] = [
  run(
    7,
    1,
    { kind: AUTOMATION_FIRING.WEBHOOK, bytes: 1824 },
    {
      status: AUTOMATION_RUN_STATUS.FAILED,
      reason: AUTOMATION_RUN_REASON.CREDENTIAL_MISSING,
      agent: null,
      settledAt: NOW - HOUR + 2_000,
    },
  ),
  run(
    8,
    22,
    { kind: AUTOMATION_FIRING.WEBHOOK, bytes: 1790 },
    {
      agent: {
        id: uuid("8c1a6a4f-3d2e-4d8b-8b66", 8),
        title: "Check the 2.14.0 deploy",
        status: AGENT_STATUS.COMPLETED,
      },
    },
  ),
  run(
    9,
    46,
    { kind: AUTOMATION_FIRING.MANUAL, userId: ACCOUNT_ID },
    {
      agent: {
        id: uuid("8c1a6a4f-3d2e-4d8b-8b66", 9),
        title: "Check the 2.13.2 deploy",
        status: AGENT_STATUS.COMPLETED,
      },
    },
  ),
];

/** The one-time automations' runs, each the one its schedule fired, which started an agent. */
const SMOKE_RUNS: readonly AutomationRunSummary[] = [
  run(
    10,
    (NOW - SMOKE_ONCE.dueAt) / HOUR,
    { kind: AUTOMATION_FIRING.SCHEDULE, dueAt: SMOKE_ONCE.dueAt },
    {
      agent: {
        id: uuid("8c1a6a4f-3d2e-4d8b-8b66", 10),
        title: "Smoke-test 2.14 on production",
        status: AGENT_STATUS.COMPLETED,
      },
    },
  ),
];

const CUTOVER_RUNS: readonly AutomationRunSummary[] = [
  run(
    11,
    (NOW - CUTOVER_ONCE.dueAt) / HOUR,
    { kind: AUTOMATION_FIRING.SCHEDULE, dueAt: CUTOVER_ONCE.dueAt },
    {
      agent: {
        id: uuid("8c1a6a4f-3d2e-4d8b-8b66", 11),
        title: "Verify the relay.dev DNS cutover",
        status: AGENT_STATUS.COMPLETED,
      },
    },
  ),
];

const RUNS: ReadonlyMap<string, readonly AutomationRunSummary[]> = new Map([
  [AUTOMATION_ID.SMOKE, SMOKE_RUNS],
  [AUTOMATION_ID.CUTOVER, CUTOVER_RUNS],
  [AUTOMATION_ID.SWEEP, SWEEP_RUNS],
  [AUTOMATION_ID.REVIEW, REVIEW_RUNS],
  [AUTOMATION_ID.DEPLOY, DEPLOY_RUNS],
]);

/** The automations of a workspace, newest first, as its list reads them: three that run, and two one-time ones that ran, under Finished. */
function automations(workspaceId: string): readonly AutomationSummary[] {
  const common = {
    taskId: null,
    taskName: null,
    workspaceId,
    enabled: true,
    pausedReason: null,
    guards: AUTOMATION_DEFAULT_GUARDS,
    target: { kind: AUTOMATION_TARGET.NEW_AGENT },
  } as const;

  return [
    {
      ...common,
      id: AUTOMATION_ID.DEPLOY,
      name: "Check each deploy",
      trigger: { kind: AUTOMATION_TRIGGER.WEBHOOK },
      action: {
        kind: AUTOMATION_ACTION.AGENT,
        prompt:
          "Open the release the webhook names, read its error rate for an hour, and roll it back if it doubled.",
        choice: { model: "openai/gpt-6.1-sol", effort: "medium" },
      },
      nextRunAt: null,
      lastRun: DEPLOY_RUNS[0] ?? null,
      createdAt: NOW - 9 * DAY,
      scope: AUTOMATION_SCOPE.PERSONAL,
      repositories: ["acme/relay"],
      mine: true,
      creatorId: ACCOUNT_ID,
    },
    {
      ...common,
      id: AUTOMATION_ID.REVIEW,
      name: "Review pull requests",
      trigger: {
        kind: AUTOMATION_TRIGGER.GITHUB,
        event: GITHUB_TRIGGER_EVENT.PULL_REQUEST_UPDATED,
        drafts: false,
      },
      action: {
        kind: AUTOMATION_ACTION.AGENT,
        prompt:
          "Review the pull request for correctness and leave comments on the lines that need a change.",
      },
      nextRunAt: null,
      lastRun: REVIEW_RUNS[0] ?? null,
      target: { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: MANAGER_ID.REVIEW },
      createdAt: NOW - 16 * DAY,
      scope: AUTOMATION_SCOPE.WORKSPACE,
      repositories: ["acme/relay", "acme/ledger"],
      mine: true,
      creatorId: ACCOUNT_ID,
    },
    {
      ...common,
      id: AUTOMATION_ID.SWEEP,
      name: "Nightly flaky-test sweep",
      trigger: {
        kind: AUTOMATION_TRIGGER.SCHEDULE,
        cron: "0 2 * * 1-5",
        timezone: "Europe/London",
      },
      action: {
        kind: AUTOMATION_ACTION.AGENT,
        prompt:
          "Find the flakiest test from last night's runs, fix it or quarantine it, and open a pull request.",
      },
      nextRunAt: NOW + 17 * HOUR,
      lastRun: SWEEP_RUNS[0] ?? null,
      target: { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: MANAGER_ID.RELEASE },
      createdAt: NOW - 30 * DAY,
      scope: AUTOMATION_SCOPE.WORKSPACE,
      repositories: ["acme/relay"],
      mine: false,
      creatorId: "user-maya",
    },
    {
      ...common,
      id: AUTOMATION_ID.SMOKE,
      name: "Launch-day smoke test",
      enabled: false,
      trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, at: SMOKE_ONCE.at, timezone: "UTC" },
      action: {
        kind: AUTOMATION_ACTION.AGENT,
        prompt:
          "Smoke-test the release on production: sign in, invite a teammate, and export an invoice.",
      },
      nextRunAt: null,
      lastRun: SMOKE_RUNS[0] ?? null,
      createdAt: NOW - 6 * DAY,
      scope: AUTOMATION_SCOPE.WORKSPACE,
      repositories: ["acme/relay"],
      target: { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: MANAGER_ID.RELEASE },
      mine: true,
      creatorId: ACCOUNT_ID,
    },
    {
      ...common,
      id: AUTOMATION_ID.CUTOVER,
      name: "Check the DNS cutover",
      enabled: false,
      trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, at: CUTOVER_ONCE.at, timezone: "UTC" },
      action: {
        kind: AUTOMATION_ACTION.AGENT,
        prompt:
          "Check that relay.dev resolves to the new load balancer everywhere, and roll back if not.",
      },
      nextRunAt: null,
      lastRun: CUTOVER_RUNS[0] ?? null,
      createdAt: NOW - 11 * DAY,
      scope: AUTOMATION_SCOPE.PERSONAL,
      repositories: ["acme/relay"],
      mine: true,
      creatorId: ACCOUNT_ID,
    },
  ];
}

/** Every run of the workspace's automations, newest first, each with the automation it is a run of, as the Runs tab reads them. */
function workspaceRuns(workspaceId: string): readonly AutomationWorkspaceRun[] {
  return automations(workspaceId)
    .flatMap((automation) =>
      (RUNS.get(automation.id) ?? []).map((run) => ({
        ...run,
        automation: { id: automation.id, name: automation.name },
      })),
    )
    .toSorted((one, other) => other.firedAt - one.firedAt);
}

/** The page each Automations profile opens on. */
const AUTOMATIONS_PLACES: ReadonlyMap<string, AutomationsPlace> = new Map<string, AutomationsPlace>(
  [
    [RUN_PROFILE.AUTOMATIONS, { kind: AUTOMATIONS_PAGE.LIST }],
    [
      RUN_PROFILE.AUTOMATIONS_EDITOR,
      { kind: AUTOMATIONS_PAGE.EDIT, automationId: AUTOMATION_ID.SWEEP },
    ],
    [
      RUN_PROFILE.AUTOMATIONS_RUNS,
      { kind: AUTOMATIONS_PAGE.EDIT, automationId: AUTOMATION_ID.DEPLOY, runId: FAILED_RUN_ID },
    ],
  ],
);

/** The staged lists, one for each list the tasks fixture hands, so a list handed again draws nothing again. */
const MANAGED_LISTS = new WeakMap<ListedTasksView, ListedTasksView>();

/**
 * The list as an Automations profile draws it: `list` with Managers turned
 * on in its first workspace, the one the page opens on, and that
 * workspace's two Managers among the agents it carries, as the live list
 * carries a Manager on no task. The same list under any other profile.
 */
export function automationsTasksView(profile: string, list: ListedTasksView): ListedTasksView {
  if (!AUTOMATIONS_PLACES.has(profile)) return list;
  const kept = MANAGED_LISTS.get(list);

  if (kept !== undefined) return kept;
  const [first, ...rest] = list.workspaces;

  if (first === undefined) return list;

  const managed = {
    ...first,
    experiments: [
      ...(first.experiments ?? []).filter((each) => each.experiment !== EXPERIMENT.MANAGERS),
      {
        experiment: EXPERIMENT.MANAGERS,
        on: true,
        changedBy: { id: ACCOUNT_ID, name: "Dean Stratakos" },
        changedAt: NOW - 30 * DAY,
      },
    ],
  };

  const managers = [
    manager(
      MANAGER_ID.RELEASE,
      "Release manager",
      { character: MANAGER_FACE_CHARACTER.MUG, color: MANAGER_FACE_COLOR.ORANGE },
      first.id,
      20,
    ),
    manager(
      MANAGER_ID.REVIEW,
      "Review manager",
      { character: MANAGER_FACE_CHARACTER.GHOST, color: MANAGER_FACE_COLOR.PURPLE },
      first.id,
      12,
    ),
  ];

  const staged = {
    ...list,
    workspaces: [managed, ...rest],
    taskAgents: [...(list.taskAgents ?? []), ...managers],
  };

  MANAGED_LISTS.set(list, staged);

  return staged;
}

/** The page an Automations profile opens at launch; none under any other. */
export function automationsLaunchPlace(profile: string): AutomationsPlace | undefined {
  return AUTOMATIONS_PLACES.get(profile);
}

/** Each of `workspaceIds`' automations and runs, and each automation's runs, as the host lays them once read. */
function stagedReads(workspaceIds: readonly string[]): AppAutomationReads {
  const ofEach = <Rows>(ids: readonly string[], rows: (id: string) => Rows) =>
    Object.fromEntries(ids.map((id) => [id, { rows: rows(id) }]));

  return {
    [LIVE_READ.AUTOMATIONS]: ofEach(workspaceIds, automations),
    [LIVE_READ.AUTOMATION_WORKSPACE_RUNS]: ofEach(workspaceIds, workspaceRuns),
    [LIVE_READ.AUTOMATION_RUNS]: ofEach([...RUNS.keys()], (id) => RUNS.get(id) ?? []),
  };
}

/** The staged reads, one object for each list of workspaces, so a delivery that moves none of them draws none again. */
const STAGED_READS = new WeakMap<readonly string[], AppAutomationReads>();

/**
 * Main's held reads with the staged ones laid over them, by the read and
 * then main's own, one object for each of main's. Note that each read has
 * its own, since main's reads may each be the one empty value.
 */
const LAID_OVER = {
  [LIVE_READ.AUTOMATIONS]: new WeakMap<object, object>(),
  [LIVE_READ.AUTOMATION_WORKSPACE_RUNS]: new WeakMap<object, object>(),
  [LIVE_READ.AUTOMATION_RUNS]: new WeakMap<object, object>(),
} as const satisfies Record<keyof AppAutomationReads, WeakMap<object, object>>;

/** Main's `read` with its staged one laid over it, one object for each of main's. */
function laidOver<Read extends keyof AppAutomationReads>(
  read: Read,
  held: AppAutomationReads[Read],
  staged: AppAutomationReads[Read],
): AppAutomationReads[Read] {
  const kept = LAID_OVER[read];
  const laid = kept.get(held);

  if (laid !== undefined) {
    // SAFETY: what is kept for `held` is `held` with its own staged reads laid over it.
    return laid as AppAutomationReads[Read];
  }

  const next = { ...held, ...staged };
  kept.set(held, next);

  return next;
}

/**
 * Main's document as an Automations profile draws it: each of
 * `workspaceIds`' automations and runs, and each automation's runs, held
 * as the windows' reads of them hold them (`LIVE_READ.AUTOMATIONS` and its
 * runs). The same document, the very object, under any other profile.
 */
export function automationsAppState(
  state: AppStateSnapshot,
  workspaceIds: readonly string[],
): AppStateSnapshot {
  if (!AUTOMATIONS_PLACES.has(state.run.profile)) return state;
  let staged = STAGED_READS.get(workspaceIds);

  if (staged === undefined) {
    staged = stagedReads(workspaceIds);
    STAGED_READS.set(workspaceIds, staged);
  }

  return {
    ...state,
    [LIVE_READ.AUTOMATIONS]: laidOver(
      LIVE_READ.AUTOMATIONS,
      state[LIVE_READ.AUTOMATIONS],
      staged[LIVE_READ.AUTOMATIONS],
    ),
    [LIVE_READ.AUTOMATION_WORKSPACE_RUNS]: laidOver(
      LIVE_READ.AUTOMATION_WORKSPACE_RUNS,
      state[LIVE_READ.AUTOMATION_WORKSPACE_RUNS],
      staged[LIVE_READ.AUTOMATION_WORKSPACE_RUNS],
    ),
    [LIVE_READ.AUTOMATION_RUNS]: laidOver(
      LIVE_READ.AUTOMATION_RUNS,
      state[LIVE_READ.AUTOMATION_RUNS],
      staged[LIVE_READ.AUTOMATION_RUNS],
    ),
  };
}
