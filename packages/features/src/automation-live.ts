import { literalsReadingUnknown } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { BOOT_PHASE } from "./agent-boot.js";
import {
  agentStatusAt,
  type StatusStanding,
  type StatusTurn,
  statusClockEdge,
} from "./agent-status.js";
import {
  AGENT_BRIEF,
  AGENT_MACHINE,
  AGENT_STATUS,
  type AgentRunsOnRequest,
  agentFailureSchema,
} from "./agent-wire.js";
import {
  AUTOMATION_SCOPE,
  AUTOMATION_TARGET,
  AUTOMATION_TRIGGER,
  type AutomationRunSummary,
  type AutomationSummary,
  type AutomationWorkspaceRun,
  automationActionSchema,
  automationFiringReadSchema,
  automationGuardsSchema,
  automationRunReasonReadSchema,
  automationRunStatusReadSchema,
  automationTriggerReadSchema,
} from "./automation-wire.js";
import { refuses } from "./contract/base.js";
import {
  LIVE_MODE,
  LIVE_PARAM,
  type LiveReadAnswer,
  liveRead,
  liveRows,
  ORDER,
  orderedLiveRows,
} from "./live-read.js";
import { LIVE_READ, LIVE_USER_QUERY } from "./live-wire.js";
import { automationWebhookPath, HOSTED_SERVICE_PATH } from "./service-paths.js";
import { countedNumber, HOSTED_API_ERROR } from "./service-wire.js";

const runAgentFields = {
  agentId: EffectSchema.NullOr(EffectSchema.String),
  agentTitle: EffectSchema.NullOr(EffectSchema.String),
  agentCreatedAt: EffectSchema.NullOr(countedNumber),
  /** What the agent was handed as its first message, which its status reads before its first turn; blank where the run started none, and absent from a statement before it was carried. */
  agentBrief: EffectSchema.optionalKey(
    literalsReadingUnknown(Object.values(AGENT_BRIEF), AGENT_BRIEF.PROMPT),
  ),
  /** Where the agent's first launch stands while its boot record does (`agent-boot.ts`); null for every other agent, and absent from a statement before it was carried. A phase this build does not know reads as starting, a boot still under way. */
  agentBootPhase: EffectSchema.optionalKey(
    EffectSchema.NullOr(literalsReadingUnknown(Object.values(BOOT_PHASE), BOOT_PHASE.STARTING)),
  ),
  ownKey: EffectSchema.NullOr(EffectSchema.Boolean),
  turnId: EffectSchema.NullOr(EffectSchema.String),
  turnStatus: EffectSchema.NullOr(EffectSchema.String),
  cancelRequested: EffectSchema.NullOr(EffectSchema.Boolean),
  turnQueuedAt: EffectSchema.NullOr(countedNumber),
  turnSettledAt: EffectSchema.NullOr(countedNumber),
  turnLeaseUntil: EffectSchema.optionalKey(EffectSchema.NullOr(countedNumber)),
  turnSessionEnded: EffectSchema.NullOr(EffectSchema.Boolean),
  awaitingLineAt: EffectSchema.NullOr(countedNumber),
  failureWord: EffectSchema.NullOr(agentFailureSchema),
};

const runLiveRowSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  firing: automationFiringReadSchema,
  status: automationRunStatusReadSchema,
  reason: EffectSchema.NullOr(automationRunReasonReadSchema),
  firedAt: countedNumber,
  settledAt: EffectSchema.NullOr(countedNumber),
  ...runAgentFields,
});

const LATEST_FIRED = [
  ["firedAt", ORDER.DESC],
  ["id", ORDER.DESC],
] as const;

const automationLiveRowSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  userId: EffectSchema.String,
  taskId: EffectSchema.NullOr(EffectSchema.String),
  taskName: EffectSchema.NullOr(EffectSchema.String),
  name: EffectSchema.String,
  enabled: EffectSchema.Boolean,
  trigger: automationTriggerReadSchema,
  action: automationActionSchema,
  guards: EffectSchema.optionalKey(automationGuardsSchema),
  nextRunAt: EffectSchema.NullOr(countedNumber),
  organizationId: EffectSchema.NullOr(EffectSchema.String),
  scope: literalsReadingUnknown(Object.values(AUTOMATION_SCOPE), AUTOMATION_SCOPE.PERSONAL),
  repositories: EffectSchema.Array(EffectSchema.String),
  taskRepository: EffectSchema.NullOr(EffectSchema.String),
  targetKind: literalsReadingUnknown(Object.values(AUTOMATION_TARGET), AUTOMATION_TARGET.NEW_AGENT),
  targetAgentId: EffectSchema.NullOr(EffectSchema.String),
  archiveSuccessful: EffectSchema.Boolean,
  slackDelivery: EffectSchema.Boolean,
  preset: EffectSchema.NullOr(EffectSchema.String),
  runsOnMachine: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  runsOnDeviceId: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  createdAt: countedNumber,
  updatedAt: EffectSchema.optionalKey(countedNumber),
  mine: EffectSchema.Boolean,
  runId: EffectSchema.NullOr(EffectSchema.String),
  runFiring: EffectSchema.NullOr(automationFiringReadSchema),
  runStatus: EffectSchema.NullOr(automationRunStatusReadSchema),
  runReason: EffectSchema.NullOr(automationRunReasonReadSchema),
  runFiredAt: EffectSchema.NullOr(countedNumber),
  runSettledAt: EffectSchema.NullOr(countedNumber),
  ...runAgentFields,
});

export const AUTOMATIONS_READ = liveRead({
  name: LIVE_READ.AUTOMATIONS,
  path: HOSTED_SERVICE_PATH.LIVE_AUTOMATIONS,
  params: { workspaceId: LIVE_PARAM.TEXT, [LIVE_USER_QUERY]: LIVE_PARAM.USER },
  mode: LIVE_MODE.SNAPSHOT,
  parts: {
    automations: liveRows({
      row: automationLiveRowSchema,
      key: "id",
      order: [
        ["createdAt", ORDER.DESC],
        ["id", ORDER.DESC],
      ],
    }),
  },
});

export const AUTOMATION_WORKSPACE_RUNS_READ = liveRead({
  name: LIVE_READ.AUTOMATION_WORKSPACE_RUNS,
  path: HOSTED_SERVICE_PATH.LIVE_AUTOMATION_WORKSPACE_RUNS,
  params: { workspaceId: LIVE_PARAM.TEXT, [LIVE_USER_QUERY]: LIVE_PARAM.USER },
  mode: LIVE_MODE.SNAPSHOT,
  parts: {
    runs: liveRows({
      row: EffectSchema.Struct({
        ...runLiveRowSchema.fields,
        automationId: EffectSchema.String,
        automationName: EffectSchema.String,
      }),
      key: "id",
      order: LATEST_FIRED,
    }),
  },
});

export const AUTOMATION_RUNS_READ = liveRead({
  name: LIVE_READ.AUTOMATION_RUNS,
  path: HOSTED_SERVICE_PATH.LIVE_AUTOMATION_RUNS,
  params: {
    id: LIVE_PARAM.ID,
    workspaceId: LIVE_PARAM.SERVED,
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
  },
  mode: LIVE_MODE.SNAPSHOT,
  parts: { runs: liveRows({ row: runLiveRowSchema, key: "id", order: LATEST_FIRED }) },
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND),
});

export type AutomationRunsLiveAnswer = LiveReadAnswer<typeof AUTOMATION_RUNS_READ>;

export type AutomationsLiveRows = typeof AUTOMATIONS_READ.rows.Type;

export type AutomationRunsLiveRows = typeof AUTOMATION_RUNS_READ.rows.Type;

export type AutomationWorkspaceRunsLiveRows = typeof AUTOMATION_WORKSPACE_RUNS_READ.rows.Type;

type RunAgentRow = EffectSchema.Struct<typeof runAgentFields>["Type"];

function turnOf(row: RunAgentRow): StatusTurn | undefined {
  return row.turnId === null || row.turnStatus === null
    ? undefined
    : { status: row.turnStatus, cancelRequested: row.cancelRequested === true };
}

/** The agent's Start as the status rule reads it: when, whether it was started blank, and where its boot stands. */
function standingOf(row: RunAgentRow, createdAt: number, now: number): StatusStanding {
  return {
    createdAt,
    now,
    blank: row.agentBrief === AGENT_BRIEF.BLANK,
    boot: row.agentBootPhase,
  };
}

function runAgentOf(
  row: RunAgentRow,
  now: number,
  handedOn = false,
): AutomationRunSummary["agent"] {
  if (row.agentId === null || row.agentCreatedAt === null) return null;

  const status = handedOn
    ? AGENT_STATUS.COMPLETED
    : agentStatusAt(turnOf(row), standingOf(row, row.agentCreatedAt, now));

  const failureReason =
    status === AGENT_STATUS.FAILED && row.failureWord !== null ? row.failureWord : undefined;

  return {
    id: row.agentId,
    title: row.agentTitle,
    status,
    ownKey: row.ownKey === true,
    ...(failureReason === undefined ? undefined : { failureReason }),
  };
}

function clockEdgeOf(row: RunAgentRow, now: number): number | undefined {
  if (row.agentCreatedAt === null) return undefined;

  return statusClockEdge(turnOf(row), standingOf(row, row.agentCreatedAt, now));
}

function earliest(edges: readonly (number | undefined)[]): number | undefined {
  const standing = edges.filter((edge): edge is number => edge !== undefined);

  return standing.length === 0 ? undefined : Math.min(...standing);
}

/**
 * The runs whose agent a later run took up again, newest first in, which
 * read as completed: the agent's own status is the newest run's to say.
 */
export function handedOnRuns(
  rows: readonly { readonly id: string; readonly agentId: string | null }[],
): ReadonlySet<string> {
  const taken = new Set<string>();
  const handedOn = new Set<string>();

  for (const row of rows) {
    if (row.agentId === null) continue;

    if (taken.has(row.agentId)) handedOn.add(row.id);
    taken.add(row.agentId);
  }

  return handedOn;
}

function lastRunOf(
  row: typeof automationLiveRowSchema.Type,
  now: number,
): AutomationRunSummary | null {
  if (
    row.runId === null ||
    row.runFiring === null ||
    row.runStatus === null ||
    row.runFiredAt === null
  ) {
    return null;
  }

  return {
    id: row.runId,
    firing: row.runFiring,
    status: row.runStatus,
    reason: row.runReason,
    agent: runAgentOf(row, now),
    firedAt: row.runFiredAt,
    settledAt: row.runSettledAt,
  };
}

export function withWebhookUrl(
  serviceBaseUrl: string,
  automation: AutomationSummary,
): AutomationSummary {
  if (automation.trigger.kind !== AUTOMATION_TRIGGER.WEBHOOK) return automation;

  return { ...automation, webhookUrl: `${serviceBaseUrl}${automationWebhookPath(automation.id)}` };
}

function runsOnOfRow(row: {
  readonly runsOnMachine?: string | null;
  readonly runsOnDeviceId?: string | null;
}): AgentRunsOnRequest | null {
  if (row.runsOnMachine === AGENT_MACHINE.VERCEL) return { machine: AGENT_MACHINE.VERCEL };

  if (
    row.runsOnMachine === AGENT_MACHINE.DEVICE &&
    row.runsOnDeviceId !== null &&
    row.runsOnDeviceId !== undefined
  ) {
    return { machine: AGENT_MACHINE.DEVICE, deviceId: row.runsOnDeviceId };
  }

  return null;
}

export function automationsOfLiveRows(
  rows: AutomationsLiveRows,
  now: number,
  serviceBaseUrl: string,
): readonly AutomationSummary[] {
  return orderedLiveRows(AUTOMATIONS_READ.parts.automations, rows.automations).map((row) =>
    withWebhookUrl(serviceBaseUrl, {
      id: row.id,
      taskId: row.taskId,
      taskName: row.taskName,
      ...(row.organizationId === null ? undefined : { workspaceId: row.organizationId }),
      name: row.name,
      enabled: row.enabled,
      pausedReason: null,
      trigger: row.trigger,
      action: row.action,
      ...(row.guards === undefined ? undefined : { guards: row.guards }),
      nextRunAt: row.nextRunAt,
      lastRun: lastRunOf(row, now),
      createdAt: row.createdAt,
      ...(row.updatedAt === undefined ? undefined : { updatedAt: row.updatedAt }),
      scope: row.scope,
      repositories:
        row.repositories.length === 0 && row.taskRepository !== null
          ? [row.taskRepository]
          : row.repositories,
      target:
        row.targetKind === AUTOMATION_TARGET.SAME_AGENT
          ? { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: row.targetAgentId }
          : { kind: AUTOMATION_TARGET.NEW_AGENT },
      archiveSuccessful: row.archiveSuccessful,
      slackDelivery: row.slackDelivery,
      preset: row.preset,
      runsOn: runsOnOfRow(row),
      mine: row.mine,
      creatorId: row.userId,
    }),
  );
}

export function automationRunsOfLiveRows(
  rows: AutomationRunsLiveRows,
  now: number,
): readonly AutomationRunSummary[] {
  const runs = orderedLiveRows(AUTOMATION_RUNS_READ.parts.runs, rows.runs);
  const handedOn = handedOnRuns(runs);

  return runs.map((row) => ({
    id: row.id,
    firing: row.firing,
    status: row.status,
    reason: row.reason,
    agent: runAgentOf(row, now, handedOn.has(row.id)),
    firedAt: row.firedAt,
    settledAt: row.settledAt,
  }));
}

export function automationWorkspaceRunsOfLiveRows(
  rows: AutomationWorkspaceRunsLiveRows,
  now: number,
): readonly AutomationWorkspaceRun[] {
  const runs = orderedLiveRows(AUTOMATION_WORKSPACE_RUNS_READ.parts.runs, rows.runs);
  const handedOn = handedOnRuns(runs);

  return runs.map((row) => ({
    id: row.id,
    firing: row.firing,
    status: row.status,
    reason: row.reason,
    agent: runAgentOf(row, now, handedOn.has(row.id)),
    firedAt: row.firedAt,
    settledAt: row.settledAt,
    automation: { id: row.automationId, name: row.automationName },
  }));
}

export function automationsGraceEdge(rows: AutomationsLiveRows, now: number): number | undefined {
  return earliest(rows.automations.map((row) => clockEdgeOf(row, now)));
}

export function automationRunsGraceEdge(
  rows: AutomationRunsLiveRows,
  now: number,
): number | undefined {
  return earliest(rows.runs.map((row) => clockEdgeOf(row, now)));
}

export function automationWorkspaceRunsGraceEdge(
  rows: AutomationWorkspaceRunsLiveRows,
  now: number,
): number | undefined {
  return earliest(rows.runs.map((row) => clockEdgeOf(row, now)));
}
