import { CONNECTION_LOST_DETAIL, CURSOR_SIGNED_OUT_DETAIL } from "@repo/agent-runner/protocol";
import { AGENT_PLACE, agentPlaceOf } from "@repo/database/models/agent-place";
import {
  type Agent,
  type AgentLatestTurn,
  type AgentLine,
  type AgentStartedFromIt,
  agentBriefOf,
  agentLineOf,
  type ShownAgent,
} from "@repo/database/models/agent-store";
import type { Device } from "@repo/database/models/device-store";
import type { StoredAutomationOrigin } from "@repo/database/schemas/agent";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import type { BootPhase } from "@repo/features/agent-boot";
import { originSubjectsOf } from "@repo/features/agent-origin-live";
import {
  agentStatusAt,
  type StatusTurn,
  statusClockEdge as sharedStatusClockEdge,
  turnStoppable,
} from "@repo/features/agent-status";
import { agentTurnView, archivedByView } from "@repo/features/agent-turn-view";
import {
  AGENT_BRIEF,
  AGENT_CREDENTIAL_SOURCE,
  AGENT_FAILURE,
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_STATUS,
  type AgentFailure,
  type AgentOrigin,
  type AgentPage,
  type AgentRepository,
  type AgentStatus,
  type AgentSummary,
  type AgentTurn,
  agentOwnerOf,
  CONTEXT_WINDOW,
  LISTED_AGENT_STATUS,
  type ListedAgentStatus,
  modelFallbackOf,
  type NativeAgentRuntime,
} from "@repo/features/agent-wire";
import { AUTOMATION_FIRING } from "@repo/features/automation-wire";
import {
  DEVICE_LAUNCH_STEP,
  DEVICE_LAUNCH_STEPS,
  DEVICE_LAUNCH_UNSTARTED,
  type DeviceLaunchStep,
  type DeviceLaunchUnstarted,
} from "@repo/features/device-agent-wire";
import { resolvedManagerInstructions } from "@repo/features/manager-templates";
import { isChiefOfStaff } from "@repo/features/workspace-managers-model";
import { HOSTED_API_ERROR, type SandboxVcpus } from "@repo/wire";
import { type SQL, type SQLWrapper, sql } from "drizzle-orm";
import { TURN_FAILURE, TURN_STATUS, type TurnFailure } from "../../core.js";
import { runsOnHostVm } from "../machine/in-sandbox.js";
import { REPOSITORY_REFUSAL } from "../repository-shell.js";
import { UNCHOSEN_SANDBOX_VCPUS } from "../sandbox-home.js";
import { KEY_REFUSAL, PLAN_REFUSAL, RUNTIME_REFUSAL } from "../sessions/agent-sessions.js";
import { CODER_REFUSAL, HANDOVER_REFUSAL } from "./bounds.js";
import { permissionModeOf } from "./permission-mode.js";
import { asSummaryReads, type PendingChoice } from "./switch-pending.js";

export interface AgentStanding {
  readonly createdAt: Date;
  readonly now: number;
  readonly blank?: boolean | undefined;
  readonly boot?: BootPhase | undefined;
}

type StatusAgent =
  | Agent
  | Pick<AgentLine, "createdAt" | "brief">
  | { readonly createdAt: Date; readonly blank: boolean };

export function startedBlank(agent: ShownAgent | Pick<AgentLine, "brief">): boolean {
  const brief = "brief" in agent ? agent.brief : agentBriefOf(agent);

  return brief === AGENT_BRIEF.BLANK;
}

export function agentStartOf(agent: ShownAgent) {
  return { createdAt: agent.createdAt, blank: startedBlank(agent) };
}

function statusTurnOf(turn: AgentLatestTurn | undefined): StatusTurn | undefined {
  return turn === undefined
    ? undefined
    : { status: turn.status, cancelRequested: turn.cancelRequestedAt !== null };
}

function statusStandingOf(standing: AgentStanding) {
  return {
    createdAt: standing.createdAt.getTime(),
    now: standing.now,
    blank: standing.blank === true,
    boot: standing.boot,
  };
}

export function agentStatusOf(
  turn: AgentLatestTurn | undefined,
  standing: AgentStanding,
): AgentStatus {
  return agentStatusAt(statusTurnOf(turn), statusStandingOf(standing));
}

export function statusOfStanding(
  agent: StatusAgent,
  standing: Pick<AgentTurnStanding, "turn" | "boot">,
  now: number,
): AgentStatus {
  return agentStatusOf(standing.turn, {
    createdAt: agent.createdAt,
    now,
    blank: "blank" in agent ? agent.blank : startedBlank(agent),
    boot: standing.boot,
  });
}

export function listedStatusOf(
  status: AgentStatus,
  turn: AgentLatestTurn | undefined,
): ListedAgentStatus {
  const held = turn !== undefined && (turn.waitsOnDevice === true || turn.waitsUntil != null);

  return status === AGENT_STATUS.RUNNING && held ? LISTED_AGENT_STATUS.PAUSED : status;
}

export function statusClockEdge(
  turn: AgentLatestTurn | undefined,
  standing: AgentStanding,
): number | undefined {
  return sharedStatusClockEdge(statusTurnOf(turn), statusStandingOf(standing));
}

const CONTEXT_OVERFLOW_WORDS: readonly string[] = [
  "prompt is too long",
  "context_length_exceeded",
  "maximum context length",
];

const HOST_AWAY_DETAIL = " went away during this turn. Send a message to carry on once it's back.";

export function hostAwayDetail(hostName: string): string {
  return `${hostName}${HOST_AWAY_DETAIL}`;
}

export const HOST_VM_AWAY_DETAIL =
  "The Mac this agent runs on is asleep or offline. Send a message to carry on once it's back.";

export const HOST_REMOVED_DETAIL = "the host this agent ran on was removed";

const LAUNCH_STOPPED_DETAIL = "the agent's host settled its launch unstarted at the step ";

const LAUNCH_UNSTARTED_DETAIL = ", because of ";

const DISK_FULL_WORDS: readonly string[] = [
  "ENOSPC",
  "no space left on device",
  "No space left on device",
];

const CURSOR_SIGNED_OUT_DETAIL_BEFORE_RENAME = CURSOR_SIGNED_OUT_DETAIL.replace(
  "Grok Build",
  "Cursor",
);

const FAILURE_WORDS: readonly (readonly [AgentFailure, readonly string[]])[] = [
  [
    AGENT_FAILURE.GITHUB,
    [
      CODER_REFUSAL.NOT_REACHABLE,
      CODER_REFUSAL.GITHUB_UNAVAILABLE,
      REPOSITORY_REFUSAL.NOT_REACHABLE,
      REPOSITORY_REFUSAL.GITHUB_UNAVAILABLE,
    ],
  ],
  [AGENT_FAILURE.CONTEXT_OVERFLOW, CONTEXT_OVERFLOW_WORDS],
  [AGENT_FAILURE.FAST_ON_OWN_KEY, [CODER_REFUSAL.FAST_ON_OWN_KEY]],
  [AGENT_FAILURE.FAST_NOT_ENABLED, [CODER_REFUSAL.FAST_NOT_ENABLED]],
  [
    AGENT_FAILURE.PROVIDER_KEY,
    [
      CODER_REFUSAL.ACCOUNT_KEY_UNREADABLE,
      CODER_REFUSAL.ACCOUNT_KEY_REFUSED,
      CODER_REFUSAL.ACCOUNT_KEY_NO_QUOTA,
    ],
  ],
  [
    AGENT_FAILURE.SANDBOX,
    [
      REPOSITORY_REFUSAL.SANDBOX_UNAVAILABLE,
      REPOSITORY_REFUSAL.SANDBOX_REFUSED,
      REPOSITORY_REFUSAL.CHECKOUT_FAILED,
    ],
  ],
  [AGENT_FAILURE.MODEL_NOT_IN_PLAN, [CODER_REFUSAL.MODEL_NOT_IN_PLAN]],
  [
    AGENT_FAILURE.MACHINE_SIGN_IN,
    [
      CODER_REFUSAL.MACHINE_SIGNED_OUT,
      CURSOR_SIGNED_OUT_DETAIL,
      CURSOR_SIGNED_OUT_DETAIL_BEFORE_RENAME,
    ],
  ],
  [AGENT_FAILURE.PLAN_MISSING, [HANDOVER_REFUSAL.PLAN[PLAN_REFUSAL.NONE]]],
  [
    AGENT_FAILURE.PLAN_SIGNED_OUT,
    [HANDOVER_REFUSAL.PLAN[PLAN_REFUSAL.SIGNED_OUT], HOSTED_API_ERROR.AGENT_PLAN_SIGNED_OUT],
  ],
  [AGENT_FAILURE.PLAN_LIMIT, [HOSTED_API_ERROR.AGENT_PLAN_LIMIT_REACHED]],
  [AGENT_FAILURE.PLAN_UNREADABLE, [HANDOVER_REFUSAL.PLAN[PLAN_REFUSAL.UNREADABLE]]],
  [AGENT_FAILURE.PLAN_UNREACHABLE, [HANDOVER_REFUSAL.PLAN[PLAN_REFUSAL.UNREACHABLE]]],
  [
    AGENT_FAILURE.PLAN_INELIGIBLE,
    [HANDOVER_REFUSAL.PLAN[PLAN_REFUSAL.INELIGIBLE], HOSTED_API_ERROR.AGENT_PLAN_INELIGIBLE],
  ],
  [
    AGENT_FAILURE.CREDENTIAL_MISSING,
    [
      HANDOVER_REFUSAL.KEY[KEY_REFUSAL.MISSING],
      HANDOVER_REFUSAL.KEY[KEY_REFUSAL.GATEWAY_UNREACHED],
    ],
  ],
  [
    AGENT_FAILURE.MACHINE_REMOVED,
    [HANDOVER_REFUSAL.RUNTIME[RUNTIME_REFUSAL.DEVICE_REMOVED], HOST_REMOVED_DETAIL],
  ],
  [
    AGENT_FAILURE.MACHINE_AWAY,
    [HANDOVER_REFUSAL.RUNTIME[RUNTIME_REFUSAL.DEVICE_AWAY], HOST_AWAY_DETAIL, HOST_VM_AWAY_DETAIL],
  ],
  [AGENT_FAILURE.NOT_REACHED_HERE, [HANDOVER_REFUSAL.RUNTIME[RUNTIME_REFUSAL.NOT_HERE]]],
  [AGENT_FAILURE.MODES_UNSUPPORTED, [HANDOVER_REFUSAL.RUNTIME[RUNTIME_REFUSAL.MODES_UNSUPPORTED]]],
  [AGENT_FAILURE.MODE_REFUSED, [HANDOVER_REFUSAL.RUNTIME[RUNTIME_REFUSAL.MODE_REFUSED]]],
  [AGENT_FAILURE.HARNESS_MISSING, [HANDOVER_REFUSAL.RUNTIME[RUNTIME_REFUSAL.HARNESS_MISSING]]],
  [AGENT_FAILURE.OTHER, [LAUNCH_STOPPED_DETAIL]],
  [AGENT_FAILURE.CONNECTION_LOST, Object.values(CONNECTION_LOST_DETAIL)],
];

const SETTLED_FAILURES: readonly (readonly [TurnFailure, AgentFailure])[] = [
  [TURN_FAILURE.ABANDONED, AGENT_FAILURE.ABANDONED],
  [TURN_FAILURE.DEADLINE, AGENT_FAILURE.ABANDONED],
  [TURN_FAILURE.SESSION_ENDED, AGENT_FAILURE.SESSION_ENDED],
  [TURN_FAILURE.RUNNER_LOST, AGENT_FAILURE.RUNNER_LOST],
  [TURN_FAILURE.NO_PROGRESS, AGENT_FAILURE.NO_PROGRESS],
  [TURN_FAILURE.LINE_UNTAKEN, AGENT_FAILURE.LINE_UNTAKEN],
  [TURN_FAILURE.PLAN_LIMIT, AGENT_FAILURE.PLAN_LIMIT],
  [TURN_FAILURE.REFUSAL, AGENT_FAILURE.REFUSAL],
  [TURN_FAILURE.SANDBOX, AGENT_FAILURE.SANDBOX],
];

const DETAILED_FAILURES: readonly (readonly [TurnFailure, AgentFailure])[] = [
  [TURN_FAILURE.MODEL, AGENT_FAILURE.MODEL],
  [TURN_FAILURE.MACHINE_AWAY, AGENT_FAILURE.MACHINE_AWAY],
];

const HOST_AWAY_FAILURES_EVER_STORED: ReadonlySet<string | null> = new Set([
  TURN_FAILURE.MACHINE_AWAY,
  TURN_FAILURE.MODEL,
]);

export function hostLostOf(
  turn: Pick<AgentLatestTurn, "status" | "failure" | "failureDetail"> | undefined,
): { readonly host: string } | undefined {
  if (turn?.status !== TURN_STATUS.FAILED) return undefined;

  if (!HOST_AWAY_FAILURES_EVER_STORED.has(turn.failure)) return undefined;
  const detail = turn.failureDetail ?? "";

  if (!detail.endsWith(HOST_AWAY_DETAIL)) return undefined;
  const host = detail.slice(0, -HOST_AWAY_DETAIL.length);

  return host.length > 0 ? { host } : undefined;
}

export function hostVmLapsedOf(
  turn: Pick<AgentLatestTurn, "status" | "failure" | "failureDetail"> | undefined,
): boolean {
  return (
    turn?.status === TURN_STATUS.FAILED &&
    HOST_AWAY_FAILURES_EVER_STORED.has(turn.failure) &&
    turn.failureDetail === HOST_VM_AWAY_DETAIL
  );
}

export function launchStoppedDetail(
  step: string | null,
  unstarted?: DeviceLaunchUnstarted,
): string | undefined {
  const known =
    DEVICE_LAUNCH_STEPS.find((each) => each === step) ??
    (unstarted === undefined ? undefined : DEVICE_LAUNCH_STEP.PREPARING);

  if (known === undefined) return undefined;
  const why = unstarted === undefined ? "" : `${LAUNCH_UNSTARTED_DETAIL}${unstarted}`;

  return `${LAUNCH_STOPPED_DETAIL}${known}${why}`;
}

function launchStoppedParts(
  turn: Pick<AgentLatestTurn, "status" | "failure" | "failureDetail"> | undefined,
): { readonly step: string; readonly unstarted: string | undefined } | undefined {
  if (turn?.status !== TURN_STATUS.FAILED) return undefined;

  if (turn.failure !== TURN_FAILURE.MODEL) return undefined;
  const detail = turn.failureDetail ?? "";

  if (!detail.startsWith(LAUNCH_STOPPED_DETAIL)) return undefined;

  const [step = "", unstarted] = detail
    .slice(LAUNCH_STOPPED_DETAIL.length)
    .split(LAUNCH_UNSTARTED_DETAIL);

  return { step, unstarted };
}

export function launchStoppedOf(
  turn: Pick<AgentLatestTurn, "status" | "failure" | "failureDetail"> | undefined,
): DeviceLaunchStep | undefined {
  const parts = launchStoppedParts(turn);

  return DEVICE_LAUNCH_STEPS.find((each) => each === parts?.step);
}

export function launchUnstartedOf(
  turn: Pick<AgentLatestTurn, "status" | "failure" | "failureDetail"> | undefined,
): DeviceLaunchUnstarted | undefined {
  const parts = launchStoppedParts(turn);

  return Object.values(DEVICE_LAUNCH_UNSTARTED).find((each) => each === parts?.unstarted);
}

export function saysDiskFull(words: string): boolean {
  return DISK_FULL_WORDS.some((word) => words.includes(word));
}

export function agentFailureOf(
  turn: Pick<AgentLatestTurn, "status" | "failure" | "failureDetail"> | undefined,
): AgentFailure | undefined {
  if (turn === undefined) return AGENT_FAILURE.NOT_STARTED;

  if (turn.status !== TURN_STATUS.FAILED) return undefined;
  const detail = turn.failureDetail ?? "";

  if (saysDiskFull(detail)) return AGENT_FAILURE.DISK_FULL;
  const settled = SETTLED_FAILURES.find(([failure]) => failure === turn.failure);

  if (settled !== undefined) return settled[1];

  const detailed = DETAILED_FAILURES.find(([failure]) => failure === turn.failure);

  if (detailed === undefined) return AGENT_FAILURE.OTHER;
  const named = FAILURE_WORDS.find(([, words]) => words.some((word) => detail.includes(word)));

  return named?.[0] ?? detailed[1];
}

type LatestTurnColumns = {
  readonly id: SQLWrapper;
  readonly status: SQLWrapper;
  readonly failure: SQLWrapper;
  readonly failureDetail: SQLWrapper;
};

export function failureWordOf(latest: LatestTurnColumns): SQL<string | null> {
  const named = FAILURE_WORDS.map(
    ([word, refusals]) =>
      sql`when ${sql.join(
        refusals.map(
          (refusal) => sql`strpos(coalesce(${latest.failureDetail}, ''), ${refusal}) > 0`,
        ),
        sql` or `,
      )} then ${word}`,
  );

  const settled = SETTLED_FAILURES.map(
    ([failure, word]) => sql`when ${latest.failure} = ${failure} then ${word}`,
  );

  const diskFull = sql.join(
    DISK_FULL_WORDS.map((word) => sql`strpos(coalesce(${latest.failureDetail}, ''), ${word}) > 0`),
    sql` or `,
  );

  const undetailed = sql.join(
    DETAILED_FAILURES.map(([failure]) => sql`${latest.failure} is distinct from ${failure}`),
    sql` and `,
  );

  const detailed = DETAILED_FAILURES.map(
    ([failure, word]) => sql`when ${latest.failure} = ${failure} then ${word}`,
  );

  return sql<string | null>`case
    when ${latest.id} is null then ${AGENT_FAILURE.NOT_STARTED}
    when ${latest.status} <> ${TURN_STATUS.FAILED} then null
    when ${diskFull} then ${AGENT_FAILURE.DISK_FULL}
    ${sql.join(settled, sql` `)}
    when ${undetailed} then ${AGENT_FAILURE.OTHER}
    ${sql.join(named, sql` `)}
    ${sql.join(detailed, sql` `)}
  end`;
}

function agentTurnOf(turn: AgentLatestTurn | undefined): AgentTurn | undefined {
  if (turn === undefined) return undefined;

  return agentTurnView({
    id: turn.id,
    queuedAt: turn.queuedAt.getTime(),
    status: turn.status,
    stopAsked: turn.cancelRequestedAt !== null,
    failure: agentFailureOf(turn),
    waitsUntil: turn.waitsUntil?.getTime(),
    waitsOnCap: turn.waitsOnCap,
    waitsOnDevice: turn.waitsOnDevice,
  });
}

export interface AgentTurnStanding {
  readonly turn: AgentLatestTurn | undefined;
  readonly runtime?: NativeAgentRuntime | undefined;
  readonly pending?: PendingChoice | undefined;
  readonly sandboxOpen?: boolean | undefined;
  readonly boot?: BootPhase | undefined;
  readonly sandboxVcpus?: SandboxVcpus | undefined;
}

export function agentRunStartedAt(
  turn: AgentLatestTurn | undefined,
  standing: Pick<AgentStanding, "createdAt">,
): number {
  return (turn === undefined ? standing.createdAt : (turn.startedAt ?? turn.queuedAt)).getTime();
}

const NO_MACS: ReadonlyMap<string, Device> = new Map();

function macOf(
  agent: Pick<AgentLine, "machine" | "deviceId">,
  macs: ReadonlyMap<string, Device>,
): AgentSummary["mac"] {
  const place = agentPlaceOf(agent);

  if (place.kind !== AGENT_PLACE.DEVICE) return undefined;
  const device = macs.get(place.deviceId);

  return device === undefined
    ? undefined
    : { name: device.name, seenAt: device.lastSeenAt.getTime(), deviceId: device.id };
}

export function summaryDevices(
  agents: readonly Pick<AgentLine, "machine" | "deviceId">[],
): readonly string[] {
  return agents.flatMap((agent) => {
    const place = agentPlaceOf(agent);

    return place.kind === AGENT_PLACE.DEVICE ? [place.deviceId] : [];
  });
}

function summaryFields(
  line: AgentLine,
  standing: AgentTurnStanding,
  now: number,
  names: ReadonlyMap<string, string>,
  continuedBy: readonly AgentStartedFromIt[],
  macs: ReadonlyMap<string, Device>,
): Omit<AgentSummary, "id" | "taskId"> {
  const agent = asSummaryReads(line, standing.pending);
  const runtime = standing.pending?.to ?? standing.runtime;
  const starter = agent.userId === null ? undefined : names.get(agent.userId);
  const mac = macOf(agent, macs);
  const modelFallback = standing.pending === undefined ? modelFallbackOf(agent) : undefined;

  const owner = agentOwnerOf({
    taskId: agent.taskId,
    runId: agent.automationRunId,
    runAutomationId: agent.runAutomationId,
  });

  const turn = agentTurnOf(standing.turn);

  const summary: Omit<AgentSummary, "id" | "taskId"> = {
    model: agent.model,
    effort: agent.effort,
    ...(modelFallback === undefined ? undefined : { modelFallback }),
    ...(agent.contextWindow === CONTEXT_WINDOW.STANDARD
      ? { contextWindow: agent.contextWindow }
      : undefined),
    ...(runtime === undefined ? undefined : { runtime }),
    title: agent.title,
    ...(agent.kind === AGENT_KIND.MANAGER ? { kind: AGENT_KIND.MANAGER } : undefined),
    ...(agent.kind === AGENT_KIND.MANAGER && agent.personalName != null
      ? { personalName: agent.personalName }
      : undefined),
    ...(agent.kind === AGENT_KIND.MANAGER && agent.face != null ? { face: agent.face } : undefined),
    ...(agent.kind === AGENT_KIND.MANAGER && agent.background != null
      ? { background: agent.background }
      : undefined),
    ...(agent.kind === AGENT_KIND.MANAGER && agent.managerRole != null
      ? { managerRole: agent.managerRole }
      : undefined),
    ...(agent.kind === AGENT_KIND.MANAGER && agent.isPrivate && !isChiefOfStaff(agent)
      ? { isPrivate: true }
      : undefined),
    ...(agent.kind === AGENT_KIND.MANAGER &&
    agent.credentialSource !== AGENT_CREDENTIAL_SOURCE.OWNER
      ? { credentialSource: agent.credentialSource }
      : undefined),
    ...(agent.machine === AGENT_MACHINE.DEVICE
      ? { machine: agent.machine }
      : { sandboxVcpus: standing.sandboxVcpus ?? UNCHOSEN_SANDBOX_VCPUS }),
    ...(mac === undefined ? undefined : { mac }),
    ...(runsOnHostVm(agent)
      ? { portsUnavailable: true, interactiveUnavailable: true, takeoverUnavailable: true }
      : undefined),
    createdAt: agent.createdAt.getTime(),
    status: statusOfStanding(agent, standing, now),
    turnId: standing.turn?.id ?? null,
    ...(turn === undefined ? undefined : { turn }),
    brief: agent.brief,
    ...(agent.archivedAt === null ? undefined : { archivedAt: agent.archivedAt.getTime() }),
    ...(agent.archivedAt === null || agent.archivedBy === null
      ? undefined
      : { archivedBy: archivedByView(agent.archivedBy, names.get(agent.archivedBy.userId)) }),
    ...(agent.disabledServers.length === 0
      ? undefined
      : { disabledServers: agent.disabledServers }),
    ...(permissionModeOf(agent) === AGENT_PERMISSION_MODE.FULL_ACCESS
      ? undefined
      : { permissionMode: permissionModeOf(agent) }),
    ...(starter === undefined || agent.userId === null
      ? undefined
      : { startedBy: { userId: agent.userId, name: starter } }),
    ...(agent.startedByAgentId === null ? undefined : { startedByAgentId: agent.startedByAgentId }),
    ...(agent.automationId === null ? undefined : { automationId: agent.automationId }),
    ...(agent.automationName === null ? undefined : { automationName: agent.automationName }),
    ...(agent.source == null ? undefined : { source: agent.source }),
    ...(owner === undefined ? undefined : { owner }),
    ...(agent.startedFrom === null ? undefined : { from: agent.startedFrom }),
    ...(continuedBy.length === 0
      ? undefined
      : {
          continuedBy: continuedBy.map((each) => ({
            agentId: each.agentId,
            title: each.title,
            forked: each.messageId !== undefined,
            ...(each.messageId === undefined ? undefined : { messageId: each.messageId }),
          })),
        }),
  };

  const stoppable =
    summary.status !== AGENT_STATUS.RUNNING || turnStoppable(statusTurnOf(standing.turn));

  return {
    ...summary,
    runStartedAt: agentRunStartedAt(standing.turn, agent),
    ...(stoppable ? undefined : { stoppable: false }),
    ...(standing.sandboxOpen === undefined ? undefined : { sandboxOpen: standing.sandboxOpen }),
  };
}

export function agentSummary(
  agent: ShownAgent | AgentLine,
  standing: AgentTurnStanding,
  now: number,
  names: ReadonlyMap<string, string>,
  continuedBy: readonly AgentStartedFromIt[] = [],
  macs: ReadonlyMap<string, Device> = NO_MACS,
): AgentSummary {
  const line = "brief" in agent ? agent : agentLineOf(agent);

  return {
    id: line.id,
    taskId: line.taskId,
    ...summaryFields(line, standing, now, names, continuedBy, macs),
  };
}

function originOf(origin: StoredAutomationOrigin, names: ReadonlyMap<string, string>): AgentOrigin {
  const { firing } = origin;

  const runner =
    firing.kind === AUTOMATION_FIRING.MANUAL && firing.userId !== undefined
      ? firing.userId
      : undefined;

  const name = runner === undefined ? undefined : names.get(runner);

  return {
    prompt: origin.prompt,
    ...originSubjectsOf(firing),
    ...(origin.body === undefined ? undefined : { body: origin.body }),
    ...(runner === undefined || name === undefined
      ? undefined
      : { runBy: { userId: runner, name } }),
  };
}

export function summaryAccounts(
  agent: Pick<AgentLine, "userId" | "archivedBy">,
): readonly string[] {
  return [agent.userId, agent.archivedBy?.userId ?? null].filter((id) => id !== null);
}

export function pageAccounts(agent: ShownAgent): readonly string[] {
  const firing = agent.automationOrigin?.firing;

  return firing?.kind === AUTOMATION_FIRING.MANUAL && firing.userId !== undefined
    ? [...summaryAccounts(agent), firing.userId]
    : summaryAccounts(agent);
}

export function agentPage(
  agent: ShownAgent,
  standing: AgentTurnStanding,
  now: number,
  names: ReadonlyMap<string, string>,
  continuedBy: readonly AgentStartedFromIt[],
  macs: ReadonlyMap<string, Device>,
  repositories: readonly AgentRepository[],
): AgentPage {
  const instructions = resolvedManagerInstructions(
    agent,
    agent.userId === null ? undefined : names.get(agent.userId),
  );

  return {
    id: agent.id,
    taskId: agent.taskId,
    ...summaryFields(agentLineOf(agent), standing, now, names, continuedBy, macs),
    automationId: agent.automationId,
    ...(agent.automationOrigin === null
      ? undefined
      : { origin: originOf(agent.automationOrigin, names) }),
    workspaceId: agent.organizationId,
    repository: agent.homeRepository,
    repositoryBranches: repositories.map(({ repository, baseBranch, headBranch }) => ({
      repository,
      baseBranch,
      headBranch,
    })),
    ...(agent.homeBranch === null ? undefined : { branch: agent.homeBranch }),
    ...(instructions !== null && instructions !== "" ? { instructions } : undefined),
  };
}
