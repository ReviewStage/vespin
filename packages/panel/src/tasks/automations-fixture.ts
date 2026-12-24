import { LIVED_IN_ME, refOf } from "@repo/demo/people";
import {
  AGENT_KIND,
  AGENT_RUNTIME,
  AGENT_STATUS,
  type ListedAgent,
} from "@repo/features/agent-wire";
import type { AutomationRunsDailyParams } from "@repo/features/automation-view";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_FIRING,
  AUTOMATION_RUN_REASON,
  AUTOMATION_RUN_STATUS,
  AUTOMATION_SCOPE,
  AUTOMATION_TARGET,
  AUTOMATION_TRIGGER,
  type AutomationRunDailyAnswer,
  type AutomationRunDailyDay,
  type AutomationRunSummary,
  type AutomationSummary,
  type AutomationWorkspaceRun,
  GITHUB_TRIGGER_EVENT,
} from "@repo/features/automation-wire";
import { dayOf, dayStart, lastDays, rangeDays } from "@repo/features/day-range";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_COLOR,
  type ManagerFace,
} from "@repo/features/manager-face";
import type { ListedTasksView } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { type AppAutomationReads, type AppStateSnapshot, RUN_PROFILE } from "@repo/host/app-state";
import type { PortActKind, PortActPayload, PortActResult } from "@repo/host/contract";
import { FIXTURE_IDS } from "@repo/host/fixture-stage";
import { AUTOMATIONS_PAGE, type AutomationsPlace } from "./automations-place.js";
import { fixtureMoved } from "./fixture-moves.js";

const NOW = Date.parse("2026-10-24T09:00:00Z");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const ACCOUNT_ID = LIVED_IN_ME.userId;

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

function onceAgo(agoDays: number) {
  const dueAt = Math.floor((NOW - agoDays * DAY) / HOUR) * HOUR;

  return { at: new Date(dueAt).toISOString().slice(0, 16), dueAt };
}

const SMOKE_ONCE = onceAgo(4);
const CUTOVER_ONCE = onceAgo(9);

export const FIXTURE_MANAGER_ID = {
  RELEASE: uuid("6b1f0c2d-4e3a-4b5c-9d6e", 1),
  REVIEW: uuid("6b1f0c2d-4e3a-4b5c-9d6e", 2),
} as const;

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
    startedBy: refOf("DEAN"),
    runtime: AGENT_RUNTIME.CLAUDE_CODE,
    repository: "ReviewStage/vespin",
    settledAt: NOW - agoDays * DAY,
  };
}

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

const REVIEW_RUNS: readonly AutomationRunSummary[] = [
  run(
    5,
    2,
    {
      kind: AUTOMATION_FIRING.GITHUB,
      event: GITHUB_TRIGGER_EVENT.PULL_REQUEST_UPDATED,
      repository: "ReviewStage/vespin",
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
      repository: "ReviewStage/ledger",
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
      repositories: ["ReviewStage/vespin"],
      webhookUrl: `https://vespin.dev/api/automations/webhook?id=${AUTOMATION_ID.DEPLOY}`,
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
      target: { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: FIXTURE_MANAGER_ID.REVIEW },
      createdAt: NOW - 16 * DAY,
      scope: AUTOMATION_SCOPE.WORKSPACE,
      repositories: ["ReviewStage/vespin", "ReviewStage/ledger"],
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
      target: { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: FIXTURE_MANAGER_ID.RELEASE },
      createdAt: NOW - 30 * DAY,
      scope: AUTOMATION_SCOPE.WORKSPACE,
      repositories: ["ReviewStage/vespin"],
      mine: false,
      creatorId: refOf("CHARLES").userId,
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
      repositories: ["ReviewStage/vespin"],
      target: { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: FIXTURE_MANAGER_ID.RELEASE },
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
      repositories: ["ReviewStage/vespin"],
      mine: true,
      creatorId: ACCOUNT_ID,
    },
  ];
}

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

const MANAGED_LISTS = new WeakMap<ListedTasksView, ListedTasksView>();

export function automationsTasksView(profile: string, list: ListedTasksView): ListedTasksView {
  if (!AUTOMATIONS_PLACES.has(profile)) return list;
  const kept = MANAGED_LISTS.get(list);

  if (kept !== undefined) return kept;
  const [first] = list.workspaces;

  if (first === undefined) return list;

  const managers = [
    manager(
      FIXTURE_MANAGER_ID.RELEASE,
      "Release manager",
      { character: MANAGER_FACE_CHARACTER.MUG, color: MANAGER_FACE_COLOR.ORANGE },
      first.id,
      20,
    ),
    manager(
      FIXTURE_MANAGER_ID.REVIEW,
      "Review manager",
      { character: MANAGER_FACE_CHARACTER.GHOST, color: MANAGER_FACE_COLOR.PURPLE },
      first.id,
      12,
    ),
  ];

  const staged = {
    ...list,
    taskAgents: [...(list.taskAgents ?? []), ...managers],
  };

  MANAGED_LISTS.set(list, staged);

  return staged;
}

export function automationsLaunchPlace(profile: string): AutomationsPlace | undefined {
  return AUTOMATIONS_PLACES.get(profile);
}

let added: readonly AutomationSummary[] = [];
let addedCount = 0;

function keepAdded(next: readonly AutomationSummary[]): void {
  added = next;
  stagedCache = emptyStagedCache();
  fixtureMoved();
}

function addedAutomation(
  payload: PortActPayload<typeof ACT_KIND.AUTOMATIONS_CREATE>,
): AutomationSummary {
  return {
    id: uuid("5b1c9e2d-8f3a-4c7b-a466", addedCount),
    taskId: null,
    taskName: null,
    workspaceId: payload.workspaceId ?? FIXTURE_IDS.WORKSPACE,
    name: payload.name,
    enabled: true,
    pausedReason: null,
    trigger: payload.trigger,
    action: payload.action,
    guards: AUTOMATION_DEFAULT_GUARDS,
    nextRunAt: null,
    lastRun: null,
    createdAt: NOW,
    scope: payload.scope ?? AUTOMATION_SCOPE.PERSONAL,
    repositories: payload.repositories ?? [],
    mine: true,
    creatorId: ACCOUNT_ID,
    ...(payload.preset === undefined ? undefined : { preset: payload.preset }),
  };
}

export function automationsActAnswer(
  profile: string,
  kind: PortActKind,
  payload: PortActPayload<PortActKind>,
): { readonly answer: PortActResult<PortActKind> } | undefined {
  if (!AUTOMATIONS_PLACES.has(profile)) return undefined;

  if (kind === ACT_KIND.AUTOMATIONS_CREATE) {
    // SAFETY: the act port pairs each kind with its own payload, and the kind is a create's.
    const made = payload as PortActPayload<typeof ACT_KIND.AUTOMATIONS_CREATE>;
    addedCount += 1;
    const automation = addedAutomation(made);
    keepAdded([automation, ...added]);

    return { answer: { automation } };
  }

  if (kind !== ACT_KIND.AUTOMATIONS_DELETE) return undefined;
  // SAFETY: as above, the kind is a delete's.
  const { automationId } = payload as PortActPayload<typeof ACT_KIND.AUTOMATIONS_DELETE>;

  if (!added.some((each) => each.id === automationId)) return undefined;
  keepAdded(added.filter((each) => each.id !== automationId));

  return { answer: { deleted: true } };
}

interface FixtureDailyCounts {
  readonly succeeded: number;
  readonly failed: number;
  readonly skipped: number;
  readonly inProgress: number;
}

const DAILY_PATTERNS: ReadonlyMap<string, readonly FixtureDailyCounts[]> = new Map([
  [
    AUTOMATION_ID.DEPLOY,
    [
      { succeeded: 4, failed: 1, skipped: 0, inProgress: 1 },
      { succeeded: 5, failed: 0, skipped: 1, inProgress: 0 },
      { succeeded: 3, failed: 1, skipped: 0, inProgress: 0 },
      { succeeded: 6, failed: 0, skipped: 1, inProgress: 0 },
      { succeeded: 4, failed: 0, skipped: 0, inProgress: 0 },
      { succeeded: 2, failed: 0, skipped: 0, inProgress: 0 },
      { succeeded: 1, failed: 0, skipped: 0, inProgress: 0 },
      { succeeded: 5, failed: 2, skipped: 1, inProgress: 0 },
      { succeeded: 4, failed: 0, skipped: 0, inProgress: 0 },
      { succeeded: 7, failed: 1, skipped: 0, inProgress: 0 },
      { succeeded: 3, failed: 0, skipped: 2, inProgress: 0 },
      { succeeded: 5, failed: 0, skipped: 0, inProgress: 0 },
      { succeeded: 1, failed: 0, skipped: 0, inProgress: 0 },
      { succeeded: 2, failed: 0, skipped: 0, inProgress: 0 },
    ],
  ],
  [
    AUTOMATION_ID.SWEEP,
    [
      { succeeded: 1, failed: 0, skipped: 0, inProgress: 1 },
      { succeeded: 2, failed: 0, skipped: 1, inProgress: 0 },
      { succeeded: 1, failed: 1, skipped: 0, inProgress: 0 },
      { succeeded: 2, failed: 0, skipped: 0, inProgress: 0 },
      { succeeded: 1, failed: 0, skipped: 1, inProgress: 0 },
      { succeeded: 0, failed: 0, skipped: 0, inProgress: 0 },
      { succeeded: 0, failed: 0, skipped: 0, inProgress: 0 },
      { succeeded: 2, failed: 0, skipped: 0, inProgress: 0 },
      { succeeded: 1, failed: 1, skipped: 0, inProgress: 0 },
      { succeeded: 2, failed: 0, skipped: 1, inProgress: 0 },
      { succeeded: 1, failed: 0, skipped: 0, inProgress: 0 },
      { succeeded: 2, failed: 0, skipped: 0, inProgress: 0 },
      { succeeded: 0, failed: 0, skipped: 0, inProgress: 0 },
      { succeeded: 0, failed: 0, skipped: 0, inProgress: 0 },
    ],
  ],
  [
    AUTOMATION_ID.REVIEW,
    [
      { succeeded: 6, failed: 0, skipped: 1, inProgress: 1 },
      { succeeded: 8, failed: 1, skipped: 0, inProgress: 0 },
      { succeeded: 5, failed: 0, skipped: 2, inProgress: 0 },
      { succeeded: 7, failed: 0, skipped: 0, inProgress: 0 },
      { succeeded: 4, failed: 1, skipped: 1, inProgress: 0 },
      { succeeded: 1, failed: 0, skipped: 0, inProgress: 0 },
      { succeeded: 0, failed: 0, skipped: 0, inProgress: 0 },
    ],
  ],
  [
    AUTOMATION_ID.SMOKE,
    [
      { succeeded: 0, failed: 0, skipped: 0, inProgress: 0 },
      { succeeded: 0, failed: 0, skipped: 0, inProgress: 0 },
      { succeeded: 0, failed: 0, skipped: 0, inProgress: 0 },
      { succeeded: 0, failed: 0, skipped: 0, inProgress: 0 },
      { succeeded: 1, failed: 0, skipped: 0, inProgress: 0 },
    ],
  ],
  [
    AUTOMATION_ID.CUTOVER,
    [
      { succeeded: 0, failed: 0, skipped: 0, inProgress: 0 },
      { succeeded: 0, failed: 0, skipped: 0, inProgress: 0 },
      { succeeded: 0, failed: 0, skipped: 0, inProgress: 0 },
      { succeeded: 0, failed: 0, skipped: 0, inProgress: 0 },
      { succeeded: 0, failed: 0, skipped: 0, inProgress: 0 },
      { succeeded: 0, failed: 0, skipped: 0, inProgress: 0 },
      { succeeded: 0, failed: 0, skipped: 0, inProgress: 0 },
      { succeeded: 0, failed: 0, skipped: 0, inProgress: 0 },
      { succeeded: 0, failed: 0, skipped: 0, inProgress: 0 },
      { succeeded: 1, failed: 0, skipped: 0, inProgress: 0 },
    ],
  ],
]);

export function stagedAutomationRunsDaily(
  asked: AutomationRunsDailyParams,
): AutomationRunDailyAnswer {
  const today = dayOf(new Date());

  const range =
    asked.from !== undefined && asked.to !== undefined
      ? { from: asked.from, to: asked.to }
      : lastDays(today, 30);

  const pattern = DAILY_PATTERNS.get(asked.automationId);
  const allDays = rangeDays(range);
  const lastIndex = allDays.length - 1;

  const days: AutomationRunDailyDay[] =
    pattern === undefined || pattern.length === 0
      ? []
      : allDays.flatMap((day, index) => {
          const offsetFromEnd = lastIndex - index;

          const entry =
            asked.automationId === AUTOMATION_ID.SMOKE ||
            asked.automationId === AUTOMATION_ID.CUTOVER
              ? pattern[offsetFromEnd]
              : pattern[offsetFromEnd % pattern.length];

          if (entry === undefined) return [];

          const inProgress = offsetFromEnd === 0 ? entry.inProgress : 0;

          if (entry.succeeded + entry.failed + entry.skipped + inProgress === 0) return [];

          return [
            {
              day,
              succeeded: entry.succeeded,
              failed: entry.failed,
              skipped: entry.skipped,
              inProgress,
            },
          ];
        });

  return {
    from: range.from,
    to: range.to,
    generatedAt: dayStart(today).getTime() + 9 * HOUR,
    days,
  };
}

function stagedReads(workspaceIds: readonly string[]): AppAutomationReads {
  const ofEach = <Rows>(ids: readonly string[], rows: (id: string) => Rows) =>
    Object.fromEntries(ids.map((id) => [id, { rows: rows(id) }]));

  return {
    [LIVE_READ.AUTOMATIONS]: ofEach(workspaceIds, (id) => [
      ...added.filter((each) => each.workspaceId === id),
      ...automations(id),
    ]),
    [LIVE_READ.AUTOMATION_WORKSPACE_RUNS]: ofEach(workspaceIds, workspaceRuns),
    [LIVE_READ.AUTOMATION_RUNS]: ofEach([...RUNS.keys()], (id) => RUNS.get(id) ?? []),
  };
}

function emptyStagedCache() {
  return {
    reads: new WeakMap<readonly string[], AppAutomationReads>(),
    laid: {
      [LIVE_READ.AUTOMATIONS]: new WeakMap<object, object>(),
      [LIVE_READ.AUTOMATION_WORKSPACE_RUNS]: new WeakMap<object, object>(),
      [LIVE_READ.AUTOMATION_RUNS]: new WeakMap<object, object>(),
    } satisfies Record<keyof AppAutomationReads, WeakMap<object, object>>,
  };
}

let stagedCache = emptyStagedCache();

function laidOver<Read extends keyof AppAutomationReads>(
  read: Read,
  held: AppAutomationReads[Read],
  staged: AppAutomationReads[Read],
): AppAutomationReads[Read] {
  const kept = stagedCache.laid[read];
  const laid = kept.get(held);

  if (laid !== undefined) {
    // SAFETY: what is kept for `held` is `held` with its own staged reads laid over it.
    return laid as AppAutomationReads[Read];
  }

  const next = { ...held, ...staged };
  kept.set(held, next);

  return next;
}

export function automationsAppState(
  state: AppStateSnapshot,
  workspaceIds: readonly string[],
): AppStateSnapshot {
  if (!AUTOMATIONS_PLACES.has(state.run.profile)) return state;
  let staged = stagedCache.reads.get(workspaceIds);

  if (staged === undefined) {
    staged = stagedReads(workspaceIds);
    stagedCache.reads.set(workspaceIds, staged);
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
