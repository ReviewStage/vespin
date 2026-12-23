import { storedRunsOn } from "@repo/features/account-preferences-live";
import { BOOT_PHASE } from "@repo/features/agent-boot";
import { STARTING_GRACE_MILLIS } from "@repo/features/agent-status";
import { AGENT_BRIEF, AGENT_MACHINE, type AgentRunsOnRequest } from "@repo/features/agent-wire";
import type { StoredAutomationPreset } from "@repo/features/automation-presets";
import {
  AUTOMATION_BOUNDS,
  AUTOMATION_FIRING,
  AUTOMATION_PAUSED_REASON,
  AUTOMATION_RUN_REASON,
  AUTOMATION_RUN_STATUS,
  AUTOMATION_SCOPE,
  AUTOMATION_TARGET,
  AUTOMATION_TRIGGER,
  type AutomationAction,
  type AutomationFiring,
  type AutomationGuards,
  type AutomationRunReason,
  type AutomationRunStatus,
  type AutomationScope,
  type AutomationTarget,
  type AutomationTrigger,
  automationActionSchema,
  automationFiringSchema,
  automationGuardsSchema,
  automationRunReasonSchema,
  automationRunStatusSchema,
  automationScopeSchema,
  automationTargetKindSchema,
  automationTriggerSchema,
  type GitHubTriggerEvent,
} from "@repo/features/automation-wire";
import type { TriggerEvent, TriggerProvider } from "@repo/features/trigger-catalog";
import { failureKind } from "@repo/runtime/effect";
import { TURN_STATUS, TURN_UNFINISHED } from "@repo/wire";
import {
  and,
  asc,
  type Column,
  desc,
  eq,
  exists,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  not,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Array as Arr, DateTime, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, queryBuilder } from "../core/query.js";
import { findRowOption, findRows, type RowOf, type SelectedRow } from "../core/rows.js";
import { CURRENT_TXID } from "../core/txid.js";
import { agentTable } from "../schemas/agent.js";
import { agentBootTable } from "../schemas/agent-boot.js";
import { member } from "../schemas/auth.js";
import { automation, automationRun } from "../schemas/automation.js";
import { memberPresence } from "../schemas/presence.js";
import { conversations, turns } from "../schemas/storage.js";
import { BootPhaseColumnSchema } from "./agent-boot-store.js";
import { AGENT_BRIEF_OF_ROW, noOpenInboxItem, noOpenPullRequest } from "./agent-store.js";
import { InstantColumnSchema } from "./columns.js";
import type { TaskStoreEffect, TaskStoreFailure } from "./task-store.js";
import {
  AGENT_PRIVATE_MANAGER_ID,
  agentReadableBy,
  agentVisibleTo,
  isWorkspaceMember,
  managingRole,
  memberOfManager,
} from "./workspace-store.js";

const MAX_RUNS_READ = AUTOMATION_BOUNDS.MAX_RUNS_READ;

const AUTOMATION_ROW_DECODERS = {
  trigger: automationTriggerSchema,
  action: automationActionSchema,
  guards: automationGuardsSchema,
  repositories: Schema.Array(Schema.String),
};

export type Automation = RowOf<typeof findAutomations>;

export const AUTOMATION_COLUMNS = {
  id: automation.id,
  userId: automation.userId,
  name: automation.name,
  enabled: automation.enabled,
  pausedFor: automation.pausedFor,
  trigger: automation.trigger,
  action: automation.action,
  guards: automation.guards,
  nextRunAt: automation.nextRunAt,
  organizationId: automation.organizationId,
  scope: automation.scope,
  repositories: automation.repositories,
  targetKind: automation.targetKind,
  targetAgentId: automation.targetAgentId,
  privateManagerId: automation.privateManagerId,
  archiveSuccessful: automation.archiveSuccessful,
  preset: automation.preset,
  runsOnMachine: automation.runsOnMachine,
  runsOnDeviceId: automation.runsOnDeviceId,
  createdAt: automation.createdAt,
  updatedAt: automation.updatedAt,
};

export function automationRunsOn(made: Automation): AgentRunsOnRequest | null {
  return storedRunsOn(made) ?? null;
}

function runsOnColumns(runsOn: AgentRunsOnRequest | null) {
  return {
    runsOnMachine: runsOn?.machine ?? null,
    runsOnDeviceId: runsOn?.machine === AGENT_MACHINE.DEVICE ? runsOn.deviceId : null,
  };
}

function targetColumns(target: AutomationTarget) {
  return {
    targetKind: target.kind,
    targetAgentId: target.kind === AUTOMATION_TARGET.SAME_AGENT ? target.agentId : null,
  };
}

export interface NewAutomation {
  readonly id?: string;
  readonly organizationId: string;
  readonly repositories?: readonly string[] | undefined;
  readonly name: string;
  readonly trigger: AutomationTrigger;
  readonly action: AutomationAction;
  readonly guards: AutomationGuards;
  readonly nextRunAt: Date | null;
  readonly webhookSecretHash: string | null;
  readonly scope?: AutomationScope;
  readonly target?: AutomationTarget;
  readonly privateManagerId?: string | null;
  readonly archiveSuccessful?: boolean;
  readonly preset?: StoredAutomationPreset | null;
  readonly runsOn?: AgentRunsOnRequest | null;
}

export interface AutomationChanges {
  readonly name?: string;
  readonly enabled?: boolean;
  readonly trigger?: AutomationTrigger;
  readonly action?: AutomationAction;
  readonly guards?: AutomationGuards;
  readonly nextRunAt?: Date | null;
  readonly webhookSecretHash?: string | null;
  readonly scope?: AutomationScope;
  readonly repositories?: readonly string[];
  readonly target?: AutomationTarget;
  readonly archiveSuccessful?: boolean;
  readonly runsOn?: AgentRunsOnRequest | null;
}

const RUN_ROW_DECODERS = {
  firing: automationFiringSchema,
};

export type AutomationRun = SelectedRow<typeof RUN_COLUMNS, typeof RUN_ROW_DECODERS>;

type RunStanding = Readonly<Record<"status" | "claimedAt", Column>>;

export function runClaimed(run: RunStanding): SQL {
  return sql`(${run.status} = ${AUTOMATION_RUN_STATUS.STARTED} and ${run.claimedAt} is not null)`;
}

export function runStarted(run: RunStanding): SQL {
  return sql`(${run.status} = ${AUTOMATION_RUN_STATUS.STARTED} and ${run.claimedAt} is null)`;
}

export function servedRunStatus(run: RunStanding): SQL<AutomationRunStatus> {
  return sql<AutomationRunStatus>`case when ${runClaimed(run)} then ${AUTOMATION_RUN_STATUS.QUEUED} else ${run.status} end`;
}

export function servedRunSettledAt(run: RunStanding & { readonly settledAt: Column }) {
  return sql<Date | null>`case when ${runClaimed(run)} then null else ${run.settledAt} end`.mapWith(
    automationRun.settledAt,
  );
}

const RUN_COLUMNS = {
  id: automationRun.id,
  automationId: automationRun.automationId,
  firing: automationRun.firing,
  status: automationRun.status,
  reason: automationRun.reason,
  agentId: automationRun.agentId,
  firedAt: automationRun.firedAt,
  settledAt: automationRun.settledAt,
};

export type QueuedRun = RowOf<typeof findRunToAct>;

const QUEUED_RUN_COLUMNS = {
  ...RUN_COLUMNS,
  payload: automationRun.payload,
  retryOf: automationRun.retryOf,
};

export interface NewAutomationRun {
  readonly dedupeKey: string;
  readonly firing: AutomationFiring;
  readonly firedAt: Date;
  readonly payload?: string;
  readonly retryOf?: string;
}

export type AutomationRunOutcome =
  | { readonly status: typeof AUTOMATION_RUN_STATUS.STARTED; readonly agentId: string }
  | {
      readonly status: Exclude<
        AutomationRunStatus,
        typeof AUTOMATION_RUN_STATUS.STARTED | typeof AUTOMATION_RUN_STATUS.QUEUED
      >;
      readonly reason: AutomationRunReason;
    };

const AutomationKeySchema = Schema.Struct({ userId: Schema.String, id: Schema.String });

export const AUTOMATION_ACCESS = {
  READ: "read",
  CHANGE: "change",
  TOGGLE: "toggle",
  RUN: "run",
  DELETE: "delete",
  TAKE_OVER: "take-over",
} as const;

export type AutomationAccess = (typeof AUTOMATION_ACCESS)[keyof typeof AUTOMATION_ACCESS];

const automationAccessSchema = Schema.Literals(Object.values(AUTOMATION_ACCESS));

function memberOfAutomationWorkspace(
  userId: string | typeof automation.userId,
  managing = false,
): SQL {
  return exists(
    queryBuilder
      .select({ id: member.id })
      .from(member)
      .where(
        and(
          eq(member.organizationId, automation.organizationId),
          eq(member.userId, userId),
          managing ? managingRole() : undefined,
        ),
      ),
  );
}

const laterRun = alias(automationRun, "later_run");

export function failedRunToldTo(userId: string): SQL | undefined {
  return and(
    eq(automationRun.status, AUTOMATION_RUN_STATUS.FAILED),
    not(
      exists(
        queryBuilder
          .select({ id: laterRun.id })
          .from(laterRun)
          .where(
            and(
              eq(laterRun.automationId, automationRun.automationId),
              or(isNotNull(laterRun.agentId), runStarted(laterRun)),
              gt(laterRun.firedAt, automationRun.firedAt),
            ),
          ),
      ),
    ),
    or(
      and(eq(automation.userId, userId), memberOfAutomationWorkspace(userId)),
      and(
        memberOfAutomationWorkspace(userId, true),
        not(memberOfAutomationWorkspace(automation.userId)),
        eq(automationRun.reason, AUTOMATION_RUN_REASON.CREATOR_LEFT),
      ),
    ),
    privateAutomationReadableBy(userId),
  );
}

function privateAutomationReadableBy(userId: string | typeof automation.userId): SQL {
  const targetReadable = exists(
    queryBuilder
      .select({ id: agentTable.id })
      .from(agentTable)
      .where(and(eq(agentTable.id, automation.targetAgentId), agentReadableBy(userId))),
  );

  const managerJoined = memberOfManager(userId, automation.privateManagerId);

  return sql`((${isNull(automation.privateManagerId)} or ${managerJoined}) and (${isNull(automation.targetAgentId)} or ${targetReadable}))`;
}

function allowedTo(userId: string, access: AutomationAccess, id?: string): SQL | undefined {
  const rule =
    access === AUTOMATION_ACCESS.TAKE_OVER
      ? and(
          memberOfAutomationWorkspace(userId, true),
          not(memberOfAutomationWorkspace(automation.userId)),
        )
      : undefined;

  return and(
    id === undefined ? undefined : eq(automation.id, id),
    memberOfAutomationWorkspace(userId),
    privateAutomationReadableBy(userId),
    rule,
  );
}

export function automationReadableBy(userId: string): SQL | undefined {
  return allowedTo(userId, AUTOMATION_ACCESS.READ);
}

function triggerColumns(
  trigger: AutomationTrigger,
  nextRunAt: Date | null | undefined,
  webhookSecretHash: string | null | undefined,
) {
  return {
    triggerKind: trigger.kind,
    trigger,
    nextRunAt: trigger.kind === AUTOMATION_TRIGGER.SCHEDULE ? (nextRunAt ?? null) : null,
    webhookSecretHash:
      trigger.kind === AUTOMATION_TRIGGER.WEBHOOK ? (webhookSecretHash ?? null) : null,
  };
}

const WrittenSchema = Schema.Struct({ id: Schema.String, txid: Schema.String });

const COMMITTED_AUTOMATION_COLUMNS = {
  ...AUTOMATION_COLUMNS,
  txid: CURRENT_TXID,
};

const insertAutomation = findRowOption({
  Request: Schema.Struct({
    id: Schema.optionalKey(Schema.String),
    userId: Schema.String,
    name: Schema.String,
    trigger: automationTriggerSchema,
    action: automationActionSchema,
    guards: automationGuardsSchema,
    nextRunAt: Schema.NullOr(Schema.Date),
    webhookSecretHash: Schema.NullOr(Schema.String),
    organizationId: Schema.String,
    repositories: Schema.Array(Schema.String),
    scope: automationScopeSchema,
    targetKind: automationTargetKindSchema,
    targetAgentId: Schema.NullOr(Schema.String),
    privateManagerId: Schema.NullOr(Schema.String),
    archiveSuccessful: Schema.Boolean,
    preset: Schema.NullOr(Schema.String),
    runsOnMachine: Schema.NullOr(Schema.Literals(Object.values(AGENT_MACHINE))),
    runsOnDeviceId: Schema.NullOr(Schema.String),
    now: Schema.Date,
  }),
  decode: AUTOMATION_ROW_DECODERS,
  execute: (row) =>
    Database.use((db) =>
      db
        .insert(automation)
        .values({
          ...(row.id === undefined ? undefined : { id: row.id }),
          userId: row.userId,
          organizationId: row.organizationId,
          repositories: row.repositories,
          scope: row.scope,
          targetKind: row.targetKind,
          targetAgentId: row.targetAgentId,
          privateManagerId: row.privateManagerId,
          archiveSuccessful: row.archiveSuccessful,
          preset: row.preset,
          runsOnMachine: row.runsOnMachine,
          runsOnDeviceId: row.runsOnDeviceId,
          name: row.name,
          enabled: true,
          ...triggerColumns(row.trigger, row.nextRunAt, row.webhookSecretHash),
          action: row.action,
          guards: row.guards,
          createdAt: row.now,
          updatedAt: row.now,
        })
        .onConflictDoNothing({ target: automation.id })
        .returning(COMMITTED_AUTOMATION_COLUMNS),
    ),
});

const findAutomations = findRows({
  Request: Schema.Struct({
    userId: Schema.String,
    organizationId: Schema.NullOr(Schema.String),
  }),
  decode: AUTOMATION_ROW_DECODERS,
  execute: ({ userId, organizationId }) =>
    Database.use((db) =>
      db
        .select(AUTOMATION_COLUMNS)
        .from(automation)
        .where(
          and(
            allowedTo(userId, AUTOMATION_ACCESS.READ),
            organizationId === null ? undefined : eq(automation.organizationId, organizationId),
          ),
        )
        .orderBy(desc(automation.createdAt), desc(automation.id)),
    ),
});

const findAutomation = findRowOption({
  Request: Schema.Struct({ ...AutomationKeySchema.fields, access: automationAccessSchema }),
  decode: AUTOMATION_ROW_DECODERS,
  execute: ({ userId, id, access }) =>
    Database.use((db) =>
      db
        .select(AUTOMATION_COLUMNS)
        .from(automation)
        .where(allowedTo(userId, access, id)),
    ),
});

const writeAutomation = findRowOption({
  Request: Schema.Struct({
    ...AutomationKeySchema.fields,
    access: automationAccessSchema,
    name: Schema.optionalKey(Schema.String),
    enabled: Schema.optionalKey(Schema.Boolean),
    trigger: Schema.optionalKey(automationTriggerSchema),
    action: Schema.optionalKey(automationActionSchema),
    guards: Schema.optionalKey(automationGuardsSchema),
    nextRunAt: Schema.optionalKey(Schema.NullOr(Schema.Date)),
    webhookSecretHash: Schema.optionalKey(Schema.NullOr(Schema.String)),
    scope: Schema.optionalKey(automationScopeSchema),
    repositories: Schema.optionalKey(Schema.Array(Schema.String)),
    targetKind: Schema.optionalKey(automationTargetKindSchema),
    targetAgentId: Schema.optionalKey(Schema.NullOr(Schema.String)),
    archiveSuccessful: Schema.optionalKey(Schema.Boolean),
    runsOnMachine: Schema.optionalKey(Schema.NullOr(Schema.Literals(Object.values(AGENT_MACHINE)))),
    runsOnDeviceId: Schema.optionalKey(Schema.NullOr(Schema.String)),
    now: Schema.Date,
  }),
  decode: AUTOMATION_ROW_DECODERS,
  execute: ({ userId, id, access, now, trigger, nextRunAt, webhookSecretHash, ...changes }) =>
    Database.use((db) =>
      db
        .update(automation)
        .set({
          ...changes,
          ...(changes.enabled === undefined ? undefined : { pausedFor: null }),
          ...(nextRunAt === undefined ? undefined : { nextRunAt }),
          ...(webhookSecretHash === undefined ? undefined : { webhookSecretHash }),
          ...(trigger === undefined
            ? undefined
            : triggerColumns(trigger, nextRunAt, webhookSecretHash)),
          updatedAt: now,
        })
        .where(allowedTo(userId, access, id))
        .returning(COMMITTED_AUTOMATION_COLUMNS),
    ),
});

const writeTakenOver = findRowOption({
  Request: Schema.Struct({ userId: Schema.String, id: Schema.String, now: Schema.Date }),
  decode: AUTOMATION_ROW_DECODERS,
  execute: ({ userId, id, now }) =>
    Database.use((db) =>
      db
        .update(automation)
        .set({
          userId,
          enabled: false,
          runsOnMachine: sql`case when ${automation.runsOnMachine} = ${AGENT_MACHINE.DEVICE} then null else ${automation.runsOnMachine} end`,
          runsOnDeviceId: null,
          updatedAt: now,
        })
        .where(allowedTo(userId, AUTOMATION_ACCESS.TAKE_OVER, id))
        .returning(COMMITTED_AUTOMATION_COLUMNS),
    ),
});

const removeAutomation = SqlSchema.findAll({
  Request: AutomationKeySchema,
  Result: WrittenSchema,
  execute: ({ userId, id }) =>
    Database.use((db) =>
      db
        .delete(automation)
        .where(allowedTo(userId, AUTOMATION_ACCESS.DELETE, id))
        .returning({ id: automation.id, txid: CURRENT_TXID }),
    ),
});

const insertRun = findRows({
  Request: Schema.Struct({
    automationId: Schema.String,
    userId: Schema.String,
    dedupeKey: Schema.String,
    firing: automationFiringSchema,
    payload: Schema.NullOr(Schema.String),
    firedAt: Schema.Date,
    retryOf: Schema.NullOr(Schema.String),
  }),
  decode: RUN_ROW_DECODERS,
  execute: (row) =>
    Database.use((db) =>
      db
        .insert(automationRun)
        .values({ ...row, status: AUTOMATION_RUN_STATUS.QUEUED })
        .onConflictDoNothing({ target: [automationRun.automationId, automationRun.dedupeKey] })
        .returning({ ...QUEUED_RUN_COLUMNS, txid: CURRENT_TXID }),
    ),
});

const writeRunOutcome = SqlSchema.findAll({
  Request: Schema.Struct({
    id: Schema.String,
    status: automationRunStatusSchema,
    reason: Schema.NullOr(automationRunReasonSchema),
    agentId: Schema.NullOr(Schema.String),
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ id, status, reason, agentId, now }) =>
    Database.use((db) =>
      db
        .update(automationRun)
        .set({ status, reason, agentId, settledAt: now })
        .where(
          and(eq(automationRun.id, id), eq(automationRun.status, AUTOMATION_RUN_STATUS.QUEUED)),
        )
        .returning({ id: automationRun.id }),
    ),
});

export type AutomationRunInHistory = RowOf<typeof findRuns>;

function historyOf(userId: string, automationId: string): SQL {
  return inArray(
    automationRun.automationId,
    queryBuilder
      .select({ id: automation.id })
      .from(automation)
      .where(allowedTo(userId, AUTOMATION_ACCESS.READ, automationId)),
  );
}

const HISTORY_COLUMNS = {
  ...RUN_COLUMNS,
  status: servedRunStatus(automationRun),
  settledAt: servedRunSettledAt(automationRun),
  agentConversationId: agentTable.conversationId,
  agentTitle: agentTable.title,
  agentCreatedAt: agentTable.createdAt,
  agentBrief: AGENT_BRIEF_OF_ROW,
  agentUserId: agentTable.userId,
};

const findRuns = findRows({
  Request: Schema.Struct({ userId: Schema.String, automationId: Schema.String, limit: Schema.Int }),
  decode: RUN_ROW_DECODERS,
  execute: ({ userId, automationId, limit }) =>
    Database.use((db) =>
      db
        .select(HISTORY_COLUMNS)
        .from(automationRun)
        .leftJoin(agentTable, and(eq(agentTable.id, automationRun.agentId), agentVisibleTo(userId)))
        .where(historyOf(userId, automationId))
        .orderBy(desc(automationRun.firedAt), desc(automationRun.id))
        .limit(limit),
    ),
});

const cursorRun = alias(automationRun, "cursor_run");

const findRunsBefore = findRows({
  Request: Schema.Struct({
    userId: Schema.String,
    automationId: Schema.String,
    before: Schema.String,
    limit: Schema.Int,
  }),
  decode: RUN_ROW_DECODERS,
  execute: ({ userId, automationId, before, limit }) =>
    Database.use((db) =>
      db
        .select(HISTORY_COLUMNS)
        .from(automationRun)
        .innerJoin(
          cursorRun,
          and(eq(cursorRun.id, before), eq(cursorRun.automationId, automationRun.automationId)),
        )
        .leftJoin(agentTable, and(eq(agentTable.id, automationRun.agentId), agentVisibleTo(userId)))
        .where(
          and(
            historyOf(userId, automationId),
            sql`(${automationRun.firedAt}, ${automationRun.id}) < (${cursorRun.firedAt}, ${cursorRun.id})`,
          ),
        )
        .orderBy(desc(automationRun.firedAt), desc(automationRun.id))
        .limit(limit),
    ),
});

export type AutomationRunInWorkspace = RowOf<typeof findWorkspaceRunsBefore>;

const RUN_FIRED_DAY = sql<string>`to_char(${automationRun.firedAt} at time zone 'UTC', 'YYYY-MM-DD')`;

const DailyAutomationRunSchema = Schema.Struct({
  day: Schema.String,
  succeeded: Schema.Number,
  failed: Schema.Number,
  skipped: Schema.Number,
  inProgress: Schema.Number,
});

export type DailyAutomationRun = typeof DailyAutomationRunSchema.Type;

const laterAgentRun = alias(automationRun, "later_agent_run");

const findDailyRuns = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    automationId: Schema.String,
    from: Schema.Date,
    to: Schema.Date,
  }),
  Result: DailyAutomationRunSchema,
  execute: ({ userId, automationId, from, to }) =>
    Database.use((db) => {
      const latestTurn = queryBuilder
        .select({
          id: turns.id,
          status: turns.status,
          cancelRequestedAt: turns.cancelRequestedAt,
        })
        .from(turns)
        .where(eq(turns.conversationId, agentTable.conversationId))
        .orderBy(desc(turns.queuedAt), desc(turns.id))
        .limit(1)
        .as("latest_turn");

      const handedOn = exists(
        queryBuilder
          .select({ id: laterAgentRun.id })
          .from(laterAgentRun)
          .where(
            and(
              eq(laterAgentRun.agentId, automationRun.agentId),
              sql`(${laterAgentRun.firedAt}, ${laterAgentRun.id}) > (${automationRun.firedAt}, ${automationRun.id})`,
            ),
          ),
      );

      const unfinishedTurn = sql`${latestTurn.status} in (${sql.join(
        TURN_UNFINISHED.map((each) => sql`${each}`),
        sql`, `,
      )})`;

      const bootStarting = sql`${agentBootTable.phase} in (${sql.join(
        [BOOT_PHASE.STARTING, BOOT_PHASE.BUILDING, BOOT_PHASE.HANDING_OFF].map(
          (each) => sql`${each}`,
        ),
        sql`, `,
      )})`;

      const bootFailed = eq(agentBootTable.phase, BOOT_PHASE.FAILED);

      const startupGraceEnd = sql`${agentTable.createdAt} + (${STARTING_GRACE_MILLIS} * interval '1 millisecond')`;

      const withinGrace = and(isNull(agentBootTable.phase), sql`now() < ${startupGraceEnd}`);

      const pastGrace = and(isNull(agentBootTable.phase), sql`now() >= ${startupGraceEnd}`);

      const startedActive = and(runStarted(automationRun), not(handedOn));

      const startedInProgress = and(
        startedActive,
        or(
          and(isNotNull(latestTurn.id), unfinishedTurn, isNull(latestTurn.cancelRequestedAt)),
          and(isNull(latestTurn.id), isNotNull(agentTable.id), or(bootStarting, withinGrace)),
        ),
      );

      const startedFailed = and(
        startedActive,
        or(
          and(isNotNull(latestTurn.id), eq(latestTurn.status, TURN_STATUS.FAILED)),
          and(isNull(latestTurn.id), isNotNull(agentTable.id), or(bootFailed, pastGrace)),
        ),
      );

      const isSkipped = eq(automationRun.status, AUTOMATION_RUN_STATUS.SKIPPED);

      const isInProgress = or(
        eq(automationRun.status, AUTOMATION_RUN_STATUS.QUEUED),
        runClaimed(automationRun),
        startedInProgress,
      );

      const isFailed = or(eq(automationRun.status, AUTOMATION_RUN_STATUS.FAILED), startedFailed);

      const isSucceeded = and(
        runStarted(automationRun),
        sql`not coalesce(${startedInProgress}, false)`,
        sql`not coalesce(${startedFailed}, false)`,
      );

      return db
        .select({
          day: RUN_FIRED_DAY,
          succeeded: sql<number>`count(*) filter (where ${isSucceeded})::int`,
          failed: sql<number>`count(*) filter (where ${isFailed})::int`,
          skipped: sql<number>`count(*) filter (where ${isSkipped})::int`,
          inProgress: sql<number>`count(*) filter (where ${isInProgress})::int`,
        })
        .from(automationRun)
        .leftJoin(agentTable, and(eq(agentTable.id, automationRun.agentId), agentVisibleTo(userId)))
        .leftJoin(agentBootTable, eq(agentBootTable.agentId, agentTable.id))
        .leftJoinLateral(latestTurn, sql`true`)
        .where(
          and(
            historyOf(userId, automationId),
            gte(automationRun.firedAt, from),
            lt(automationRun.firedAt, to),
          ),
        )
        .groupBy(RUN_FIRED_DAY)
        .orderBy(asc(RUN_FIRED_DAY));
    }),
});

const findWorkspaceRunsBefore = findRows({
  Request: Schema.Struct({
    userId: Schema.String,
    workspaceId: Schema.String,
    before: Schema.String,
    limit: Schema.Int,
  }),
  decode: RUN_ROW_DECODERS,
  execute: ({ userId, workspaceId, before, limit }) =>
    Database.use((db) => {
      const readable = and(
        allowedTo(userId, AUTOMATION_ACCESS.READ),
        eq(automation.organizationId, workspaceId),
      );

      const cursorReadable = inArray(
        cursorRun.automationId,
        queryBuilder.select({ id: automation.id }).from(automation).where(readable),
      );

      return db
        .select({ ...HISTORY_COLUMNS, automationName: automation.name })
        .from(automationRun)
        .innerJoin(automation, eq(automation.id, automationRun.automationId))
        .innerJoin(cursorRun, and(eq(cursorRun.id, before), cursorReadable))
        .leftJoin(agentTable, and(eq(agentTable.id, automationRun.agentId), agentVisibleTo(userId)))
        .where(
          and(
            readable,
            sql`(${automationRun.firedAt}, ${automationRun.id}) < (${cursorRun.firedAt}, ${cursorRun.id})`,
          ),
        )
        .orderBy(desc(automationRun.firedAt), desc(automationRun.id))
        .limit(limit);
    }),
});

const findRunByKey = findRowOption({
  Request: Schema.Struct({
    userId: Schema.String,
    automationId: Schema.String,
    dedupeKey: Schema.String,
  }),
  decode: RUN_ROW_DECODERS,
  execute: ({ userId, automationId, dedupeKey }) =>
    Database.use((db) =>
      db
        .select(HISTORY_COLUMNS)
        .from(automationRun)
        .leftJoin(agentTable, and(eq(agentTable.id, automationRun.agentId), agentVisibleTo(userId)))
        .where(and(historyOf(userId, automationId), eq(automationRun.dedupeKey, dedupeKey))),
    ),
});

const findRunPayload = findRowOption({
  Request: Schema.Struct({
    userId: Schema.String,
    automationId: Schema.String,
    runId: Schema.String,
  }),
  execute: ({ userId, automationId, runId }) =>
    Database.use((db) =>
      db
        .select({ payload: automationRun.payload })
        .from(automationRun)
        .where(
          and(
            historyOf(userId, automationId),
            eq(automationRun.id, runId),
            sql`${automationRun.firing}->>'kind' = ${AUTOMATION_FIRING.WEBHOOK}`,
          ),
        ),
    ),
});

const writeNextRun = SqlSchema.void({
  Request: Schema.Struct({ id: Schema.String, nextRunAt: Schema.NullOr(Schema.Date) }),
  execute: ({ id, nextRunAt }) =>
    Database.use((db) => db.update(automation).set({ nextRunAt }).where(eq(automation.id, id))),
});

const writeSpent = SqlSchema.void({
  Request: Schema.Struct({ id: Schema.String, at: Schema.String }),
  execute: ({ id, at }) =>
    Database.use((db) =>
      db
        .update(automation)
        .set({ enabled: false, nextRunAt: null })
        .where(
          and(
            eq(automation.id, id),
            eq(automation.enabled, true),
            sql`${automation.trigger}->>'at' = ${at}`,
          ),
        ),
    ),
});

const enabledPaused = (now: Date, which: SQL | undefined) =>
  Database.use((db) =>
    db
      .update(automation)
      .set({ enabled: false, updatedAt: now })
      .where(and(which, eq(automation.enabled, true)))
      .returning(AUTOMATION_COLUMNS),
  );

const writeLeaverPaused = findRows({
  Request: Schema.Struct({
    organizationId: Schema.String,
    userId: Schema.String,
    now: Schema.Date,
  }),
  decode: AUTOMATION_ROW_DECODERS,
  execute: ({ organizationId, userId, now }) =>
    enabledPaused(
      now,
      and(eq(automation.organizationId, organizationId), eq(automation.userId, userId)),
    ),
});

const writeManagerPaused = findRows({
  Request: Schema.Struct({ managerId: Schema.String, now: Schema.Date }),
  decode: AUTOMATION_ROW_DECODERS,
  execute: ({ managerId, now }) => enabledPaused(now, eq(automation.privateManagerId, managerId)),
});

const findAutomationToRun = findRowOption({
  Request: Schema.String,
  decode: AUTOMATION_ROW_DECODERS,
  execute: (id) =>
    Database.use((db) =>
      db.select(AUTOMATION_COLUMNS).from(automation).where(eq(automation.id, id)),
    ),
});

const findRunToAct = findRowOption({
  Request: Schema.Struct({ automationId: Schema.String, dedupeKey: Schema.String }),
  decode: RUN_ROW_DECODERS,
  execute: ({ automationId, dedupeKey }) =>
    Database.use((db) =>
      db
        .select(QUEUED_RUN_COLUMNS)
        .from(automationRun)
        .where(
          and(eq(automationRun.automationId, automationId), eq(automationRun.dedupeKey, dedupeKey)),
        ),
    ),
});

export type ScheduledAutomation = Pick<Automation, "id" | "organizationId" | "enabled" | "trigger">;

const ArchivableAgentSchema = Schema.Struct({
  runId: Schema.String,
  runTaskId: Schema.NullOr(Schema.String),
  userId: Schema.String,
  agentId: Schema.String,
  conversationId: Schema.String,
  createdAt: InstantColumnSchema,
  brief: Schema.Literals(Object.values(AGENT_BRIEF)),
  boot: BootPhaseColumnSchema,
  archivedAt: Schema.NullOr(InstantColumnSchema),
  conversationSeq: Schema.Number,
  runAgents: Schema.Number,
});

export type ArchivableRunAgent = typeof ArchivableAgentSchema.Type;

const runAgent = alias(agentTable, "run_agent");

const archivableAgentColumns = {
  runId: automationRun.id,
  runTaskId: automationRun.taskId,
  userId: agentTable.userId,
  agentId: agentTable.id,
  conversationId: agentTable.conversationId,
  createdAt: agentTable.createdAt,
  brief: AGENT_BRIEF_OF_ROW,
  boot: agentBootTable.phase,
  archivedAt: agentTable.archivedAt,
  conversationSeq: conversations.nextMessageSeq,
  runAgents: sql<number>`(${queryBuilder
    .select({ count: sql`count(*)::int` })
    .from(runAgent)
    .where(eq(runAgent.automationRunId, automationRun.id))})`,
};

const archivableAgent = and(
  eq(automation.archiveSuccessful, true),
  eq(automation.targetKind, AUTOMATION_TARGET.NEW_AGENT),
  eq(automationRun.status, AUTOMATION_RUN_STATUS.STARTED),
  isNull(automationRun.archiveSettledAt),
  exists(
    queryBuilder
      .select({ one: member.id })
      .from(member)
      .where(
        and(
          eq(member.userId, agentTable.userId),
          eq(member.organizationId, agentTable.organizationId),
        ),
      ),
  ),
  noOpenInboxItem,
  noOpenPullRequest,
);

const findRunArchivableAgentsOf = SqlSchema.findAll({
  Request: Schema.Struct({ agentId: Schema.String }),
  Result: ArchivableAgentSchema,
  execute: ({ agentId }) =>
    Database.use((db) =>
      db
        .select(archivableAgentColumns)
        .from(automationRun)
        .innerJoin(automation, eq(automation.id, automationRun.automationId))
        .innerJoin(agentTable, eq(agentTable.automationRunId, automationRun.id))
        .innerJoin(conversations, eq(conversations.id, agentTable.conversationId))
        .leftJoin(agentBootTable, eq(agentBootTable.agentId, agentTable.id))
        .where(
          and(
            archivableAgent,
            inArray(
              automationRun.id,
              queryBuilder
                .select({ runId: runAgent.automationRunId })
                .from(runAgent)
                .where(eq(runAgent.id, agentId)),
            ),
          ),
        )
        .orderBy(asc(agentTable.id)),
    ),
});

const lockAutomationRow = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ id: Schema.String }),
  execute: (id) =>
    Database.use((db) =>
      db.select({ id: automation.id }).from(automation).where(eq(automation.id, id)).for("update"),
    ),
});

const writeClaim = SqlSchema.findAll({
  Request: Schema.Struct({
    id: Schema.String,
    claimedAgentId: Schema.NullOr(Schema.String),
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ id, claimedAgentId, now }) =>
    Database.use((db) =>
      db
        .update(automationRun)
        .set({
          status: AUTOMATION_RUN_STATUS.STARTED,
          claimedAgentId,
          claimedAt: now,
          settledAt: now,
        })
        .where(
          and(eq(automationRun.id, id), eq(automationRun.status, AUTOMATION_RUN_STATUS.QUEUED)),
        )
        .returning({ id: automationRun.id }),
    ),
});

const writeAgent = SqlSchema.findAll({
  Request: Schema.Struct({
    id: Schema.String,
    agentId: Schema.String,
    reason: Schema.NullOr(automationRunReasonSchema),
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ id, agentId, reason, now }) =>
    Database.use((db) =>
      db
        .update(automationRun)
        .set({
          status: AUTOMATION_RUN_STATUS.STARTED,
          agentId,
          reason,
          claimedAt: null,
          settledAt: now,
        })
        .where(
          and(
            eq(automationRun.id, id),
            or(eq(automationRun.status, AUTOMATION_RUN_STATUS.QUEUED), runClaimed(automationRun)),
          ),
        )
        .returning({ id: automationRun.id }),
    ),
});

const writeAgentAdopted = SqlSchema.findAll({
  Request: Schema.Struct({
    id: Schema.String,
    held: Schema.NullOr(Schema.String),
    agentId: Schema.String,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ id, held, agentId }) =>
    Database.use((db) =>
      db
        .update(automation)
        .set({ targetAgentId: agentId })
        .where(
          and(
            eq(automation.id, id),
            eq(automation.targetKind, AUTOMATION_TARGET.SAME_AGENT),
            held === null ? isNull(automation.targetAgentId) : eq(automation.targetAgentId, held),
          ),
        )
        .returning({ id: automation.id }),
    ),
});

const writeClaimFailed = SqlSchema.findAll({
  Request: Schema.Struct({
    id: Schema.String,
    reason: automationRunReasonSchema,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ id, reason, now }) =>
    Database.use((db) =>
      db
        .update(automationRun)
        .set({ status: AUTOMATION_RUN_STATUS.FAILED, reason, claimedAt: null, settledAt: now })
        .where(and(eq(automationRun.id, id), runClaimed(automationRun)))
        .returning({ id: automationRun.id }),
    ),
});

const ListeningAutomationSchema = Schema.Struct({
  id: Schema.String,
  userId: Schema.String,
  trigger: automationTriggerSchema,
});

export type ListeningAutomation = typeof ListeningAutomationSchema.Type;

const StoredListeningRowSchema = Schema.Struct({
  ...ListeningAutomationSchema.fields,
  trigger: Schema.Unknown,
});

const decodeListening = Schema.decodeUnknownEffect(ListeningAutomationSchema);

const readableListening = Effect.fnUntraced(function* (
  rows: readonly (typeof StoredListeningRowSchema.Type)[],
) {
  const read = yield* Effect.forEach(rows, (row) =>
    decodeListening(row).pipe(
      Effect.asSome,
      Effect.catchTag("SchemaError", (failure) =>
        Effect.as(
          Effect.logWarning("a listening automation did not decode and was skipped", {
            automationId: row.id,
            failure: failureKind(failure),
          }),
          Option.none<ListeningAutomation>(),
        ),
      ),
    ),
  );

  return Arr.getSomes(read);
});

const findGithubAutomations = SqlSchema.findAll({
  Request: Schema.Struct({ repository: Schema.String, event: Schema.String }),
  Result: StoredListeningRowSchema,
  execute: ({ repository, event }) =>
    Database.use((db) =>
      db
        .select({ id: automation.id, userId: automation.userId, trigger: automation.trigger })
        .from(automation)
        .where(
          and(
            eq(automation.enabled, true),
            eq(automation.triggerKind, AUTOMATION_TRIGGER.GITHUB),
            sql`exists (select 1 from jsonb_array_elements_text(${automation.repositories}) as listed(name) where lower(listed.name) = lower(${repository}))`,
            sql`${automation.trigger}->>'event' = ${event}`,
            memberOfAutomationWorkspace(automation.userId),
          ),
        )
        .orderBy(asc(automation.createdAt), asc(automation.id)),
    ),
});

const ScheduledAutomationNameSchema = Schema.Struct({
  id: Schema.String,
  organizationId: Schema.String,
});

const findWorkspaceScheduledAutomations = SqlSchema.findAll({
  Request: Schema.String,
  Result: ScheduledAutomationNameSchema,
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select({ id: automation.id, organizationId: automation.organizationId })
        .from(automation)
        .where(
          and(
            eq(automation.organizationId, organizationId),
            eq(automation.triggerKind, AUTOMATION_TRIGGER.SCHEDULE),
          ),
        ),
    ),
});

const findAccountScheduledAutomations = SqlSchema.findAll({
  Request: Schema.String,
  Result: ScheduledAutomationNameSchema,
  execute: (userId) =>
    Database.use((db) =>
      db
        .select({ id: automation.id, organizationId: automation.organizationId })
        .from(automation)
        .where(
          and(
            eq(automation.userId, userId),
            eq(automation.triggerKind, AUTOMATION_TRIGGER.SCHEDULE),
          ),
        ),
    ),
});

const findIntegrationAutomations = SqlSchema.findAll({
  Request: Schema.Struct({
    organizationId: Schema.String,
    provider: Schema.String,
    event: Schema.String,
    limit: Schema.optional(Schema.Int),
  }),
  Result: StoredListeningRowSchema,
  execute: ({ organizationId, provider, event, limit }) =>
    Database.use((db) => {
      const query = db
        .select({ id: automation.id, userId: automation.userId, trigger: automation.trigger })
        .from(automation)
        .where(
          and(
            eq(automation.enabled, true),
            eq(automation.organizationId, organizationId),
            eq(automation.triggerKind, AUTOMATION_TRIGGER.INTEGRATION),
            sql`${automation.trigger}->>'provider' = ${provider}`,
            sql`${automation.trigger}->>'event' = ${event}`,
            memberOfAutomationWorkspace(automation.userId),
          ),
        )
        .orderBy(asc(automation.createdAt), asc(automation.id));

      return limit === undefined ? query : query.limit(limit);
    }),
});

const FAILED_RUN_ROW_DECODERS = {
  failedAt: InstantColumnSchema,
};

const findOwnFailedRuns = findRows({
  Request: Schema.Struct({ userId: Schema.String, since: Schema.Date }),
  decode: FAILED_RUN_ROW_DECODERS,
  execute: ({ userId, since }) =>
    Database.use((db) =>
      db
        .selectDistinctOn([automationRun.automationId], {
          id: automationRun.id,
          automationId: automationRun.automationId,
          automationName: automation.name,
          workspaceId: automation.organizationId,
          reason: automationRun.reason,
          failedAt: automationRun.settledAt,
        })
        .from(automationRun)
        .innerJoin(automation, eq(automation.id, automationRun.automationId))
        .where(and(failedRunToldTo(userId), gte(automationRun.settledAt, since)))
        .orderBy(
          asc(automationRun.automationId),
          desc(automationRun.settledAt),
          desc(automationRun.id),
        ),
    ),
});

export function createAutomation(
  userId: string,
  made: NewAutomation,
): TaskStoreEffect<Option.Option<Automation>> {
  return Effect.map(createAutomationCommitted(userId, made), Option.map(automationOf));
}

export interface AutomationCommitted {
  readonly automation: Automation;
  readonly txid: string;
}

function automationOf({ automation: written }: AutomationCommitted): Automation {
  return written;
}

function committedOf({ txid, ...written }: RowOf<typeof insertAutomation>): AutomationCommitted {
  return { automation: written, txid };
}

const findTargetPrivateManager = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ privateManagerId: Schema.NullOr(Schema.String) }),
  execute: (agentId) =>
    Database.use((db) =>
      db
        .select({ privateManagerId: AGENT_PRIVATE_MANAGER_ID })
        .from(agentTable)
        .where(eq(agentTable.id, agentId)),
    ),
});

function privateManagerOfTarget(
  target: AutomationTarget | undefined,
): TaskStoreEffect<string | null | undefined> {
  if (target?.kind !== AUTOMATION_TARGET.SAME_AGENT || target.agentId === null) {
    return Effect.succeed(undefined);
  }

  return Effect.map(
    findTargetPrivateManager(target.agentId),
    Option.match({ onNone: () => undefined, onSome: (agent) => agent.privateManagerId }),
  );
}

export function createAutomationCommitted(
  userId: string,
  made: NewAutomation,
): TaskStoreEffect<Option.Option<AutomationCommitted>> {
  return Effect.gen(function* () {
    if (!(yield* isWorkspaceMember(userId, made.organizationId))) return Option.none();
    const now = yield* DateTime.nowAsDate;

    const { runsOn, target = { kind: AUTOMATION_TARGET.NEW_AGENT }, ...rest } = made;
    const targets = yield* privateManagerOfTarget(target);
    const privateManagerId = made.privateManagerId ?? targets ?? null;

    if (targets !== undefined && targets !== privateManagerId) return Option.none();

    const row = yield* insertAutomation({
      ...rest,
      userId,
      repositories: made.repositories ?? [],
      scope: made.scope ?? AUTOMATION_SCOPE.PERSONAL,
      ...targetColumns(target),
      privateManagerId,
      archiveSuccessful: made.archiveSuccessful ?? true,
      preset: made.preset ?? null,
      ...runsOnColumns(runsOn ?? null),
      now,
    });

    return Option.map(row, committedOf);
  });
}

export interface AutomationListFilter {
  readonly organizationId?: string | undefined;
}

export function listAutomations(
  userId: string,
  filter: AutomationListFilter = {},
): TaskStoreEffect<readonly Automation[]> {
  return findAutomations({
    userId,
    organizationId: filter.organizationId ?? null,
  });
}

export function readAutomation(
  userId: string,
  id: string,
  access: AutomationAccess = AUTOMATION_ACCESS.READ,
): TaskStoreEffect<Option.Option<Automation>> {
  return findAutomation({ userId, id, access });
}

export function updateAutomation(
  userId: string,
  id: string,
  changes: AutomationChanges,
  access:
    | typeof AUTOMATION_ACCESS.CHANGE
    | typeof AUTOMATION_ACCESS.TOGGLE = AUTOMATION_ACCESS.CHANGE,
): TaskStoreEffect<Option.Option<Automation>> {
  return Effect.map(
    updateAutomationCommitted(userId, id, changes, access),
    Option.map(automationOf),
  );
}

export function updateAutomationCommitted(
  userId: string,
  id: string,
  changes: AutomationChanges,
  access:
    | typeof AUTOMATION_ACCESS.CHANGE
    | typeof AUTOMATION_ACCESS.TOGGLE = AUTOMATION_ACCESS.CHANGE,
): TaskStoreEffect<Option.Option<AutomationCommitted>> {
  return Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const { runsOn, target, ...rest } = changes;
    const targets = yield* privateManagerOfTarget(target);

    if (targets !== undefined) {
      const standing = yield* findAutomation({ userId, id, access });

      if (Option.isNone(standing) || standing.value.privateManagerId !== targets) {
        return Option.none();
      }
    }

    const written = yield* writeAutomation({
      ...rest,
      ...(target === undefined ? undefined : targetColumns(target)),
      ...(runsOn === undefined ? undefined : runsOnColumns(runsOn)),
      userId,
      id,
      access,
      now,
    });

    return Option.map(written, committedOf);
  });
}

export function takeOverAutomationCommitted(
  userId: string,
  id: string,
): TaskStoreEffect<Option.Option<AutomationCommitted>> {
  return Effect.gen(function* () {
    const written = yield* writeTakenOver({ userId, id, now: yield* DateTime.nowAsDate });

    return Option.map(written, committedOf);
  });
}

export function deleteAutomation(userId: string, id: string): TaskStoreEffect<boolean> {
  return Effect.map(deleteAutomationCommitted(userId, id), Option.isSome);
}

export function deleteAutomationCommitted(
  userId: string,
  id: string,
): TaskStoreEffect<Option.Option<{ readonly txid: string }>> {
  return Effect.map(removeAutomation({ userId, id }), (rows) =>
    Option.map(Option.fromUndefinedOr(rows[0]), ({ txid }) => ({ txid })),
  );
}

export function recordAutomationRun(
  owner: Pick<Automation, "id" | "userId">,
  run: NewAutomationRun,
): TaskStoreEffect<Option.Option<QueuedRun & { readonly txid: string }>> {
  const row = {
    dedupeKey: run.dedupeKey,
    firing: run.firing,
    payload: run.payload ?? null,
    firedAt: run.firedAt,
    retryOf: run.retryOf ?? null,
    automationId: owner.id,
    userId: owner.userId,
  };

  return Effect.map(insertRun(row), (rows) => Option.fromUndefinedOr(rows[0]));
}

export function settleAutomationRun(
  runId: string,
  outcome: AutomationRunOutcome,
): TaskStoreEffect<boolean> {
  return Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;

    const written = yield* writeRunOutcome({
      id: runId,
      status: outcome.status,
      reason: outcome.status === AUTOMATION_RUN_STATUS.STARTED ? null : outcome.reason,
      agentId: outcome.status === AUTOMATION_RUN_STATUS.STARTED ? outcome.agentId : null,
      now,
    });

    return written.length > 0;
  });
}

export function listAutomationRuns(
  userId: string,
  automationId: string,
  limit: number = MAX_RUNS_READ,
): TaskStoreEffect<readonly AutomationRunInHistory[]> {
  return findRuns({ userId, automationId, limit: Math.min(Math.max(limit, 1), MAX_RUNS_READ) });
}

export function listAutomationRunsBefore(
  userId: string,
  automationId: string,
  before: string,
  limit: number = MAX_RUNS_READ,
): TaskStoreEffect<readonly AutomationRunInHistory[]> {
  return findRunsBefore({
    userId,
    automationId,
    before,
    limit: Math.min(Math.max(limit, 1), MAX_RUNS_READ),
  });
}

export function listWorkspaceRunsBefore(
  userId: string,
  workspaceId: string,
  before: string,
  limit: number = MAX_RUNS_READ,
): TaskStoreEffect<readonly AutomationRunInWorkspace[]> {
  return findWorkspaceRunsBefore({
    userId,
    workspaceId,
    before,
    limit: Math.min(Math.max(limit, 1), MAX_RUNS_READ),
  });
}

export function dailyAutomationRuns(
  userId: string,
  automationId: string,
  from: Date,
  to: Date,
): TaskStoreEffect<readonly DailyAutomationRun[]> {
  return findDailyRuns({ userId, automationId, from, to });
}

export function automationRunByKey(
  userId: string,
  automationId: string,
  dedupeKey: string,
): TaskStoreEffect<Option.Option<AutomationRunInHistory>> {
  return findRunByKey({ userId, automationId, dedupeKey });
}

export function automationRunPayload(
  userId: string,
  automationId: string,
  runId: string,
): TaskStoreEffect<Option.Option<string | null>> {
  return Effect.map(findRunPayload({ userId, automationId, runId }), (found) =>
    Option.map(found, ({ payload }) => payload),
  );
}

export type OwnFailedRun = RowOf<typeof findOwnFailedRuns>;

export function ownFailedAutomationRuns(
  userId: string,
  since: Date,
): TaskStoreEffect<readonly OwnFailedRun[]> {
  return Effect.map(findOwnFailedRuns({ userId, since }), (runs) =>
    runs.toSorted((a, b) => b.failedAt.getTime() - a.failedAt.getTime()),
  );
}

export function readAutomationToRun(id: string): TaskStoreEffect<Option.Option<Automation>> {
  return findAutomationToRun(id);
}

export function automationRunToAct(
  automationId: string,
  dedupeKey: string,
): TaskStoreEffect<Option.Option<QueuedRun>> {
  return findRunToAct({ automationId, dedupeKey });
}

export function advanceAutomationSchedule(
  id: string,
  nextRunAt: Date | null,
): TaskStoreEffect<void> {
  return writeNextRun({ id, nextRunAt });
}

export function pauseSpentAutomation(id: string, at: string): TaskStoreEffect<void> {
  return writeSpent({ id, at });
}

export function pauseAutomationsOfLeaver(
  organizationId: string,
  userId: string,
): TaskStoreEffect<readonly Automation[]> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    writeLeaverPaused({ organizationId, userId, now }),
  );
}

export function pauseAutomationsOfManager(
  managerId: string,
): TaskStoreEffect<readonly Automation[]> {
  return Effect.flatMap(DateTime.nowAsDate, (now) => writeManagerPaused({ managerId, now }));
}

export function runArchivableAgentsOf(
  agentId: string,
): TaskStoreEffect<readonly ArchivableRunAgent[]> {
  return findRunArchivableAgentsOf({ agentId });
}

const writeArchiveSettled = SqlSchema.void({
  Request: Schema.Struct({ runId: Schema.String, now: Schema.Date }),
  execute: ({ runId, now }) =>
    Database.use((db) =>
      db
        .update(automationRun)
        .set({ archiveSettledAt: now })
        .where(and(eq(automationRun.id, runId), isNull(automationRun.archiveSettledAt))),
    ),
});

export function settleRunArchive(runId: string): TaskStoreEffect<void> {
  return Effect.flatMap(DateTime.nowAsDate, (now) => writeArchiveSettled({ runId, now }));
}

const findCreatorStanding = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ member: Schema.Boolean, reads: Schema.Boolean }),
  execute: (automationId) =>
    Database.use((db) =>
      db
        .select({
          member: sql<boolean>`${memberOfAutomationWorkspace(automation.userId)}`,
          reads: sql<boolean>`${privateAutomationReadableBy(automation.userId)}`,
        })
        .from(automation)
        .where(eq(automation.id, automationId)),
    ),
});

export function creatorLostReason(
  automationId: string,
): TaskStoreEffect<AutomationRunReason | undefined> {
  return Effect.map(findCreatorStanding(automationId), (standing) => {
    if (Option.isNone(standing) || !standing.value.member) {
      return AUTOMATION_RUN_REASON.CREATOR_LEFT;
    }

    return standing.value.reads ? undefined : AUTOMATION_RUN_REASON.MANAGER_UNREACHABLE;
  });
}

export function withAutomationLocked<A, E, R>(
  automationId: string,
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, E | TaskStoreFailure, R | DatabaseServices> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(Effect.andThen(lockAutomationRow(automationId), effect)),
  );
}

const findCurrentRun = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ id: Schema.String }),
  execute: (agentId) =>
    Database.use((db) =>
      db
        .select({ id: automationRun.id })
        .from(automationRun)
        .where(
          and(
            eq(automationRun.status, AUTOMATION_RUN_STATUS.STARTED),
            or(eq(automationRun.agentId, agentId), eq(automationRun.claimedAgentId, agentId)),
          ),
        )
        .orderBy(desc(automationRun.settledAt), desc(automationRun.firedAt))
        .limit(1),
    ),
});

export function currentAutomationRun(agentId: string): TaskStoreEffect<Option.Option<string>> {
  return Effect.map(
    findCurrentRun(agentId),
    Option.map((run) => run.id),
  );
}

export function claimAutomationRun(
  runId: string,
  claimedAgentId: string | null = null,
): TaskStoreEffect<boolean> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.map(writeClaim({ id: runId, claimedAgentId, now }), (rows) => rows.length > 0),
  );
}

export function attachRunAgent(
  runId: string,
  agentId: string,
  reason: AutomationRunReason | null = null,
): TaskStoreEffect<boolean> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.map(writeAgent({ id: runId, agentId, reason, now }), (rows) => rows.length > 0),
  );
}

const writeRunTask = SqlSchema.void({
  Request: Schema.Struct({ runId: Schema.String, taskId: Schema.String }),
  execute: ({ runId, taskId }) =>
    Database.use((db) =>
      db.update(automationRun).set({ taskId }).where(eq(automationRun.id, runId)),
    ),
});

export function attachRunTask(runId: string, taskId: string): TaskStoreEffect<void> {
  return writeRunTask({ runId, taskId });
}

export function adoptAutomationAgent(
  automationId: string,
  held: string | null,
  agentId: string,
): TaskStoreEffect<boolean> {
  return Effect.map(
    writeAgentAdopted({ id: automationId, held, agentId }),
    (rows) => rows.length > 0,
  );
}

export function failClaimedRun(
  runId: string,
  reason: AutomationRunReason,
): TaskStoreEffect<boolean> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.map(writeClaimFailed({ id: runId, reason, now }), (rows) => rows.length > 0),
  );
}

export type WebhookAutomation = RowOf<typeof findWebhookAutomation>;

const findWebhookAutomation = findRowOption({
  Request: Schema.String,
  execute: (id) =>
    Database.use((db) =>
      db
        .select({
          id: automation.id,
          userId: automation.userId,
          enabled: automation.enabled,
          webhookSecretHash: automation.webhookSecretHash,
        })
        .from(automation)
        .where(
          and(
            eq(automation.id, id),
            eq(automation.triggerKind, AUTOMATION_TRIGGER.WEBHOOK),
            memberOfAutomationWorkspace(automation.userId),
          ),
        ),
    ),
});

export function readWebhookAutomation(
  id: string,
): TaskStoreEffect<Option.Option<WebhookAutomation>> {
  return findWebhookAutomation(id);
}

export function githubAutomationsOn(
  repository: string,
  event: GitHubTriggerEvent,
): TaskStoreEffect<readonly ListeningAutomation[]> {
  return Effect.flatMap(findGithubAutomations({ repository, event }), readableListening);
}

export function integrationAutomationsOn(
  organizationId: string,
  provider: TriggerProvider,
  event: TriggerEvent,
): TaskStoreEffect<readonly ListeningAutomation[]> {
  return Effect.flatMap(
    findIntegrationAutomations({ organizationId, provider, event }),
    readableListening,
  );
}

export function integrationAutomationListens(
  organizationId: string,
  provider: TriggerProvider,
  event: TriggerEvent,
): TaskStoreEffect<boolean> {
  return Effect.map(
    findIntegrationAutomations({ organizationId, provider, event, limit: 1 }),
    (rows) => rows.length > 0,
  );
}

export function workspaceScheduledAutomations(
  organizationId: string,
): TaskStoreEffect<readonly (typeof ScheduledAutomationNameSchema.Type)[]> {
  return findWorkspaceScheduledAutomations(organizationId);
}

export function accountScheduledAutomations(
  userId: string,
): TaskStoreEffect<readonly (typeof ScheduledAutomationNameSchema.Type)[]> {
  return findAccountScheduledAutomations(userId);
}

const writeStartedRunFailed = SqlSchema.findAll({
  Request: Schema.Struct({
    id: Schema.String,
    agentId: Schema.String,
    reason: automationRunReasonSchema,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ id, agentId, reason, now }) =>
    Database.use((db) =>
      db
        .update(automationRun)
        .set({ status: AUTOMATION_RUN_STATUS.FAILED, reason, settledAt: now })
        .where(
          and(
            eq(automationRun.id, id),
            eq(automationRun.agentId, agentId),
            runStarted(automationRun),
          ),
        )
        .returning({ id: automationRun.id }),
    ),
});

export function failStartedRun(
  runId: string,
  agentId: string,
  reason: AutomationRunReason,
): TaskStoreEffect<boolean> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.map(
      writeStartedRunFailed({ id: runId, agentId, reason, now }),
      (rows) => rows.length > 0,
    ),
  );
}

const StartedRunSchema = Schema.Struct({ id: Schema.String, firedAt: InstantColumnSchema });

export type StartedRun = typeof StartedRunSchema.Type;

const findStartedRunNeverCompleted = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: StartedRunSchema,
  execute: (agentId) =>
    Database.use((db) =>
      db
        .select({ id: automationRun.id, firedAt: automationRun.firedAt })
        .from(automationRun)
        .innerJoin(agentTable, eq(agentTable.id, automationRun.agentId))
        .where(
          and(
            eq(automationRun.agentId, agentId),
            runStarted(automationRun),
            not(
              exists(
                queryBuilder
                  .select({ id: turns.id })
                  .from(turns)
                  .where(
                    and(
                      eq(turns.conversationId, agentTable.conversationId),
                      eq(turns.status, TURN_STATUS.SETTLED),
                      gte(turns.settledAt, automationRun.settledAt),
                    ),
                  ),
              ),
            ),
          ),
        )
        .orderBy(desc(automationRun.settledAt))
        .limit(1),
    ),
});

export function startedRunNeverCompleted(
  agentId: string,
): TaskStoreEffect<Option.Option<StartedRun>> {
  return findStartedRunNeverCompleted(agentId);
}

const FailedRunToRetrySchema = Schema.Struct({
  id: Schema.String,
  automationId: Schema.String,
  firing: automationFiringSchema,
  payload: Schema.NullOr(Schema.String),
  reason: Schema.NullOr(automationRunReasonSchema),
  retryOf: Schema.NullOr(Schema.String),
});

export type FailedRunToRetry = typeof FailedRunToRetrySchema.Type;

const findFailedRun = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: FailedRunToRetrySchema,
  execute: (id) =>
    Database.use((db) =>
      db
        .select({
          id: automationRun.id,
          automationId: automationRun.automationId,
          firing: automationRun.firing,
          payload: automationRun.payload,
          reason: automationRun.reason,
          retryOf: automationRun.retryOf,
        })
        .from(automationRun)
        .where(
          and(eq(automationRun.id, id), eq(automationRun.status, AUTOMATION_RUN_STATUS.FAILED)),
        ),
    ),
});

export function failedAutomationRun(
  runId: string,
): TaskStoreEffect<Option.Option<FailedRunToRetry>> {
  return findFailedRun(runId);
}

const retriedRun = alias(automationRun, "retried_run");

const writeFailingPaused = findRows({
  Request: Schema.Struct({ id: Schema.String, streak: Schema.Int, now: Schema.Date }),
  decode: AUTOMATION_ROW_DECODERS,
  execute: ({ id, streak, now }) =>
    Database.use((db) => {
      const latest = queryBuilder
        .select({ status: automationRun.status })
        .from(automationRun)
        .where(
          and(
            eq(automationRun.automationId, id),
            or(runStarted(automationRun), eq(automationRun.status, AUTOMATION_RUN_STATUS.FAILED)),
            gte(automationRun.settledAt, automation.updatedAt),
            not(
              exists(
                queryBuilder
                  .select({ id: retriedRun.id })
                  .from(retriedRun)
                  .where(eq(retriedRun.retryOf, automationRun.id)),
              ),
            ),
          ),
        )
        .orderBy(desc(automationRun.settledAt))
        .limit(streak)
        .as("latest");

      const failedInARow = queryBuilder
        .select({ count: sql<number>`count(*)` })
        .from(latest)
        .where(eq(latest.status, AUTOMATION_RUN_STATUS.FAILED));

      return db
        .update(automation)
        .set({ enabled: false, pausedFor: AUTOMATION_PAUSED_REASON.FAILURES, updatedAt: now })
        .where(
          and(
            eq(automation.id, id),
            eq(automation.enabled, true),
            sql`(${failedInARow}) >= ${streak}`,
          ),
        )
        .returning(AUTOMATION_COLUMNS);
    }),
});

export function pauseFailingAutomation(
  automationId: string,
  streak: number,
): TaskStoreEffect<Option.Option<Automation>> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.map(writeFailingPaused({ id: automationId, streak, now }), (rows) =>
      Option.fromUndefinedOr(rows[0]),
    ),
  );
}

const recentlyActive = (activeSince: Date) =>
  exists(
    queryBuilder
      .select({ one: memberPresence.userId })
      .from(memberPresence)
      .where(
        and(
          eq(memberPresence.userId, automation.userId),
          or(
            gte(memberPresence.lastActiveAt, activeSince),
            gte(memberPresence.lastMessagedAt, activeSince),
          ),
        ),
      ),
  );

const writeIdlePaused = findRows({
  Request: Schema.Struct({ id: Schema.String, activeSince: Schema.Date, now: Schema.Date }),
  decode: AUTOMATION_ROW_DECODERS,
  execute: ({ id, activeSince, now }) =>
    Database.use((db) =>
      db
        .update(automation)
        .set({
          enabled: false,
          pausedFor: AUTOMATION_PAUSED_REASON.IDLE,
          nextRunAt: null,
          updatedAt: now,
        })
        .where(
          and(
            eq(automation.id, id),
            eq(automation.enabled, true),
            lte(automation.createdAt, activeSince),
            not(recentlyActive(activeSince)),
          ),
        )
        .returning(AUTOMATION_COLUMNS),
    ),
});

export function pauseIdleAutomation(
  automationId: string,
  activeSince: Date,
): TaskStoreEffect<Option.Option<Automation>> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.map(writeIdlePaused({ id: automationId, activeSince, now }), (rows) =>
      Option.fromUndefinedOr(rows[0]),
    ),
  );
}

const findIdlePaused = findRows({
  Request: Schema.String,
  decode: AUTOMATION_ROW_DECODERS,
  execute: (userId) =>
    Database.use((db) =>
      db
        .select(AUTOMATION_COLUMNS)
        .from(automation)
        .where(
          and(
            eq(automation.userId, userId),
            eq(automation.pausedFor, AUTOMATION_PAUSED_REASON.IDLE),
          ),
        ),
    ),
});

export function idlePausedAutomations(userId: string): TaskStoreEffect<readonly Automation[]> {
  return findIdlePaused(userId);
}

const writeIdleResumed = findRows({
  Request: Schema.Struct({
    id: Schema.String,
    nextRunAt: Schema.NullOr(Schema.Date),
    activeSince: Schema.NullOr(Schema.Date),
    now: Schema.Date,
  }),
  decode: AUTOMATION_ROW_DECODERS,
  execute: ({ id, nextRunAt, activeSince, now }) =>
    Database.use((db) =>
      db
        .update(automation)
        .set({ enabled: true, pausedFor: null, nextRunAt, updatedAt: now })
        .where(
          and(
            eq(automation.id, id),
            eq(automation.pausedFor, AUTOMATION_PAUSED_REASON.IDLE),
            activeSince === null ? undefined : recentlyActive(activeSince),
          ),
        )
        .returning(AUTOMATION_COLUMNS),
    ),
});

export function resumeIdleAutomation(
  automationId: string,
  nextRunAt: Date | null,
  activeSince: Date | null = null,
): TaskStoreEffect<Option.Option<Automation>> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.map(writeIdleResumed({ id: automationId, nextRunAt, activeSince, now }), (rows) =>
      Option.fromUndefinedOr(rows[0]),
    ),
  );
}
