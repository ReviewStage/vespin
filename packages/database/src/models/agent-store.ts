import {
  AGENT_PERMISSION_MODE,
  type AgentPermissionMode,
  agentPermissionModeSchema,
} from "@repo/features/agent-approval-wire";
import {
  AGENT_ARCHIVER,
  AGENT_AUTHOR,
  AGENT_BOUNDS,
  AGENT_BRIEF,
  AGENT_KIND,
  AGENT_MACHINE,
  type AgentAuthor,
  type AgentBrief,
  type AgentKind,
  type AgentMachineKind,
  type AgentPayer,
  type AgentPullRequest,
  type AgentSource,
  type AgentSubagentTitle,
  agentCredentialSourceSchema,
  agentPayerSchema,
  agentPullRequestSchema,
  agentSourceSchema,
  CHECK_SUMMARY,
  CONTEXT_WINDOW,
  type ContextWindow,
  contextWindowSchema,
  type FromMessage,
  MANAGER_ROLE,
  type ManagerRole,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import { automationFiringSchema } from "@repo/features/automation-wire";
import { conversationMediaTypeSchema } from "@repo/features/conversation-picture-wire";
import { GITHUB_ACCESS, type GitHubAccess } from "@repo/features/github-repositories-wire";
import { INBOX_STATUS, type InboxImageType } from "@repo/features/inbox-wire";
import { agentServerNamed, agentServerNameSchema } from "@repo/features/integration-wire";
import {
  drawableManagerFace,
  type ManagerFace,
  managerFaceSchema,
} from "@repo/features/manager-face";
import {
  MANAGER_TEMPLATE_DRAFT,
  MANAGER_TEMPLATES,
  type ManagerTemplate,
} from "@repo/features/manager-templates";
import type { ModelChoice } from "@repo/features/models-wire";
import { type TaskStatus, taskStatusSchema } from "@repo/features/task-wire";
import { type WriteVia, writeViaOf } from "@repo/features/write-via";
import {
  isUuid,
  optionalReadingUnknown,
  readingUnknownAs,
  SANDBOX_PROVIDER_KEYS,
  type SandboxProviderKey,
  StoredSandboxProviderSchema,
  TURN_STATUS,
  TURN_TERMINAL,
  TURN_UNFINISHED,
  type TurnStatus,
  type WireValue,
  WireValueSchema,
} from "@repo/wire";
import {
  MANAGER_BACKGROUND_KIND,
  type ManagerPhotoBackground,
  managerBackgroundSchema,
} from "@repo/wire/agents";
import {
  and,
  asc,
  desc,
  eq,
  exists,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  not,
  notExists,
  or,
  type SQL,
  type SQLWrapper,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
  Data,
  DateTime,
  Duration,
  Effect,
  Exit,
  Option,
  Schema,
  SchemaTransformation,
  Struct,
} from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { MemberDatabaseSchema } from "../core/member-database.js";
import { Database, type DatabaseServices, queryBuilder, type StoreFailure } from "../core/query.js";
import { Redis } from "../core/redis.js";
import { findRow, findRowOption, findRows, type RowOf, type SelectedRow } from "../core/rows.js";
import type { MemberDatabase, ScopedDatabase } from "../core/scoped-db.js";
import { CURRENT_TXID } from "../core/txid.js";
import {
  agentTable,
  type StoredAgentStep,
  type StoredArchive,
  type StoredAutomationOrigin,
  type StoredPublishedRead,
  type StoredPullRequest,
  type StoredStartedFrom,
} from "../schemas/agent.js";
import { agentPullRequest } from "../schemas/agent-pull-request.js";
import { agentRepository } from "../schemas/agent-repository.js";
import { attachment } from "../schemas/attachment.js";
import { oauthClient, user } from "../schemas/auth.js";
import { automationRun } from "../schemas/automation.js";
import { inboxItem } from "../schemas/inbox.js";
import { managerMember } from "../schemas/manager-member.js";
import { conversations, messages, turns } from "../schemas/storage.js";
import { task } from "../schemas/task.js";
import {
  CONVERSATION_KIND,
  CONVERSATION_RUNTIME,
  ConversationDelegationSchema,
  type ConversationRuntime,
  MANAGER_MEMBER_ROLE,
  MESSAGE_SENDER,
  messageSenderSchema,
  NATIVE_RUNTIMES,
} from "../storage-vocabulary.js";
import { USER_PIN_TARGET } from "../user-pin-vocabulary.js";
import { agentAutomationNameSql, agentAutomationRunSql } from "./agent-name.js";
import { deletingAttachments } from "./attachment-blob-tombstones.js";
import {
  attachmentBodyFields,
  attachmentBodyOf,
  type StoredAttachment,
  storedAttachmentColumns,
} from "./attachment-body.js";
import { ArchivedByColumnSchema, FromMessageColumnSchema, InstantColumnSchema } from "./columns.js";
import {
  deletingCommentThreads,
  threadsInAgentInbox,
  threadsInConversations,
} from "./comment-thread-delete.js";
import { deleteConversations } from "./conversation-delete.js";
import type { ServedPicture } from "./conversation-pictures.js";
import { transactionArmingDueChecks } from "./due-checks.js";
import { deleteFollowers } from "./follower-rows.js";
import {
  HANDED_SWITCH_KEY,
  keptSwitchKeys,
  pendingSwitchSql,
  switchPendingSql,
} from "./handed-switch.js";
import { AGENT_HOME_BRANCH, AGENT_HOME_REPOSITORY } from "./home-repository.js";
import { deletingInboxItems } from "./inbox-item-delete.js";
import { settleAgentInboxItems } from "./inbox-settle.js";
import { openToEveryone } from "./manager-everyone-store.js";
import { pickManagerFace } from "./manager-faces.js";
import {
  type LatestTurn,
  lastSettledTurnsOfReached,
  latestTurnOf,
  latestTurnOfReached,
  latestTurnsOf,
  latestTurnsOfReached,
  type TurnUsageRow,
} from "./message-reads.js";
import { ownedBy } from "./owned-by.js";
import {
  PRIMARY_BASE_BRANCH,
  PRIMARY_HEAD_BRANCH,
  PRIMARY_POSITION,
  PRIMARY_REPOSITORY,
} from "./primary-repository.js";
import { deleteReadStateForAgents } from "./read-state.js";
import { deleteSectionEntries } from "./section-entry-rows.js";
import { TaskAgentUnstopped } from "./task-store.js";
import { startedTurn } from "./turn-standing.js";
import { deletePinsOn, writePin } from "./user-pin-store.js";
import {
  AGENT_IS_PRIVATE,
  AGENT_PRIVATE_MANAGER_ID,
  agentReachableBy,
  agentVisibleTo,
  isWorkspaceMember,
  reachableTask,
  taskReachableBy,
} from "./workspace-store.js";
import { writeReceiptKept } from "./write-receipts.js";
import type { ConversationTarget } from "./writer.js";

export type AgentStoreEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export function agentTaskId(agent: Pick<Agent, "id" | "taskId">): string {
  if (agent.taskId === null) throw new Error(`agent ${agent.id} works on no task`);

  return agent.taskId;
}

export interface AgentLine
  extends Omit<
    Agent,
    "userId" | "automationOrigin" | "descriptionSnapshot" | "prompt" | "privateManagerId"
  > {
  readonly userId: string | null;
  readonly automationName: string | null;
  readonly brief: AgentBrief;
}

export interface AgentStarted {
  readonly agent: Agent;
  readonly created: boolean;
  readonly txid?: string;
}

export type AgentLatestTurn = LatestTurn;

export {
  lastSettledTurnsOfReached,
  latestTurnOf,
  latestTurnOfReached,
  latestTurnsOf,
  latestTurnsOfReached,
  type TurnUsageRow,
};

export type WithRepository<A extends { readonly repository: string | null }> = A & {
  readonly repository: string;
};

export function hasRepository<A extends { readonly repository: string | null }>(
  agent: A,
): agent is WithRepository<A> {
  return agent.repository !== null;
}

export type WithHomeRepository<A extends { readonly homeRepository: string | null }> = A & {
  readonly homeRepository: string;
};

export function hasHomeRepository<A extends { readonly homeRepository: string | null }>(
  agent: A,
): agent is WithHomeRepository<A> {
  return agent.homeRepository !== null;
}

export function worksAcrossWorkspace(agent: Pick<Agent, "kind" | "repository">): boolean {
  return agent.kind !== AGENT_KIND.MANAGER && agent.repository === null;
}

export type AgentBriefText =
  | { readonly descriptionSnapshot: string; readonly prompt: null }
  | { readonly descriptionSnapshot: null; readonly prompt: string }
  | { readonly descriptionSnapshot: null; readonly prompt: null };

export type AgentPlace = AgentBriefText &
  ({ readonly taskId: string } | { readonly taskId: null; readonly workspaceId: string });

export class AgentIdTaken extends Data.TaggedError("AgentIdTaken") {}

function startedAgain(
  held: Agent,
  userId: string,
  organizationId: string,
  started: NewAgent,
): boolean {
  return (
    held.userId === userId &&
    held.organizationId === organizationId &&
    held.taskId === started.taskId &&
    held.kind === (started.kind ?? AGENT_KIND.CODER) &&
    held.startedFrom?.agentId === started.startedFrom?.agentId
  );
}

export type NewAgent = AgentPlace & {
  readonly id?: string | undefined;
  readonly automationId?: string | undefined;
  readonly automationOrigin?: StoredAutomationOrigin | undefined;
  readonly automationRunId?: string | undefined;
  readonly startedFrom?: StoredStartedFrom | undefined;
  readonly source?: AgentSource | undefined;
  readonly startedByAgentId?: string | undefined;
  readonly fromMessage?: FromMessage | undefined;
  readonly title?: string | undefined;
  readonly idempotencyKey: string;
  readonly model: string;
  readonly effort: string;
  readonly contextWindow?: ContextWindow | undefined;
  readonly repository: string | null;
  readonly startBranch?: string | undefined;
  readonly cwd?: string | undefined;
  readonly extraRepositories?: readonly NewAgentRepository[] | undefined;
  readonly disabledServers?: readonly string[] | undefined;
  readonly mentionedServers?: readonly string[] | undefined;
  readonly githubAccess?: GitHubAccess | undefined;
  readonly runtime: ConversationRuntime;
  readonly payer?: AgentPayer | undefined;
  readonly machine?: AgentMachineKind | undefined;
  readonly deviceId?: string | undefined;
  readonly sandboxProvider?: SandboxProviderKey | undefined;
  readonly permissionMode?: AgentPermissionMode | undefined;
  readonly kind?: AgentKind | undefined;
  readonly personalName?: string | null | undefined;
  readonly face?: ManagerFace | undefined;
  readonly managerRole?: ManagerRole | undefined;
  readonly managerTemplate?: ManagerTemplate | undefined;
  readonly instructions?: string | undefined;
  readonly privateTo?: readonly string[] | undefined;
};

export interface NewAgentRepository {
  readonly repository: string;
  readonly baseBranch?: string | undefined;
}

export interface AgentRouting {
  readonly runtime: ConversationRuntime;
  readonly nativeSession: string | null;
  readonly runnerTokenHash: string | null;
  readonly payer: AgentPayer | null;
  readonly subscriptionId: string | null;
  readonly pendingSwitch: WireValue | null;
  readonly createdAt: Date;
}

export const AGENT_RUN_AUTOMATION = sql<
  string | null
>`(select ${automationRun.automationId} from ${automationRun} where ${automationRun.id} = ${agentTable.automationRunId})`;

const AGENT_COLUMNS = {
  id: agentTable.id,
  userId: agentTable.userId,
  taskId: agentTable.taskId,
  organizationId: agentTable.organizationId,
  automationId: agentTable.automationId,
  automationOrigin: agentTable.automationOrigin,
  automationRunId: agentTable.automationRunId,
  runAutomationId: AGENT_RUN_AUTOMATION,
  startedFrom: agentTable.startedFrom,
  source: agentTable.source,
  startedByAgentId: agentTable.startedByAgentId,
  conversationId: agentTable.conversationId,
  model: agentTable.model,
  effort: agentTable.effort,
  fallbackModel: agentTable.fallbackModel,
  contextWindow: agentTable.contextWindow,
  descriptionSnapshot: agentTable.descriptionSnapshot,
  prompt: agentTable.prompt,
  repository: PRIMARY_REPOSITORY,
  homeRepository: AGENT_HOME_REPOSITORY,
  homeBranch: AGENT_HOME_BRANCH,
  branch: PRIMARY_HEAD_BRANCH,
  startBranch: PRIMARY_BASE_BRANCH,
  cwd: agentTable.cwd,
  title: agentTable.title,
  personalName: agentTable.personalName,
  archivedAt: agentTable.archivedAt,
  archivedBy: agentTable.archivedBy,
  disabledServers: agentTable.disabledServers,
  author: agentTable.author,
  githubAccess: agentTable.githubAccess,
  credentialSource: agentTable.credentialSource,
  kind: agentTable.kind,
  face: agentTable.face,
  background: agentTable.background,
  managerRole: agentTable.managerRole,
  isPrivate: AGENT_IS_PRIVATE,
  privateManagerId: AGENT_PRIVATE_MANAGER_ID,
  managerTemplate: agentTable.managerTemplate,
  instructions: agentTable.instructions,
  createdAt: agentTable.createdAt,
  machine: agentTable.machine,
  deviceId: agentTable.deviceId,
  sandboxProvider: agentTable.sandboxProvider,
  permissionMode: agentTable.permissionMode,
};

export const AGENT_BRIEF_OF_ROW = sql<AgentBrief>`case
    when ${agentTable.prompt} is not null then ${AGENT_BRIEF.PROMPT}
    when ${agentTable.descriptionSnapshot} is not null then ${AGENT_BRIEF.DESCRIPTION}
    else ${AGENT_BRIEF.BLANK}
  end`;

const AGENT_LINE_COLUMNS = {
  ...Struct.omit(AGENT_COLUMNS, [
    "automationOrigin",
    "descriptionSnapshot",
    "prompt",
    "managerTemplate",
    "instructions",
    "privateManagerId",
  ]),
  automationName: agentAutomationNameSql(agentTable),
  brief: AGENT_BRIEF_OF_ROW,
};

export function agentBriefOf(
  agent: Pick<ShownAgent, "descriptionSnapshot" | "prompt">,
): AgentBrief {
  if (agent.prompt !== null) return AGENT_BRIEF.PROMPT;

  return agent.descriptionSnapshot === null ? AGENT_BRIEF.BLANK : AGENT_BRIEF.DESCRIPTION;
}

export function agentLineOf(agent: ShownAgent): AgentLine {
  const {
    automationOrigin,
    descriptionSnapshot: _descriptionSnapshot,
    prompt: _prompt,
    managerTemplate: _managerTemplate,
    instructions: _instructions,
    privateManagerId: _privateManagerId,
    ...line
  } = agent;

  return {
    ...line,
    automationName: automationOrigin?.name ?? null,
    brief: agentBriefOf(agent),
  };
}

const DisabledServersColumnSchema = Schema.NullOr(Schema.Array(Schema.String)).pipe(
  Schema.decodeTo(
    Schema.Array(agentServerNameSchema),
    SchemaTransformation.transform({
      decode: (stored): readonly string[] => (stored ?? []).filter(agentServerNamed),
      encode: (servers): readonly string[] | null => servers,
    }),
  ),
);

function storedServers(servers: readonly string[]): readonly string[] | null {
  return servers.length === 0 ? null : [...new Set(servers)];
}

const AutomationOriginColumnSchema = Schema.NullOr(
  Schema.Struct({
    name: Schema.String,
    firing: automationFiringSchema,
    prompt: Schema.String,
    body: Schema.optionalKey(Schema.String),
    taskName: Schema.optionalKey(Schema.String),
  }),
);

const startedFromFields = {
  agentId: Schema.String,
  messageId: Schema.optionalKey(Schema.String),
  steps: Schema.Number,
  totalSteps: Schema.Number,
  branch: Schema.optionalKey(Schema.String),
  copies: Schema.optionalKey(
    Schema.Array(Schema.Struct({ repository: Schema.String, branch: Schema.String })),
  ),
  snapshot: Schema.optionalKey(Schema.String),
  snapshotNamespace: Schema.optionalKey(Schema.String),
  snapshotProvider: optionalReadingUnknown(Schema.Literals(SANDBOX_PROVIDER_KEYS)),
  session: Schema.optionalKey(Schema.String),
  cutBefore: Schema.optionalKey(Schema.String),
};

const StoredStartedFromSchema = Schema.Struct({
  ...startedFromFields,
  sandbox: Schema.optionalKey(Schema.String),
});

const StartedFromSchema = Schema.Struct({
  ...startedFromFields,
  sourceUnreachable: Schema.optionalKey(Schema.Literal(true)),
});

const StartedFromColumnSchema = Schema.NullOr(
  StoredStartedFromSchema.pipe(
    Schema.decodeTo(
      StartedFromSchema,
      SchemaTransformation.transform<
        typeof StartedFromSchema.Encoded,
        typeof StoredStartedFromSchema.Type
      >({
        decode: (stored) =>
          stored.sandbox === undefined
            ? Struct.omit(stored, ["sandbox"])
            : { ...Struct.omit(stored, ["sandbox"]), sourceUnreachable: true },
        encode: (started) => Struct.omit(started, ["sourceUnreachable"]),
      }),
    ),
  ),
);

const AuthorColumnSchema = Schema.Literals(Object.values(AGENT_AUTHOR));

const ManagerBackgroundColumnSchema = readingUnknownAs(
  Schema.NullOr(managerBackgroundSchema),
  null,
);

const AGENT_ROW_DECODERS = {
  userId: Schema.String,
  automationOrigin: AutomationOriginColumnSchema,
  startedFrom: StartedFromColumnSchema,
  source: Schema.NullOr(agentSourceSchema),
  archivedBy: ArchivedByColumnSchema,
  disabledServers: DisabledServersColumnSchema,
  face: Schema.NullOr(managerFaceSchema),
  background: ManagerBackgroundColumnSchema,
  sandboxProvider: StoredSandboxProviderSchema,
};

type AgentRow = SelectedRow<typeof AGENT_COLUMNS, typeof AGENT_ROW_DECODERS>;

type AgentOptionalColumn =
  | "fallbackModel"
  | "source"
  | "personalName"
  | "face"
  | "background"
  | "managerRole"
  | "managerTemplate"
  | "instructions"
  | "machine"
  | "deviceId"
  | "sandboxProvider"
  | "permissionMode";

export interface Agent
  extends Omit<AgentRow, AgentOptionalColumn>,
    Partial<Pick<AgentRow, AgentOptionalColumn>> {}

export interface ShownAgent extends Omit<Agent, "userId"> {
  readonly userId: string | null;
}

export function isOwnedAgent(agent: ShownAgent): agent is Agent {
  return agent.userId !== null;
}

const ManagerPersonalNameColumnSchema = Schema.NullOr(
  Schema.String.check(Schema.isMaxLength(AGENT_BOUNDS.MAX_TITLE_CHARS)),
);

function storedPersonalName(personalName: string | null | undefined): string | null {
  const trimmed = personalName?.trim() ?? "";

  return trimmed.length === 0 ? null : trimmed;
}

const AGENT_TEXT_COLUMNS = ["prompt", "descriptionSnapshot", "instructions"] as const;

export type AgentWithoutText = Omit<Agent, (typeof AGENT_TEXT_COLUMNS)[number]>;

interface AgentWithBriefSize extends AgentWithoutText {
  readonly briefJsonBytes: number;
}

const AGENT_BRIEF_SIZE_COLUMNS = {
  ...Struct.omit(AGENT_COLUMNS, AGENT_TEXT_COLUMNS),
  briefJsonBytes: sql<number>`octet_length(to_json(coalesce(${agentTable.prompt}, ${agentTable.descriptionSnapshot}, ''))::text)`,
};

const SHOWN_AGENT_ROW_DECODERS = Struct.omit(AGENT_ROW_DECODERS, ["userId"]);

const AGENT_LINE_ROW_DECODERS = Struct.omit(SHOWN_AGENT_ROW_DECODERS, ["automationOrigin"]);

const IdRowSchema = Schema.Struct({ id: Schema.String });

const ReachedAgentKeySchema = Schema.Struct({ db: MemberDatabaseSchema, agentId: Schema.String });

const AGENT_OWNED = isNotNull(agentTable.userId);

function ownedAgent(agentId: string): SQL | undefined {
  return and(eq(agentTable.id, agentId), AGENT_OWNED);
}

function reachableAgent(userId: string, agentId: string): SQL | undefined {
  return and(ownedAgent(agentId), agentReachableBy(userId));
}

const lockReachableTask = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, taskId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String, organizationId: Schema.String }),
  execute: ({ userId, taskId }) =>
    Database.use((db) =>
      db
        .select({ id: task.id, organizationId: task.organizationId })
        .from(task)
        .where(reachableTask(userId, taskId))
        .for("update"),
    ),
});

const findAgentHoldingId = findRowOption({
  Request: Schema.String,
  decode: AGENT_ROW_DECODERS,
  execute: (id) =>
    Database.use((db) => db.select(AGENT_COLUMNS).from(agentTable).where(ownedAgent(id)).limit(1)),
});

const findAgentByKey = findRowOption({
  Request: Schema.Struct({
    userId: Schema.String,
    idempotencyKey: Schema.String,
  }),
  decode: AGENT_ROW_DECODERS,
  execute: ({ userId, idempotencyKey }) =>
    Database.use((db) =>
      db
        .select(AGENT_COLUMNS)
        .from(agentTable)
        .where(and(eq(agentTable.userId, userId), eq(agentTable.idempotencyKey, idempotencyKey)))
        .limit(1),
    ),
});

const findNewestAgentPlace = findRowOption({
  Request: Schema.Struct({ userId: Schema.String, taskId: Schema.String }),
  execute: ({ userId, taskId }) =>
    Database.use((db) =>
      db
        .select({ machine: agentTable.machine, deviceId: agentTable.deviceId })
        .from(agentTable)
        .where(
          and(
            eq(agentTable.userId, userId),
            eq(agentTable.taskId, taskId),
            not(agentAutomationRunSql(agentTable)),
          ),
        )
        .orderBy(desc(agentTable.createdAt), desc(agentTable.id))
        .limit(1),
    ),
});

const findStarterId = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    organizationId: Schema.String,
    agentId: Schema.String,
  }),
  Result: IdRowSchema,
  execute: ({ userId, organizationId, agentId }) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(
          and(
            eq(agentTable.id, agentId),
            or(
              eq(agentTable.userId, userId),
              and(
                eq(agentTable.kind, AGENT_KIND.MANAGER),
                eq(agentTable.organizationId, organizationId),
              ),
            ),
          ),
        ),
    ),
});

const starterOf = Effect.fnUntraced(function* (
  userId: string,
  organizationId: string,
  agentId: string | undefined,
) {
  if (agentId === undefined) return null;
  const found = yield* findStarterId({ userId, organizationId, agentId });

  return Option.isSome(found) ? found.value.id : null;
});

const RuntimeColumnSchema = Schema.Literals(Object.values(CONVERSATION_RUNTIME));

const PayerColumnSchema = agentPayerSchema;

const insertAgentConversation = SqlSchema.findOne({
  Request: Schema.Struct({ userId: Schema.String, runtime: RuntimeColumnSchema, now: Schema.Date }),
  Result: IdRowSchema,
  execute: ({ userId, runtime, now }) =>
    Database.use((db) =>
      db
        .insert(conversations)
        .values({
          userId,
          kind: CONVERSATION_KIND.AGENT,
          runtime,
          createdAt: now,
          lastActivityAt: now,
        })
        .returning({ id: conversations.id }),
    ),
});

const insertAgent = findRow({
  Request: Schema.Struct({
    id: Schema.optionalKey(Schema.String),
    userId: Schema.String,
    conversationId: Schema.String,
    taskId: Schema.NullOr(Schema.String),
    organizationId: Schema.String,
    automationId: Schema.NullOr(Schema.String),
    automationOrigin: AutomationOriginColumnSchema,
    automationRunId: Schema.NullOr(Schema.String),
    startedFrom: StartedFromColumnSchema,
    source: Schema.NullOr(agentSourceSchema),
    startedByAgentId: Schema.NullOr(Schema.String),
    fromMessage: FromMessageColumnSchema,
    title: Schema.NullOr(Schema.String),
    personalName: ManagerPersonalNameColumnSchema,
    idempotencyKey: Schema.String,
    model: Schema.String,
    effort: Schema.String,
    contextWindow: contextWindowSchema,
    descriptionSnapshot: Schema.NullOr(Schema.String),
    prompt: Schema.NullOr(Schema.String),
    repository: Schema.NullOr(Schema.String),
    startBranch: Schema.NullOr(Schema.String),
    cwd: Schema.NullOr(Schema.String),
    disabledServers: Schema.NullOr(Schema.Array(agentServerNameSchema)),
    mentionedServers: Schema.NullOr(Schema.Array(agentServerNameSchema)),
    githubAccess: Schema.Literals(Object.values(GITHUB_ACCESS)),
    payer: Schema.NullOr(PayerColumnSchema),
    kind: Schema.Literals(Object.values(AGENT_KIND)),
    machine: Schema.Literals(Object.values(AGENT_MACHINE)),
    deviceId: Schema.NullOr(Schema.String),
    sandboxProvider: Schema.NullOr(Schema.Literals(SANDBOX_PROVIDER_KEYS)),
    permissionMode: agentPermissionModeSchema,
    managerRole: Schema.NullOr(Schema.Literals(Object.values(MANAGER_ROLE))),
    managerTemplate: Schema.NullOr(Schema.Literals(MANAGER_TEMPLATES)),
    instructions: Schema.NullOr(Schema.String),
    now: Schema.Date,
  }),
  execute: (write) =>
    Database.use((db) =>
      db
        .insert(agentTable)
        .values({
          ...(write.id === undefined ? undefined : { id: write.id }),
          userId: write.userId,
          taskId: write.taskId,
          organizationId: write.organizationId,
          automationId: write.automationId,
          automationOrigin: write.automationOrigin,
          automationRunId: write.automationRunId,
          startedFrom: write.startedFrom,
          source: write.source,
          startedByAgentId: write.startedByAgentId,
          fromMessage: write.fromMessage,
          title: write.title,
          personalName: write.personalName,
          conversationId: write.conversationId,
          model: write.model,
          effort: write.effort,
          contextWindow: write.contextWindow,
          descriptionSnapshot: write.descriptionSnapshot,
          prompt: write.prompt,
          repository: write.repository,
          startBranch: write.startBranch,
          cwd: write.cwd,
          disabledServers: write.disabledServers,
          mentionedServers: write.mentionedServers,
          githubAccess: write.githubAccess,
          payer: write.payer,
          kind: write.kind,
          machine: write.machine,
          deviceId: write.deviceId,
          sandboxProvider: write.sandboxProvider,
          permissionMode: write.permissionMode,
          managerRole: write.managerRole,
          managerTemplate: write.managerTemplate,
          servesUserId: write.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF ? write.userId : null,
          instructions: write.instructions,
          idempotencyKey: write.idempotencyKey,
          createdAt: write.now,
        })
        .returning({ id: agentTable.id, kind: agentTable.kind, txid: CURRENT_TXID }),
    ),
});

const insertManagerMembers = SqlSchema.void({
  Request: Schema.Struct({
    agentId: Schema.String,
    ownerId: Schema.String,
    memberIds: Schema.Array(Schema.String),
    now: Schema.Date,
  }),
  execute: ({ agentId, ownerId, memberIds, now }) =>
    Database.use((db) =>
      db.insert(managerMember).values([
        { agentId, userId: ownerId, role: MANAGER_MEMBER_ROLE.OWNER, addedAt: now },
        ...memberIds.map((userId) => ({
          agentId,
          userId,
          role: MANAGER_MEMBER_ROLE.MEMBER,
          addedBy: ownerId,
          addedAt: now,
        })),
      ]),
    ),
});

const insertAgentRepositories = SqlSchema.void({
  Request: Schema.Struct({
    agentId: Schema.String,
    repositories: Schema.Array(
      Schema.Struct({ repository: Schema.String, baseBranch: Schema.NullOr(Schema.String) }),
    ),
  }),
  execute: ({ agentId, repositories }) =>
    Database.use((db) =>
      db.insert(agentRepository).values(
        repositories.map((extra, index) => ({
          agentId,
          position: index + 1,
          repository: extra.repository,
          baseBranch: extra.baseBranch,
        })),
      ),
    ),
});

const AGENT_CHOICE_FIELDS = {
  agentId: Schema.String,
  model: Schema.String,
  effort: Schema.String,
  contextWindow: contextWindowSchema,
};

function fallbackKeptOn(model: string): SQL<string | null> {
  return sql`case when ${agentTable.model} = ${model} then ${agentTable.fallbackModel} end`;
}

const updateAgentFallback = SqlSchema.void({
  Request: Schema.Struct({
    db: MemberDatabaseSchema,
    agentId: Schema.String,
    model: Schema.String,
    fallbackModel: Schema.NullOr(Schema.String),
  }),
  execute: ({ db, agentId, model, fallbackModel }) =>
    db.updateAgents(
      { fallbackModel },
      and(
        ownedAgent(agentId),
        eq(agentTable.model, model),
        sql`${agentTable.fallbackModel} is distinct from ${fallbackModel}`,
      ),
    ),
});

const updateOwnersAgentChoice = findRowOption({
  Request: Schema.Struct({ userId: Schema.String, ...AGENT_CHOICE_FIELDS }),
  decode: AGENT_ROW_DECODERS,
  execute: ({ userId, agentId, ...choice }) =>
    Database.use((db) =>
      db
        .update(agentTable)
        .set({ ...choice, fallbackModel: fallbackKeptOn(choice.model) })
        .where(reachableAgent(userId, agentId))
        .returning(AGENT_COLUMNS),
    ),
});

const updateAgentChoiceRow = findRowOption({
  Request: Schema.Struct({ db: MemberDatabaseSchema, ...AGENT_CHOICE_FIELDS }),
  decode: AGENT_ROW_DECODERS,
  execute: ({ db, agentId, ...choice }) =>
    db
      .updateAgents({ ...choice, fallbackModel: fallbackKeptOn(choice.model) }, ownedAgent(agentId))
      .returning({ ...AGENT_COLUMNS, txid: CURRENT_TXID }),
});

const updateAgentServersRow = findRowOption({
  Request: Schema.Struct({
    db: MemberDatabaseSchema,
    agentId: Schema.String,
    disabledServers: Schema.NullOr(Schema.Array(agentServerNameSchema)),
  }),
  decode: AGENT_ROW_DECODERS,
  execute: ({ db, agentId, disabledServers }) =>
    db
      .updateAgents({ disabledServers }, ownedAgent(agentId))
      .returning({ ...AGENT_COLUMNS, txid: CURRENT_TXID }),
});

const updateAgentPermissionModeRow = findRowOption({
  Request: Schema.Struct({
    db: MemberDatabaseSchema,
    agentId: Schema.String,
    permissionMode: agentPermissionModeSchema,
  }),
  decode: AGENT_ROW_DECODERS,
  execute: ({ db, agentId, permissionMode }) =>
    db
      .updateAgents({ permissionMode }, ownedAgent(agentId))
      .returning({ ...AGENT_COLUMNS, txid: CURRENT_TXID }),
});

const updateManagerFaceRow = findRowOption({
  Request: Schema.Struct({
    db: MemberDatabaseSchema,
    agentId: Schema.String,
    face: managerFaceSchema,
  }),
  decode: AGENT_ROW_DECODERS,
  execute: ({ db, agentId, face }) =>
    db
      .updateAgents(
        { face: drawableManagerFace(face) },
        and(ownedAgent(agentId), eq(agentTable.kind, AGENT_KIND.MANAGER)),
      )
      .returning({ ...AGENT_COLUMNS, txid: CURRENT_TXID }),
});

const ManagerBackgroundWriteSchema = Schema.Struct({
  db: MemberDatabaseSchema,
  agentId: Schema.String,
  background: Schema.NullOr(managerBackgroundSchema),
});

const updateManagerBackgroundRow = findRowOption({
  Request: ManagerBackgroundWriteSchema,
  decode: AGENT_ROW_DECODERS,
  execute: ({ db, agentId, background }) =>
    db
      .updateAgents(
        { background },
        and(ownedAgent(agentId), eq(agentTable.kind, AGENT_KIND.MANAGER)),
      )
      .returning({ ...AGENT_COLUMNS, txid: CURRENT_TXID }),
});

const ManagerPersonalNameSchema = Schema.Struct({
  db: MemberDatabaseSchema,
  agentId: Schema.String,
  personalName: ManagerPersonalNameColumnSchema,
});

const updateManagerPersonalNameRow = findRowOption({
  Request: ManagerPersonalNameSchema,
  decode: AGENT_ROW_DECODERS,
  execute: ({ db, agentId, personalName }) =>
    db
      .updateAgents(
        { personalName },
        and(ownedAgent(agentId), eq(agentTable.kind, AGENT_KIND.MANAGER)),
      )
      .returning({ ...AGENT_COLUMNS, txid: CURRENT_TXID }),
});

const updateManagerInstructionsRow = findRowOption({
  Request: Schema.Struct({
    db: MemberDatabaseSchema,
    agentId: Schema.String,
    instructions: Schema.NullOr(Schema.String),
  }),
  decode: AGENT_ROW_DECODERS,
  execute: ({ db, agentId, instructions }) =>
    db
      .updateAgents(
        { instructions, managerTemplate: null },
        and(ownedAgent(agentId), eq(agentTable.kind, AGENT_KIND.MANAGER)),
      )
      .returning({ ...AGENT_COLUMNS, txid: CURRENT_TXID }),
});

const ManagerCredentialSourceSchema = Schema.Struct({
  db: MemberDatabaseSchema,
  agentId: Schema.String,
  credentialSource: agentCredentialSourceSchema,
});

const updateManagerCredentialSourceRow = findRowOption({
  Request: ManagerCredentialSourceSchema,
  decode: AGENT_ROW_DECODERS,
  execute: ({ db, agentId, credentialSource }) =>
    db
      .updateAgents(
        { credentialSource },
        and(ownedAgent(agentId), eq(agentTable.kind, AGENT_KIND.MANAGER)),
      )
      .returning({ ...AGENT_COLUMNS, txid: CURRENT_TXID }),
});

const lockAgentMentionedServers = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, conversationId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String, mentionedServers: DisabledServersColumnSchema }),
  execute: ({ userId, conversationId }) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id, mentionedServers: agentTable.mentionedServers })
        .from(agentTable)
        .where(and(eq(agentTable.conversationId, conversationId), agentReachableBy(userId)))
        .limit(1)
        .for("update"),
    ),
});

const readReachableMentionedServers = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String, mentionedServers: DisabledServersColumnSchema }),
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id, mentionedServers: agentTable.mentionedServers })
        .from(agentTable)
        .where(reachableAgent(userId, agentId)),
    ),
});

const MentionedServersChangeSchema = Schema.Struct({
  agentId: Schema.String,
  names: Schema.Array(agentServerNameSchema),
});

const ADDED_AFTER = 1_000_000;

const STANDING_SERVERS = sql`jsonb_array_elements_text(coalesce(${agentTable.mentionedServers}, '[]'::jsonb)) with ordinality as stood(name, place)`;

const addMentionedServers = SqlSchema.void({
  Request: MentionedServersChangeSchema,
  execute: ({ agentId, names }) =>
    Database.use((db) =>
      db
        .update(agentTable)
        .set({
          mentionedServers: sql`(select jsonb_agg(merged.name order by merged.place) from (select every.name, min(every.place) as place from (select stood.name, stood.place from ${STANDING_SERVERS} union all select added.name, added.place + ${ADDED_AFTER} from jsonb_array_elements_text(${JSON.stringify(names)}::jsonb) with ordinality as added(name, place)) as every group by every.name) as merged)`,
        })
        .where(eq(agentTable.id, agentId)),
    ),
});

const removeMentionedServers = SqlSchema.void({
  Request: MentionedServersChangeSchema,
  execute: ({ agentId, names }) =>
    Database.use((db) =>
      db
        .update(agentTable)
        .set({
          mentionedServers: sql`(select jsonb_agg(stood.name order by stood.place) from ${STANDING_SERVERS} where not exists (select 1 from jsonb_array_elements_text(${JSON.stringify(names)}::jsonb) as gone(name) where gone.name = stood.name))`,
        })
        .where(eq(agentTable.id, agentId)),
    ),
});

const setAgentMentionedServers = SqlSchema.void({
  Request: Schema.Struct({
    agentId: Schema.String,
    mentionedServers: Schema.NullOr(Schema.Array(agentServerNameSchema)),
  }),
  execute: ({ agentId, mentionedServers }) =>
    Database.use((db) =>
      db.update(agentTable).set({ mentionedServers }).where(eq(agentTable.id, agentId)),
    ),
});

const updateAgentBranchRow = SqlSchema.void({
  Request: Schema.Struct({
    userId: Schema.String,
    agentId: Schema.String,
    branch: Schema.NullOr(Schema.String),
  }),
  execute: ({ userId, agentId, branch }) =>
    Database.use((db) =>
      db.update(agentTable).set({ branch }).where(reachableAgent(userId, agentId)),
    ),
});

const updateAgentTargetDeviceRow = SqlSchema.void({
  Request: Schema.Struct({
    db: MemberDatabaseSchema,
    agentId: Schema.String,
    targetDeviceId: Schema.String,
  }),
  execute: ({ db, agentId, targetDeviceId }) =>
    db.updateAgents({ targetDeviceId }, ownedAgent(agentId)),
});

const runningTurn = alias(turns, "running_turn");

const TurnDescriptionNotesSchema = Schema.Struct({ turnId: Schema.String, taken: Schema.Int });

const reserveTurnNotes = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    conversationId: Schema.String,
    requested: Schema.Int,
  }),
  Result: TurnDescriptionNotesSchema,
  execute: ({ userId, conversationId, requested }) =>
    Database.use((db) =>
      db
        .update(turns)
        .set({ descriptionNotesTaken: sql`${turns.descriptionNotesTaken} + ${requested}` })
        .where(
          and(
            eq(turns.userId, userId),
            inArray(
              turns.id,
              db
                .select({ id: runningTurn.id })
                .from(runningTurn)
                .where(
                  and(
                    eq(runningTurn.userId, userId),
                    eq(runningTurn.conversationId, conversationId),
                    startedTurn(runningTurn),
                  ),
                )
                .orderBy(desc(runningTurn.queuedAt), desc(runningTurn.id))
                .limit(1),
            ),
          ),
        )
        .returning({ turnId: turns.id, taken: turns.descriptionNotesTaken }),
    ),
});

const releaseTurnNotes = SqlSchema.void({
  Request: Schema.Struct({ userId: Schema.String, turnId: Schema.String, released: Schema.Int }),
  execute: ({ userId, turnId, released }) =>
    Database.use((db) =>
      db
        .update(turns)
        .set({
          descriptionNotesTaken: sql`greatest(0, ${turns.descriptionNotesTaken} - ${released})`,
        })
        .where(and(eq(turns.userId, userId), eq(turns.id, turnId))),
    ),
});

const updateAgentTitle = findRowOption({
  Request: Schema.Struct({
    db: MemberDatabaseSchema,
    agentId: Schema.String,
    title: Schema.NullOr(Schema.String),
  }),
  decode: AGENT_ROW_DECODERS,
  execute: ({ db, agentId, title }) =>
    db
      .updateAgents({ title }, ownedAgent(agentId))
      .returning({ ...AGENT_COLUMNS, txid: CURRENT_TXID }),
});

export const noOpenPullRequest: SQL = notExists(
  queryBuilder
    .select({ one: agentPullRequest.agentId })
    .from(agentPullRequest)
    .where(
      and(
        eq(agentPullRequest.agentId, agentTable.id),
        inArray(agentPullRequest.state, [PULL_REQUEST_STATE.OPEN, PULL_REQUEST_STATE.DRAFT]),
      ),
    ),
);

export const noOpenInboxItem: SQL = notExists(
  queryBuilder
    .select({ one: inboxItem.id })
    .from(inboxItem)
    .where(and(eq(inboxItem.agentId, agentTable.id), eq(inboxItem.status, INBOX_STATUS.OPEN))),
);

const updateUnmovedArchived = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    agentId: Schema.String,
    seenSeq: Schema.Number,
    archivedAt: Schema.Date,
    archivedBy: ArchivedByColumnSchema,
  }),
  Result: IdRowSchema,
  execute: ({ userId, agentId, seenSeq, archivedAt, archivedBy }) =>
    Database.use((db) =>
      db
        .update(agentTable)
        .set({ archivedAt, archivedBy })
        .where(
          and(
            reachableAgent(userId, agentId),
            isNull(agentTable.archivedAt),
            noOpenPullRequest,
            noOpenInboxItem,
            exists(
              queryBuilder
                .select({ one: conversations.id })
                .from(conversations)
                .where(
                  and(
                    eq(conversations.id, agentTable.conversationId),
                    eq(conversations.nextMessageSeq, seenSeq),
                  ),
                ),
            ),
          ),
        )
        .returning({ id: agentTable.id }),
    ),
});

const updateAgentArchived = findRowOption({
  Request: Schema.Struct({
    db: MemberDatabaseSchema,
    agentId: Schema.String,
    archivedAt: Schema.NullOr(Schema.Date),
    archivedBy: ArchivedByColumnSchema,
  }),
  decode: AGENT_ROW_DECODERS,
  execute: ({ db, agentId, archivedAt, archivedBy }) =>
    db
      .updateAgents({ archivedAt, archivedBy }, ownedAgent(agentId))
      .returning({ ...AGENT_COLUMNS, txid: CURRENT_TXID }),
});

const fillAgentTitleRows = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String, title: Schema.String }),
  Result: IdRowSchema,
  execute: ({ userId, agentId, title }) =>
    Database.use((db) =>
      db
        .update(agentTable)
        .set({ title })
        .where(and(reachableAgent(userId, agentId), isNull(agentTable.title)))
        .returning({ id: agentTable.id }),
    ),
});

const settleAgentAuthorRow = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    agentId: Schema.String,
    author: AuthorColumnSchema,
  }),
  Result: Schema.Struct({ author: AuthorColumnSchema }),
  execute: ({ userId, agentId, author }) =>
    Database.use((db) =>
      db
        .update(agentTable)
        .set({ author: sql`coalesce(${agentTable.author}, ${author})` })
        .where(reachableAgent(userId, agentId))
        .returning({ author: agentTable.author }),
    ),
});

const updateAgentAuthor = SqlSchema.void({
  Request: Schema.Struct({
    userId: Schema.String,
    agentId: Schema.String,
    author: AuthorColumnSchema,
  }),
  execute: ({ userId, agentId, author }) =>
    Database.use((db) =>
      db.update(agentTable).set({ author }).where(reachableAgent(userId, agentId)),
    ),
});

const findAgentRouting = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String }),
  Result: Schema.Struct({
    runtime: Schema.NullOr(RuntimeColumnSchema),
    nativeSession: Schema.NullOr(Schema.String),
    runnerTokenHash: Schema.NullOr(Schema.String),
    payer: Schema.NullOr(PayerColumnSchema),
    subscriptionId: Schema.NullOr(Schema.String),
    pendingSwitch: Schema.NullOr(WireValueSchema),
    createdAt: InstantColumnSchema,
  }),
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .select({
          runtime: conversations.runtime,
          nativeSession: conversations.nativeSession,
          runnerTokenHash: agentTable.runnerTokenHash,
          payer: agentTable.payer,
          subscriptionId: agentTable.subscriptionId,
          pendingSwitch: pendingSwitchSql,
          createdAt: agentTable.createdAt,
        })
        .from(agentTable)
        .innerJoin(conversations, eq(conversations.id, agentTable.conversationId))
        .where(reachableAgent(userId, agentId))
        .limit(1),
    ),
});

const findVisibleAgentWorkspace = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String }),
  Result: Schema.Struct({ organizationId: Schema.String }),
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .select({ organizationId: agentTable.organizationId })
        .from(agentTable)
        .where(and(eq(agentTable.id, agentId), agentVisibleTo(userId)))
        .limit(1),
    ),
});

function reachableAgentConversation(userId: string, agentId: string): SQL {
  return inArray(
    conversations.id,
    queryBuilder
      .select({ id: agentTable.conversationId })
      .from(agentTable)
      .where(reachableAgent(userId, agentId)),
  );
}

const updateAgentNativeSession = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    agentId: Schema.String,
    nativeSession: Schema.NullOr(Schema.String),
  }),
  Result: IdRowSchema,
  execute: ({ userId, agentId, nativeSession }) =>
    Database.use((db) =>
      db
        .update(conversations)
        .set({ nativeSession })
        .where(reachableAgentConversation(userId, agentId))
        .returning({ id: conversations.id }),
    ),
});

const updateConversationRuntime = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    agentId: Schema.String,
    runtime: RuntimeColumnSchema,
  }),
  Result: IdRowSchema,
  execute: ({ userId, agentId, runtime }) =>
    Database.use((db) =>
      db
        .update(conversations)
        .set({ runtime })
        .where(reachableAgentConversation(userId, agentId))
        .returning({ id: conversations.id }),
    ),
});

const clearPayer = SqlSchema.void({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String }),
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .update(agentTable)
        .set({ payer: null, subscriptionId: null })
        .where(reachableAgent(userId, agentId)),
    ),
});

const findNativeHanded = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, conversationId: Schema.String }),
  Result: Schema.Struct({ handed: Schema.NullOr(WireValueSchema) }),
  execute: ({ userId, conversationId }) =>
    Database.use((db) =>
      db
        .select({ handed: conversations.nativeHanded })
        .from(conversations)
        .where(and(eq(conversations.id, conversationId), eq(conversations.userId, userId))),
    ),
});

const updateNativeHanded = SqlSchema.void({
  Request: Schema.Struct({
    userId: Schema.String,
    conversationId: Schema.String,
    handed: WireValueSchema,
  }),
  execute: ({ userId, conversationId, handed }) =>
    Database.use((db) =>
      db
        .update(conversations)
        .set({ nativeHanded: keptSwitchKeys(handed) })
        .where(and(eq(conversations.id, conversationId), eq(conversations.userId, userId))),
    ),
});

const updatePendingSwitch = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    conversationId: Schema.String,
    pending: Schema.NullOr(WireValueSchema),
  }),
  Result: IdRowSchema,
  execute: ({ userId, conversationId, pending }) =>
    Database.use((db) =>
      db
        .update(conversations)
        .set({
          nativeHanded:
            pending === null
              ? sql`${conversations.nativeHanded} - ${HANDED_SWITCH_KEY.PENDING}::text`
              : sql`coalesce(${conversations.nativeHanded}, '{}'::jsonb) || jsonb_build_object(${HANDED_SWITCH_KEY.PENDING}::text, ${JSON.stringify(pending)}::jsonb)`,
        })
        .where(and(eq(conversations.id, conversationId), eq(conversations.userId, userId)))
        .returning({ id: conversations.id }),
    ),
});

const updateSwitchedBefore = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, conversationId: Schema.String }),
  Result: IdRowSchema,
  execute: ({ userId, conversationId }) =>
    Database.use((db) =>
      db
        .update(conversations)
        .set({
          nativeHanded: sql`(coalesce(${conversations.nativeHanded}, '{}'::jsonb) - ${HANDED_SWITCH_KEY.PENDING}::text) || jsonb_build_object(${HANDED_SWITCH_KEY.BEFORE}::text, ${conversations.nextMessageSeq})`,
        })
        .where(and(eq(conversations.id, conversationId), eq(conversations.userId, userId)))
        .returning({ id: conversations.id }),
    ),
});

const findRunnerTokenConversation = SqlSchema.findOneOption({
  Request: Schema.Struct({ runnerTokenHash: Schema.String }),
  Result: Schema.Struct({
    userId: Schema.String,
    conversationId: Schema.String,
    runtimeSessionId: Schema.NullOr(Schema.String),
    launch: Schema.Number,
  }),
  execute: ({ runnerTokenHash }) =>
    Database.use((db) =>
      db
        .select({
          userId: conversations.userId,
          conversationId: conversations.id,
          runtimeSessionId: conversations.runtimeSessionId,
          launch: agentTable.runnerLaunch,
        })
        .from(agentTable)
        .innerJoin(conversations, eq(conversations.id, agentTable.conversationId))
        .where(
          and(
            eq(agentTable.runnerTokenHash, runnerTokenHash),
            eq(conversations.kind, CONVERSATION_KIND.AGENT),
            isNotNull(conversations.userId),
          ),
        )
        .limit(1),
    ),
});

const findNativeAgentConversation = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ conversationId: Schema.String }),
  execute: (agentId) =>
    Database.use((db) =>
      db
        .select({ conversationId: conversations.id })
        .from(agentTable)
        .innerJoin(conversations, eq(conversations.id, agentTable.conversationId))
        .where(
          and(eq(agentTable.id, agentId), inArray(conversations.runtime, [...NATIVE_RUNTIMES])),
        ),
    ),
});

const findNativeRuntimes = SqlSchema.findAll({
  Request: Schema.Struct({ conversationIds: Schema.Array(Schema.String) }),
  Result: Schema.Struct({
    conversationId: Schema.String,
    runtime: Schema.Literals(NATIVE_RUNTIMES),
    pendingSwitch: Schema.NullOr(WireValueSchema),
  }),
  execute: ({ conversationIds }) =>
    Database.use((db) =>
      db
        .select({
          conversationId: conversations.id,
          runtime: conversations.runtime,
          pendingSwitch: pendingSwitchSql,
        })
        .from(conversations)
        .where(
          and(
            inArray(conversations.id, [...conversationIds]),
            inArray(conversations.runtime, [...NATIVE_RUNTIMES]),
          ),
        ),
    ),
});

const findOpenSandboxes = SqlSchema.findAll({
  Request: Schema.Struct({ conversationIds: Schema.Array(Schema.String) }),
  Result: Schema.Struct({ conversationId: Schema.String }),
  execute: ({ conversationIds }) =>
    Database.use((db) =>
      db
        .select({ conversationId: conversations.id })
        .from(conversations)
        .where(
          and(
            inArray(conversations.id, [...conversationIds]),
            isNotNull(conversations.runtimeSessionId),
          ),
        ),
    ),
});

const NativeRouteSchema = Schema.Struct({
  runtime: Schema.Literals(NATIVE_RUNTIMES),
  payer: Schema.NullOr(PayerColumnSchema),
  switchPending: Schema.Boolean,
});

const findNativeRoute = SqlSchema.findOneOption({
  Request: Schema.Struct({ conversationId: Schema.String }),
  Result: NativeRouteSchema,
  execute: ({ conversationId }) =>
    Database.use((db) =>
      db
        .select({
          runtime: conversations.runtime,
          payer: agentTable.payer,
          switchPending: switchPendingSql,
        })
        .from(agentTable)
        .innerJoin(conversations, eq(conversations.id, agentTable.conversationId))
        .where(
          and(
            eq(conversations.id, conversationId),
            inArray(conversations.runtime, [...NATIVE_RUNTIMES]),
          ),
        )
        .limit(1),
    ),
});

const updateAgentRunnerToken = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    agentId: Schema.String,
    runnerTokenHash: Schema.NullOr(Schema.String),
    launchedAt: Schema.NullOr(Schema.Date),
  }),
  Result: Schema.Struct({ id: Schema.String, launch: Schema.Number }),
  execute: ({ userId, agentId, runnerTokenHash, launchedAt }) =>
    Database.use((db) =>
      db
        .update(agentTable)
        .set(
          runnerTokenHash === null
            ? { runnerTokenHash }
            : {
                runnerTokenHash,
                runnerLaunch: sql`${agentTable.runnerLaunch} + 1`,
                runnerLaunchedAt: launchedAt,
              },
        )
        .where(reachableAgent(userId, agentId))
        .returning({ id: agentTable.id, launch: agentTable.runnerLaunch }),
    ),
});

const updateAgentRunnerLaunch = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    agentId: Schema.String,
    runnerTokenHash: Schema.String,
    payer: PayerColumnSchema,
    subscriptionId: Schema.NullOr(Schema.String),
    launchedAt: Schema.Date,
  }),
  Result: Schema.Struct({ launch: Schema.Number }),
  execute: ({ userId, agentId, launchedAt, ...launched }) =>
    Database.use((db) =>
      db
        .update(agentTable)
        .set({
          ...launched,
          runnerLaunch: sql`${agentTable.runnerLaunch} + 1`,
          runnerLaunchedAt: launchedAt,
        })
        .where(reachableAgent(userId, agentId))
        .returning({ launch: agentTable.runnerLaunch }),
    ),
});

const updateAgentRunnerLaunchedAt = (db: ScopedDatabase) =>
  SqlSchema.void({
    Request: Schema.Struct({
      agentId: Schema.String,
      launch: Schema.Number,
      launchedAt: Schema.Date,
    }),
    execute: ({ agentId, launch, launchedAt }) =>
      Database.use((raw) =>
        raw
          .update(agentTable)
          .set({ runnerLaunchedAt: launchedAt })
          .where(
            and(
              inArray(
                agentTable.id,
                db.selectAgents({ id: agentTable.id }, eq(agentTable.id, agentId)),
              ),
              eq(agentTable.runnerLaunch, launch),
            ),
          ),
      ),
  });

const updateRunnerTokenRestored = SqlSchema.void({
  Request: Schema.Struct({
    userId: Schema.String,
    agentId: Schema.String,
    runnerTokenHash: Schema.String,
  }),
  execute: ({ userId, agentId, runnerTokenHash }) =>
    Database.use((db) =>
      db
        .update(agentTable)
        .set({ runnerTokenHash })
        .where(and(reachableAgent(userId, agentId), isNull(agentTable.runnerTokenHash))),
    ),
});

const findRunnerLaunch = SqlSchema.findOneOption({
  Request: Schema.Struct({ agentId: Schema.String }),
  Result: Schema.Struct({ launch: Schema.Number }),
  execute: ({ agentId }) =>
    Database.use((db) =>
      db
        .select({ launch: agentTable.runnerLaunch })
        .from(agentTable)
        .where(eq(agentTable.id, agentId))
        .limit(1),
    ),
});

const AgentStepColumnSchema = Schema.Struct({
  inputTokens: Schema.Number,
  outputTokens: Schema.Number,
  cachedInputTokens: Schema.optionalKey(Schema.Number),
  cacheWriteTokens: Schema.optionalKey(Schema.Number),
  systemPromptTokens: Schema.Number,
  toolDefinitionTokens: Schema.Number,
  briefTokens: Schema.Number,
  at: Schema.Number,
});

const updateAgentStep = SqlSchema.void({
  Request: Schema.Struct({
    userId: Schema.String,
    agentId: Schema.String,
    lastStep: AgentStepColumnSchema,
  }),
  execute: ({ userId, agentId, lastStep }) =>
    Database.use((db) =>
      db.update(agentTable).set({ lastStep }).where(reachableAgent(userId, agentId)),
    ),
});

const LIVE_STEP_TTL = Duration.days(7);

type LiveStepOwner = Pick<Agent, "id" | "userId">;

const liveStepKey = ({ id, userId }: LiveStepOwner) => `agent-live-step:${userId}:${id}`;

const decodeLiveStep = Schema.decodeUnknownEffect(Schema.NullOr(AgentStepColumnSchema));

const findLiveStep = (agent: LiveStepOwner) =>
  Effect.gen(function* () {
    const { use } = yield* Redis;
    const kept = yield* use((client) => client.get(liveStepKey(agent)));

    return yield* decodeLiveStep(kept);
  });

const newestStep = (agent: LiveStepOwner, kept: StoredAgentStep | null) =>
  findLiveStep(agent).pipe(
    Effect.catch((failure) =>
      Effect.as(Effect.logWarning(`an agent's live step could not be read: ${failure._tag}`), null),
    ),
    Effect.map((live) => (live === null || (kept !== null && kept.at > live.at) ? kept : live)),
  );

const findOwnedStep = (db: ScopedDatabase) =>
  findRowOption({
    Request: Schema.String,
    decode: { lastStep: Schema.NullOr(AgentStepColumnSchema) },
    execute: (agentId) =>
      db
        .selectAgents(
          { ownerId: agentTable.userId, lastStep: agentTable.lastStep },
          ownedAgent(agentId),
        )
        .limit(1),
  });

const updateAgentCompaction = SqlSchema.void({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String, at: Schema.Date }),
  execute: ({ userId, agentId, at }) =>
    Database.use((db) =>
      db.update(agentTable).set({ compactedAt: at }).where(reachableAgent(userId, agentId)),
    ),
});

const AGENT_CONTEXT_ROW_DECODERS = {
  lastStep: Schema.NullOr(AgentStepColumnSchema),
};

const findAgentContext = findRowOption({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String }),
  decode: AGENT_CONTEXT_ROW_DECODERS,
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .select({
          ownerId: agentTable.userId,
          model: agentTable.model,
          contextWindow: agentTable.contextWindow,
          lastStep: agentTable.lastStep,
          compactedAt: agentTable.compactedAt,
        })
        .from(agentTable)
        .where(reachableAgent(userId, agentId))
        .limit(1),
    ),
});

const AgentsOfTaskSchema = Schema.Struct({
  userId: Schema.String,
  taskId: Schema.String,
  includeArchived: Schema.Boolean,
});

function ofReachedTask({ userId, taskId, includeArchived }: typeof AgentsOfTaskSchema.Type) {
  return and(
    reachableTask(userId, taskId),
    agentVisibleTo(userId),
    includeArchived ? undefined : isNull(agentTable.archivedAt),
  );
}

const findAgentsOfTask = findRows({
  Request: AgentsOfTaskSchema,
  decode: AGENT_ROW_DECODERS,
  execute: (request) =>
    Database.use((db) =>
      db
        .select(AGENT_COLUMNS)
        .from(agentTable)
        .innerJoin(task, eq(task.id, agentTable.taskId))
        .where(and(AGENT_OWNED, ofReachedTask(request)))
        .orderBy(asc(agentTable.createdAt), asc(agentTable.id)),
    ),
});

const findAgentLinesOfTask = findRows({
  Request: Schema.Struct({
    db: MemberDatabaseSchema,
    ...Struct.omit(AgentsOfTaskSchema.fields, ["userId"]),
  }),
  decode: AGENT_LINE_ROW_DECODERS,
  execute: ({ db, taskId, includeArchived }) =>
    db
      .selectAgents(
        AGENT_LINE_COLUMNS,
        and(
          eq(agentTable.taskId, taskId),
          includeArchived ? undefined : isNull(agentTable.archivedAt),
        ),
      )
      .orderBy(asc(agentTable.createdAt), asc(agentTable.id)),
});

export function containing(words: string): string {
  return `%${words.replace(/[\\%_]/gu, (special) => `\\${special}`)}%`;
}

export const AGENT_SHOWN_NAME = sql<string>`coalesce(
  ${agentTable.title},
  ${agentTable.automationOrigin} ->> 'name',
  replace(regexp_replace(${agentTable.model}, '^[^/]*/', ''), '-', ' ')
)`;

function ofTemplatesHolding(word: string): SQL | undefined {
  const lowered = word.toLowerCase();

  const holding = MANAGER_TEMPLATES.filter((template) =>
    MANAGER_TEMPLATE_DRAFT[template].instructions.toLowerCase().includes(lowered),
  );

  return holding.length === 0
    ? undefined
    : and(
        eq(agentTable.kind, AGENT_KIND.MANAGER),
        isNull(agentTable.instructions),
        inArray(agentTable.managerTemplate, holding),
      );
}

function agentNamed(query: string): SQL | undefined {
  const split = query.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const literal = query.replaceAll("\u0000", "").trim();
  const words = split.length > 0 ? split : [literal].filter(Boolean);

  if (words.length === 0) return query.trim() === "" ? undefined : sql`false`;

  return and(
    ...words.map((word) => {
      const pattern = containing(word);

      return or(
        ilike(AGENT_SHOWN_NAME, pattern),
        ilike(agentTable.personalName, pattern),
        ilike(AGENT_HOME_REPOSITORY, pattern),
        and(eq(agentTable.kind, AGENT_KIND.MANAGER), ilike(agentTable.instructions, pattern)),
        ofTemplatesHolding(word),
        exists(
          queryBuilder
            .select({ one: task.id })
            .from(task)
            .where(and(eq(task.id, agentTable.taskId), ilike(task.name, pattern))),
        ),
      );
    }),
  );
}

const AgentAroundSchema = Schema.Struct({
  agentId: Schema.String,
  taskId: Schema.NullOr(Schema.String),
  startedByAgentId: Schema.NullOr(Schema.String),
});

export const ARCHIVED_AGENTS = {
  EXCLUDE: "exclude",
  INCLUDE: "include",
  ONLY: "only",
} as const;

export type ArchivedAgents = (typeof ARCHIVED_AGENTS)[keyof typeof ARCHIVED_AGENTS];

const WorkspaceAgentsSchema = Schema.Struct({
  organizationId: Schema.String,
  repository: Schema.NullOr(Schema.String),
  taskId: Schema.NullOr(Schema.String),
  words: Schema.NullOr(Schema.String),
  archived: Schema.Literals(Object.values(ARCHIVED_AGENTS)),
  startedBy: Schema.NullOr(Schema.String),
  manager: Schema.NullOr(Schema.Boolean),
  automation: Schema.NullOr(Schema.Boolean),
  automationId: Schema.NullOr(Schema.String),
  taskStatus: Schema.NullOr(taskStatusSchema),
  newestTurn: Schema.NullOr(
    Schema.Struct({
      statuses: Schema.Array(Schema.Literals(Object.values(TURN_STATUS))),
      none: Schema.Boolean,
    }),
  ),
  pullRequest: Schema.NullOr(Schema.Struct({ repository: Schema.String, number: Schema.Number })),
  except: Schema.NullOr(Schema.String),
  around: Schema.NullOr(AgentAroundSchema),
  offset: Schema.Number,
  limit: Schema.Number,
});

function ofAnyAutomation(): SQL {
  return sql`(${agentAutomationRunSql(agentTable)} or ${agentTable.automationRunId} is not null)`;
}

function ofAutomation(automationId: string): SQL {
  return (
    or(
      eq(agentTable.automationId, automationId),
      exists(
        queryBuilder
          .select({ one: automationRun.id })
          .from(automationRun)
          .where(
            and(
              eq(automationRun.id, agentTable.automationRunId),
              eq(automationRun.automationId, automationId),
            ),
          ),
      ),
    ) ?? eq(agentTable.automationId, automationId)
  );
}

function linkedPullRequest(pullRequest: { readonly repository: string; readonly number: number }) {
  return exists(
    queryBuilder
      .select({ one: agentPullRequest.agentId })
      .from(agentPullRequest)
      .where(
        and(
          eq(agentPullRequest.agentId, agentTable.id),
          namesDeliveredRepository(agentPullRequest.repository, pullRequest.repository),
          eq(agentPullRequest.number, pullRequest.number),
        ),
      ),
  );
}

function newestTurnStands(asked: NewestTurnAsked): SQL {
  const ofAgent = eq(turns.conversationId, agentTable.conversationId);

  const newest = queryBuilder
    .select({ status: turns.status })
    .from(turns)
    .where(ofAgent)
    .orderBy(desc(turns.queuedAt), desc(turns.id))
    .limit(1);

  const none = notExists(queryBuilder.select({ one: turns.id }).from(turns).where(ofAgent));

  const statuses =
    asked.statuses.length === 0 ? undefined : inArray(sql`(${newest})`, [...asked.statuses]);

  return or(statuses, asked.none ? none : undefined) ?? sql`false`;
}

function archivedWhere(archived: ArchivedAgents): SQL | undefined {
  switch (archived) {
    case ARCHIVED_AGENTS.EXCLUDE:
      return isNull(agentTable.archivedAt);
    case ARCHIVED_AGENTS.INCLUDE:
      return undefined;
    case ARCHIVED_AGENTS.ONLY:
      return isNotNull(agentTable.archivedAt);
  }
}

function ofWorkspace(request: typeof WorkspaceAgentsSchema.Type) {
  const { organizationId, repository, taskId, words, except } = request;

  return and(
    eq(agentTable.organizationId, organizationId),
    request.startedBy === null ? undefined : eq(agentTable.userId, request.startedBy),
    request.manager === null
      ? undefined
      : request.manager
        ? eq(agentTable.kind, AGENT_KIND.MANAGER)
        : ne(agentTable.kind, AGENT_KIND.MANAGER),
    archivedWhere(request.archived),
    request.automation === null
      ? undefined
      : request.automation
        ? ofAnyAutomation()
        : sql`not ${ofAnyAutomation()}`,
    request.automationId === null ? undefined : ofAutomation(request.automationId),
    request.taskStatus === null
      ? undefined
      : exists(
          queryBuilder
            .select({ one: task.id })
            .from(task)
            .where(and(eq(task.id, agentTable.taskId), eq(task.status, request.taskStatus))),
        ),
    request.newestTurn === null ? undefined : newestTurnStands(request.newestTurn),
    taskId === null ? undefined : eq(agentTable.taskId, taskId),
    words === null ? undefined : agentNamed(words),
    request.pullRequest === null ? undefined : linkedPullRequest(request.pullRequest),
    except === null ? undefined : ne(agentTable.id, except),
    repository === null
      ? undefined
      : eq(sql`lower(${AGENT_HOME_REPOSITORY})`, repository.toLowerCase()),
  );
}

function ownOfAgent(around: typeof AgentAroundSchema.Type): SQL {
  const started = eq(agentTable.startedByAgentId, around.agentId);

  return around.startedByAgentId === null
    ? started
    : (or(started, eq(agentTable.id, around.startedByAgentId)) ?? started);
}

function workspaceListOrder(request: typeof WorkspaceAgentsSchema.Type): SQL[] {
  const { around, words } = request;
  const newest = [desc(agentTable.createdAt), desc(agentTable.id)];

  if (around === null) {
    return words === null
      ? newest
      : [sql`case when ${agentTable.kind} = ${AGENT_KIND.MANAGER} then 0 else 1 end`, ...newest];
  }

  const onTask = around.taskId === null ? sql`false` : eq(agentTable.taskId, around.taskId);
  const nearness = sql`case when ${ownOfAgent(around)} then 0 when ${onTask} then 1 else 2 end`;

  return [nearness, ...newest];
}

const findAgentsOfWorkspace = findRows({
  Request: Schema.Struct({ userId: Schema.String, ...WorkspaceAgentsSchema.fields }),
  decode: AGENT_ROW_DECODERS,
  execute: ({ userId, ...request }) =>
    Database.use((db) =>
      db
        .select(AGENT_COLUMNS)
        .from(agentTable)
        .where(and(AGENT_OWNED, agentVisibleTo(userId), ofWorkspace(request)))
        .orderBy(...workspaceListOrder(request))
        .offset(request.offset)
        .limit(request.limit),
    ),
});

const findAgentsOfDeletedWorkspace = findRows({
  Request: Schema.Struct({
    organizationId: Schema.String,
    offset: Schema.Number,
    limit: Schema.Number,
  }),
  decode: AGENT_ROW_DECODERS,
  execute: ({ organizationId, offset, limit }) =>
    Database.use((db) =>
      db
        .select(AGENT_COLUMNS)
        .from(agentTable)
        .where(
          and(
            AGENT_OWNED,
            eq(agentTable.organizationId, organizationId),
            isNull(agentTable.archivedAt),
          ),
        )
        .orderBy(asc(agentTable.createdAt), asc(agentTable.id))
        .offset(offset)
        .limit(limit),
    ),
});

const findAgentsOfLeaver = findRows({
  Request: Schema.Struct({ organizationId: Schema.String, userId: Schema.String }),
  decode: AGENT_ROW_DECODERS,
  execute: ({ organizationId, userId }) =>
    Database.use((db) =>
      db
        .select(AGENT_COLUMNS)
        .from(agentTable)
        .where(
          and(
            eq(agentTable.organizationId, organizationId),
            eq(agentTable.userId, userId),
            isNull(agentTable.archivedAt),
          ),
        )
        .orderBy(asc(agentTable.createdAt), asc(agentTable.id)),
    ),
});

const findAgentLinesOfWorkspace = findRows({
  Request: Schema.Struct({ db: MemberDatabaseSchema, ...WorkspaceAgentsSchema.fields }),
  decode: AGENT_LINE_ROW_DECODERS,
  execute: ({ db, ...request }) =>
    db
      .selectAgents(AGENT_LINE_COLUMNS, ofWorkspace(request))
      .orderBy(...workspaceListOrder(request))
      .offset(request.offset)
      .limit(request.limit),
});

export const PublishedColumnSchema = Schema.Struct({
  ...agentPullRequestSchema.fields,
  headSha: Schema.optionalKey(Schema.String),
  mergedAt: Schema.optionalKey(Schema.Number),
});

const PublishedReadColumnSchema = Schema.Struct({
  at: Schema.Number,
  branch: Schema.NullOr(Schema.String),
  pushed: Schema.Boolean,
});

const updateAgentPublishedRead = SqlSchema.void({
  Request: Schema.Struct({
    userId: Schema.String,
    agentId: Schema.String,
    publishedRead: PublishedReadColumnSchema,
  }),
  execute: ({ userId, agentId, publishedRead }) =>
    Database.use((db) =>
      db.update(agentTable).set({ publishedRead }).where(reachableAgent(userId, agentId)),
    ),
});

const updateAgentPublishedReadForgotten = SqlSchema.void({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String }),
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db.update(agentTable).set({ publishedRead: null }).where(reachableAgent(userId, agentId)),
    ),
});

const PULL_REQUESTS_NEWEST_FIRST = sql`order by ${agentPullRequest.createdAt} desc, ${agentPullRequest.number} desc`;

const LISTED_PULL_REQUEST = sql`${agentPullRequest.pullRequest} || jsonb_build_object('repository', ${agentPullRequest.repository})`;

const PULL_REQUESTS_OF_AGENT = sql<
  readonly AgentPullRequest[]
>`(select coalesce(jsonb_agg(${LISTED_PULL_REQUEST} ${PULL_REQUESTS_NEWEST_FIRST}), '[]'::jsonb) from ${agentPullRequest} where ${agentPullRequest.agentId} = ${agentTable.id})`;

export const PULL_REQUEST_ARRAY_OF_AGENT = sql<
  readonly AgentPullRequest[]
>`array(select ${LISTED_PULL_REQUEST} from ${agentPullRequest} where ${agentPullRequest.agentId} = ${agentTable.id} ${PULL_REQUESTS_NEWEST_FIRST})`;

export function pullRequestOfBranch(
  agentId: SQLWrapper,
  repository: SQLWrapper,
  branch: SQLWrapper,
): SQL<StoredPullRequest | null> {
  return sql<StoredPullRequest | null>`(select ${agentPullRequest.pullRequest} from ${agentPullRequest} where ${agentPullRequest.agentId} = ${agentId} and lower(${agentPullRequest.repository}) = lower(${repository}) and ${agentPullRequest.headBranch} = ${branch} order by ${agentPullRequest.createdAt} desc, ${agentPullRequest.number} desc limit 1)`;
}

export const PULL_REQUEST_OF_AGENT_BRANCH = /* @__PURE__ */ pullRequestOfBranch(
  agentTable.id,
  AGENT_HOME_REPOSITORY,
  AGENT_HOME_BRANCH,
);

const findAgentPublished = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String }),
  Result: Schema.Struct({
    published: Schema.NullOr(PublishedColumnSchema),
    publishedRead: Schema.NullOr(PublishedReadColumnSchema),
  }),
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .select({
          published: PULL_REQUEST_OF_AGENT_BRANCH,
          publishedRead: agentTable.publishedRead,
        })
        .from(agentTable)
        .where(reachableAgent(userId, agentId))
        .limit(1),
    ),
});

const findMergedAgentOfTask = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, taskId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, taskId }) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentTable)
        .innerJoin(task, eq(task.id, agentTable.taskId))
        .where(
          and(
            eq(task.id, taskId),
            taskReachableBy(userId),
            exists(
              queryBuilder
                .select({ one: agentPullRequest.agentId })
                .from(agentPullRequest)
                .where(
                  and(
                    eq(agentPullRequest.agentId, agentTable.id),
                    eq(agentPullRequest.state, PULL_REQUEST_STATE.MERGED),
                  ),
                ),
            ),
          ),
        )
        .limit(1),
    ),
});

const findPublishedAgentsById = findRows({
  Request: Schema.Struct({ userId: Schema.String, agentIds: Schema.Array(Schema.String) }),
  decode: {
    ...AGENT_ROW_DECODERS,
    published: Schema.NullOr(agentPullRequestSchema),
    pullRequests: Schema.Array(agentPullRequestSchema),
  },
  execute: ({ userId, agentIds }) =>
    Database.use((db) =>
      db
        .select({
          ...AGENT_COLUMNS,
          published: PULL_REQUEST_OF_AGENT_BRANCH,
          pullRequests: PULL_REQUESTS_OF_AGENT,
        })
        .from(agentTable)
        .where(and(inArray(agentTable.id, [...agentIds]), AGENT_OWNED, agentVisibleTo(userId)))
        .orderBy(asc(agentTable.createdAt), asc(agentTable.id)),
    ),
});

const findStartedFrom = SqlSchema.findAll({
  Request: Schema.Struct({
    db: MemberDatabaseSchema,
    agentIds: Schema.Array(Schema.String),
    perSource: Schema.Number,
  }),
  Result: Schema.Struct({
    id: Schema.String,
    title: Schema.NullOr(Schema.String),
    startedFrom: StartedFromColumnSchema,
  }),
  execute: ({ db, agentIds, perSource }) => {
    const ranked = db
      .selectAgents(
        {
          id: agentTable.id,
          title: agentTable.title,
          startedFrom: agentTable.startedFrom,
          createdAt: agentTable.createdAt,
          rank: sql<number>`row_number() over (partition by (${agentTable.startedFrom}->>'agentId') order by ${agentTable.createdAt}, ${agentTable.id})`.as(
            "rank",
          ),
        },
        inArray(sql`(${agentTable.startedFrom}->>'agentId')`, [...agentIds]),
      )
      .as("ranked");

    return Database.use((all) =>
      all
        .select({ id: ranked.id, title: ranked.title, startedFrom: ranked.startedFrom })
        .from(ranked)
        .where(lte(ranked.rank, perSource))
        .orderBy(asc(ranked.createdAt), asc(ranked.id)),
    );
  },
});

function namesDeliveredRepository(column: SQLWrapper, repository: string): SQL {
  return eq(sql`lower(${column})`, repository.toLowerCase());
}

const OnBranchesSchema = Schema.Struct({
  repository: Schema.String,
  branches: Schema.Array(Schema.String),
  limit: Schema.Number,
  unarchivedOnly: Schema.Boolean,
});

const OnPullRequestSchema = Schema.Struct({
  repository: Schema.String,
  number: Schema.Number,
  limit: Schema.Number,
  unarchivedOnly: Schema.Boolean,
});

const OnHeadSchema = Schema.Struct({
  repository: Schema.String,
  branches: Schema.Array(Schema.String),
  sha: Schema.String,
  limit: Schema.Number,
  unarchivedOnly: Schema.Boolean,
});

function unarchivedWhere(unarchivedOnly: boolean) {
  return unarchivedOnly ? isNull(agentTable.archivedAt) : undefined;
}

const findAgentsOnBranches = findRows({
  Request: OnBranchesSchema,
  decode: AGENT_ROW_DECODERS,
  execute: ({ repository, branches, limit, unarchivedOnly }) =>
    Database.use((db) =>
      db
        .select({
          ...AGENT_COLUMNS,
          userId: agentTable.userId,
          onRepository: agentRepository.repository,
          onBranch: agentRepository.headBranch,
          onExtra: sql<boolean>`${agentRepository.position} <> ${PRIMARY_POSITION}`,
        })
        .from(agentRepository)
        .innerJoin(agentTable, eq(agentTable.id, agentRepository.agentId))
        .where(
          and(
            namesDeliveredRepository(agentRepository.repository, repository),
            inArray(agentRepository.headBranch, [...branches]),
            AGENT_OWNED,
            unarchivedWhere(unarchivedOnly),
          ),
        )
        .orderBy(desc(agentTable.createdAt), asc(agentTable.id), asc(agentRepository.position))
        .limit(limit),
    ),
});

const ON_LINKED_COLUMNS = {
  ...AGENT_COLUMNS,
  userId: agentTable.userId,
  onRepository: agentPullRequest.repository,
  onBranch: sql<string | null>`${agentPullRequest.headBranch}`,
  onExtra: sql<boolean>`lower(${agentPullRequest.repository}) <> lower(coalesce(${PRIMARY_REPOSITORY}, ''))`,
};

const findAgentsOnLinkedBranches = findRows({
  Request: OnBranchesSchema,
  decode: AGENT_ROW_DECODERS,
  execute: ({ repository, branches, limit, unarchivedOnly }) =>
    Database.use((db) =>
      db
        .select(ON_LINKED_COLUMNS)
        .from(agentPullRequest)
        .innerJoin(agentTable, eq(agentTable.id, agentPullRequest.agentId))
        .where(
          and(
            namesDeliveredRepository(agentPullRequest.repository, repository),
            inArray(agentPullRequest.headBranch, [...branches]),
            AGENT_OWNED,
            unarchivedWhere(unarchivedOnly),
          ),
        )
        .orderBy(desc(agentTable.createdAt), asc(agentTable.id))
        .limit(limit),
    ),
});

const findAgentsOnHead = findRows({
  Request: OnHeadSchema,
  decode: AGENT_ROW_DECODERS,
  execute: ({ repository, branches, sha, limit, unarchivedOnly }) =>
    Database.use((db) =>
      db
        .select(ON_LINKED_COLUMNS)
        .from(agentPullRequest)
        .innerJoin(agentTable, eq(agentTable.id, agentPullRequest.agentId))
        .where(
          and(
            namesDeliveredRepository(agentPullRequest.repository, repository),
            inArray(agentPullRequest.headBranch, [...branches]),
            sql`${agentPullRequest.pullRequest} ->> 'headSha' = ${sha}`,
            AGENT_OWNED,
            unarchivedWhere(unarchivedOnly),
          ),
        )
        .orderBy(desc(agentTable.createdAt), asc(agentTable.id))
        .limit(limit),
    ),
});

const findAgentsOnPullRequest = findRows({
  Request: OnPullRequestSchema,
  decode: AGENT_ROW_DECODERS,
  execute: ({ repository, number, limit, unarchivedOnly }) =>
    Database.use((db) =>
      db
        .select(ON_LINKED_COLUMNS)
        .from(agentPullRequest)
        .innerJoin(agentTable, eq(agentTable.id, agentPullRequest.agentId))
        .where(
          and(
            namesDeliveredRepository(agentPullRequest.repository, repository),
            eq(agentPullRequest.number, number),
            AGENT_OWNED,
            unarchivedWhere(unarchivedOnly),
          ),
        )
        .orderBy(desc(agentTable.createdAt), asc(agentTable.id))
        .limit(limit),
    ),
});

const AnyOnBranchesSchema = Schema.Struct({
  repository: Schema.String,
  branches: Schema.Array(Schema.String),
  unarchivedOnly: Schema.Boolean,
});

const AnyOnPullRequestSchema = Schema.Struct({
  repository: Schema.String,
  number: Schema.Number,
  unarchivedOnly: Schema.Boolean,
});

const AnyOnHeadSchema = Schema.Struct({
  repository: Schema.String,
  branches: Schema.Array(Schema.String),
  sha: Schema.String,
  unarchivedOnly: Schema.Boolean,
  failingOnly: Schema.Boolean,
});

const findAnyAgentOnBranches = SqlSchema.findOneOption({
  Request: AnyOnBranchesSchema,
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ repository, branches, unarchivedOnly }) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentRepository)
        .innerJoin(agentTable, eq(agentTable.id, agentRepository.agentId))
        .where(
          and(
            namesDeliveredRepository(agentRepository.repository, repository),
            inArray(agentRepository.headBranch, [...branches]),
            unarchivedWhere(unarchivedOnly),
          ),
        )
        .limit(1)
        .unionAll(
          db
            .select({ id: agentTable.id })
            .from(agentPullRequest)
            .innerJoin(agentTable, eq(agentTable.id, agentPullRequest.agentId))
            .where(
              and(
                namesDeliveredRepository(agentPullRequest.repository, repository),
                inArray(agentPullRequest.headBranch, [...branches]),
                unarchivedWhere(unarchivedOnly),
              ),
            )
            .limit(1),
        )
        .limit(1),
    ),
});

const findAnyAgentOnHead = SqlSchema.findOneOption({
  Request: AnyOnHeadSchema,
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ repository, branches, sha, unarchivedOnly, failingOnly }) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentPullRequest)
        .innerJoin(agentTable, eq(agentTable.id, agentPullRequest.agentId))
        .where(
          and(
            namesDeliveredRepository(agentPullRequest.repository, repository),
            inArray(agentPullRequest.headBranch, [...branches]),
            sql`${agentPullRequest.pullRequest} ->> 'headSha' = ${sha}`,
            unarchivedWhere(unarchivedOnly),
            failingOnly
              ? sql`${agentPullRequest.pullRequest} ->> 'checks' = ${CHECK_SUMMARY.FAILING}`
              : undefined,
          ),
        )
        .limit(1),
    ),
});

const findAnyAgentOnPullRequest = SqlSchema.findOneOption({
  Request: AnyOnPullRequestSchema,
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ repository, number, unarchivedOnly }) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentPullRequest)
        .innerJoin(agentTable, eq(agentTable.id, agentPullRequest.agentId))
        .where(
          and(
            namesDeliveredRepository(agentPullRequest.repository, repository),
            eq(agentPullRequest.number, number),
            unarchivedWhere(unarchivedOnly),
          ),
        )
        .limit(1),
    ),
});

const findAgent = findRowOption({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String }),
  decode: AGENT_ROW_DECODERS,
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db.select(AGENT_COLUMNS).from(agentTable).where(reachableAgent(userId, agentId)).limit(1),
    ),
});

const findReachedAgent = findRowOption({
  Request: ReachedAgentKeySchema,
  decode: AGENT_ROW_DECODERS,
  execute: ({ db, agentId }) => db.selectAgents(AGENT_COLUMNS, ownedAgent(agentId)).limit(1),
});

const findShownAgent = findRowOption({
  Request: ReachedAgentKeySchema,
  decode: SHOWN_AGENT_ROW_DECODERS,
  execute: ({ db, agentId }) => db.selectAgents(AGENT_COLUMNS, eq(agentTable.id, agentId)).limit(1),
});

const findVisibleAgent = findRowOption({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String }),
  decode: AGENT_ROW_DECODERS,
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .select(AGENT_COLUMNS)
        .from(agentTable)
        .where(and(ownedAgent(agentId), agentVisibleTo(userId)))
        .limit(1),
    ),
});

const findRunningOnDevices = SqlSchema.findAll({
  Request: Schema.Struct({
    readerId: Schema.String,
    organizationId: Schema.String,
    deviceIds: Schema.Array(Schema.String),
    perDevice: Schema.Number,
  }),
  Result: Schema.Struct({
    deviceId: Schema.String,
    id: Schema.String,
    name: Schema.String,
    taskId: Schema.NullOr(Schema.String),
    count: Schema.Number,
  }),
  execute: ({ readerId, organizationId, deviceIds, perDevice }) =>
    Database.use((db) => {
      const ranked = db
        .select({
          deviceId: sql<string>`${agentTable.deviceId}`.as("device_id"),
          id: agentTable.id,
          name: AGENT_SHOWN_NAME.as("name"),
          taskId: agentTable.taskId,
          createdAt: agentTable.createdAt,
          rank: sql<number>`row_number() over (partition by ${agentTable.deviceId} order by ${agentTable.createdAt}, ${agentTable.id})`.as(
            "rank",
          ),
          count: sql<number>`(count(*) over (partition by ${agentTable.deviceId}))::int`.as(
            "count",
          ),
        })
        .from(agentTable)
        .where(
          and(
            inArray(agentTable.deviceId, [...deviceIds]),
            eq(agentTable.organizationId, organizationId),
            isNull(agentTable.archivedAt),
            agentVisibleTo(readerId),
            exists(
              db
                .select({ one: sql`1` })
                .from(turns)
                .where(
                  and(
                    eq(turns.conversationId, agentTable.conversationId),
                    inArray(turns.status, [...TURN_UNFINISHED]),
                  ),
                ),
            ),
          ),
        )
        .as("ranked");

      return db
        .select({
          deviceId: ranked.deviceId,
          id: ranked.id,
          name: ranked.name,
          taskId: ranked.taskId,
          count: ranked.count,
        })
        .from(ranked)
        .where(lte(ranked.rank, perDevice))
        .orderBy(asc(ranked.createdAt), asc(ranked.id));
    }),
});

export interface RunningOnDevice {
  readonly agents: readonly {
    readonly id: string;
    readonly name: string;
    readonly taskId: string | null;
  }[];
  readonly count: number;
}

export function runningAgentsOnDevices(
  readerId: string,
  organizationId: string,
  deviceIds: readonly string[],
  perDevice: number,
): AgentStoreEffect<ReadonlyMap<string, RunningOnDevice>> {
  if (deviceIds.length === 0) return Effect.succeed(new Map());

  return Effect.map(
    findRunningOnDevices({ readerId, organizationId, deviceIds, perDevice }),
    (rows) => {
      const byDevice = new Map<string, RunningOnDevice>();

      for (const { deviceId, count, ...agent } of rows) {
        byDevice.set(deviceId, {
          agents: [...(byDevice.get(deviceId)?.agents ?? []), agent],
          count,
        });
      }

      return byDevice;
    },
  );
}

const findAgentStarter = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ userId: Schema.String }),
  execute: (agentId) =>
    Database.use((db) =>
      db.select({ userId: agentTable.userId }).from(agentTable).where(ownedAgent(agentId)).limit(1),
    ),
});

const findStandingStarter = findRowOption({
  Request: Schema.Struct({ starterId: Schema.String, organizationId: Schema.String }),
  decode: AGENT_ROW_DECODERS,
  execute: ({ starterId, organizationId }) =>
    Database.use((db) =>
      db
        .select(AGENT_COLUMNS)
        .from(agentTable)
        .where(
          and(
            ownedAgent(starterId),
            eq(agentTable.organizationId, organizationId),
            isNull(agentTable.archivedAt),
          ),
        )
        .limit(1),
    ),
});

const findMessageableAgent = findRowOption({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String }),
  decode: AGENT_ROW_DECODERS,
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .select(AGENT_COLUMNS)
        .from(agentTable)
        .where(and(ownedAgent(agentId), agentVisibleTo(userId)))
        .limit(1),
    ),
});

const findVisibleAgentsByIdPrefix = findRows({
  Request: Schema.Struct({
    userId: Schema.String,
    organizationId: Schema.String,
    prefix: Schema.String,
    limit: Schema.Number,
  }),
  decode: AGENT_ROW_DECODERS,
  execute: ({ userId, organizationId, prefix, limit }) =>
    Database.use((db) =>
      db
        .select(AGENT_COLUMNS)
        .from(agentTable)
        .where(
          and(
            eq(agentTable.organizationId, organizationId),
            sql`${agentTable.id}::text like ${`${prefix}%`}`,
            AGENT_OWNED,
            agentVisibleTo(userId),
          ),
        )
        .orderBy(desc(agentTable.createdAt), desc(agentTable.id))
        .limit(limit),
    ),
});

const AGENT_HEADER_COLUMNS = {
  id: agentTable.id,
  userId: agentTable.userId,
  organizationId: agentTable.organizationId,
  taskId: agentTable.taskId,
  repository: PRIMARY_REPOSITORY,
  title: agentTable.title,
  archivedAt: agentTable.archivedAt,
  machine: agentTable.machine,
  sandboxProvider: agentTable.sandboxProvider,
} as const;

const AGENT_HEADER_ROW_DECODERS = {
  userId: Schema.String,
  sandboxProvider: StoredSandboxProviderSchema,
};

const findAgentHeaderOfConversation = findRowOption({
  Request: Schema.Struct({ userId: Schema.String, conversationId: Schema.String }),
  decode: AGENT_HEADER_ROW_DECODERS,
  execute: ({ userId, conversationId }) =>
    Database.use((db) =>
      db
        .select(AGENT_HEADER_COLUMNS)
        .from(agentTable)
        .where(
          and(eq(agentTable.conversationId, conversationId), AGENT_OWNED, agentReachableBy(userId)),
        ),
    ),
});

const findAgentOfConversation = findRowOption({
  Request: Schema.Struct({ userId: Schema.String, conversationId: Schema.String }),
  decode: AGENT_ROW_DECODERS,
  execute: ({ userId, conversationId }) =>
    Database.use((db) =>
      db
        .select(AGENT_COLUMNS)
        .from(agentTable)
        .where(
          and(eq(agentTable.conversationId, conversationId), AGENT_OWNED, agentReachableBy(userId)),
        )
        .limit(1),
    ),
});

const findAgentBriefSizeOfConversation = (db: ScopedDatabase) =>
  findRowOption({
    Request: Schema.String,
    decode: AGENT_ROW_DECODERS,
    execute: (conversationId) =>
      db
        .selectAgents(
          AGENT_BRIEF_SIZE_COLUMNS,
          and(eq(agentTable.conversationId, conversationId), AGENT_OWNED),
        )
        .limit(1),
  });

const deleteAgentRow = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String }),
  Result: Schema.Struct({ conversationId: Schema.String }),
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .delete(agentTable)
        .where(reachableAgent(userId, agentId))
        .returning({ conversationId: agentTable.conversationId }),
    ),
});

const deleteReachedAgentRow = SqlSchema.findAll({
  Request: ReachedAgentKeySchema,
  Result: Schema.Struct({ conversationId: Schema.String, txid: Schema.String }),
  execute: ({ db, agentId }) =>
    db
      .deleteAgents(eq(agentTable.id, agentId))
      .returning({ conversationId: agentTable.conversationId, txid: CURRENT_TXID }),
});

export function createAgent(
  userId: string,
  started: NewAgent & { readonly id?: undefined },
): Effect.Effect<Option.Option<AgentStarted>, StoreFailure, DatabaseServices>;
export function createAgent(
  userId: string,
  started: NewAgent,
): Effect.Effect<Option.Option<AgentStarted>, StoreFailure | AgentIdTaken, DatabaseServices>;
export function createAgent(
  userId: string,
  started: NewAgent,
): Effect.Effect<Option.Option<AgentStarted>, StoreFailure | AgentIdTaken, DatabaseServices> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const reached =
          started.taskId === null
            ? (yield* isWorkspaceMember(userId, started.workspaceId))
              ? Option.some({ organizationId: started.workspaceId })
              : Option.none()
            : yield* lockReachableTask({ userId, taskId: started.taskId });

        if (Option.isNone(reached)) return Option.none();

        const existing = yield* findAgentByKey({
          userId,
          idempotencyKey: started.idempotencyKey,
        });

        if (Option.isSome(existing)) {
          return Option.some({ agent: existing.value, created: false });
        }

        const held =
          started.id === undefined ? Option.none() : yield* findAgentHoldingId(started.id);

        const organizationId = reached.value.organizationId;

        if (Option.isSome(held)) {
          if (!startedAgain(held.value, userId, organizationId, started)) {
            return yield* new AgentIdTaken();
          }

          return Option.some({ agent: held.value, created: false });
        }

        const memberIds = (started.privateTo ?? []).filter((memberId) => memberId !== userId);

        for (const memberId of memberIds) {
          if (!(yield* isWorkspaceMember(memberId, organizationId))) return Option.none();
        }

        const now = yield* DateTime.nowAsDate;

        const conversation = yield* insertAgentConversation({
          userId,
          runtime: started.runtime,
          now,
        }).pipe(Effect.catchTag("NoSuchElementError", (missing) => Effect.die(missing)));

        const isPrivate =
          started.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF || started.privateTo !== undefined;

        const { txid, ...row } = yield* insertAgent({
          ...(started.id === undefined ? undefined : { id: started.id }),
          userId,
          conversationId: conversation.id,
          taskId: started.taskId,
          organizationId,
          automationId: started.automationId ?? null,
          automationOrigin: started.automationOrigin ?? null,
          automationRunId: started.automationRunId ?? null,
          startedFrom: started.startedFrom ?? null,
          source: started.source ?? null,
          startedByAgentId: yield* starterOf(userId, organizationId, started.startedByAgentId),
          fromMessage: started.fromMessage ?? null,
          title: started.title ?? null,
          personalName:
            started.kind === AGENT_KIND.MANAGER ? storedPersonalName(started.personalName) : null,
          idempotencyKey: started.idempotencyKey,
          model: started.model,
          effort: started.effort,
          contextWindow: started.contextWindow ?? CONTEXT_WINDOW.LONG,
          descriptionSnapshot: started.descriptionSnapshot,
          prompt: started.prompt,
          repository: started.repository,
          startBranch: started.startBranch ?? null,
          cwd: started.cwd ?? null,
          disabledServers: storedServers(started.disabledServers ?? []),
          mentionedServers: storedServers(started.mentionedServers ?? []),
          githubAccess: started.githubAccess ?? GITHUB_ACCESS.APP,
          payer: started.payer ?? null,
          kind: started.kind ?? AGENT_KIND.CODER,
          machine: started.machine ?? AGENT_MACHINE.VERCEL,
          deviceId: started.deviceId ?? null,
          sandboxProvider: started.sandboxProvider ?? null,
          permissionMode: started.permissionMode ?? AGENT_PERMISSION_MODE.FULL_ACCESS,
          managerRole: started.managerRole ?? null,
          managerTemplate:
            (started.kind === AGENT_KIND.MANAGER ? started.managerTemplate : undefined) ?? null,
          instructions:
            (started.kind === AGENT_KIND.MANAGER ? started.instructions : undefined) ?? null,
          now,
        }).pipe(Effect.catchTag("NoSuchElementError", (missing) => Effect.die(missing)));

        if (isPrivate) {
          yield* insertManagerMembers({ agentId: row.id, ownerId: userId, memberIds, now });
        } else if (row.kind === AGENT_KIND.MANAGER) {
          yield* openToEveryone(row.id);
        }

        if (row.kind === AGENT_KIND.MANAGER) {
          yield* pickManagerFace(row.id, organizationId, started.face);
        }

        const extras = started.extraRepositories ?? [];

        if (extras.length > 0) {
          yield* insertAgentRepositories({
            agentId: row.id,
            repositories: extras.map((extra) => ({
              repository: extra.repository,
              baseBranch: extra.baseBranch ?? null,
            })),
          });
        }

        const agent = Option.getOrThrow(yield* findAgentHoldingId(row.id));

        return Option.some({ agent, created: true, txid });
      }),
    ),
  );
}

export function discardAgent(userId: string, agentId: string): AgentStoreEffect<boolean> {
  return deletingAttachments(
    Effect.gen(function* () {
      const [deleted] = yield* deletingCommentThreads(
        threadsInAgentInbox({ id: agentId }),
        deletingInboxItems(eq(inboxItem.agentId, agentId), deleteAgentRow({ userId, agentId })),
      );

      if (deleted === undefined) return false;
      yield* deleteSectionEntries({ agentIds: [agentId] });
      yield* deleteFollowers({ agentIds: [agentId] });
      yield* deletePinsOn(USER_PIN_TARGET.AGENT, [agentId]);
      yield* deleteReadStateForAgents([agentId]);
      yield* deleteConversations([deleted.conversationId]);

      return true;
    }),
  );
}

export interface AgentDeleteGuard<R> {
  readonly standsStopped: (agent: Agent) => Effect.Effect<boolean, StoreFailure, R>;
  readonly beforeDelete: (
    conversationIds: readonly string[],
  ) => Effect.Effect<void, StoreFailure, R>;
}

export function deleteAgent<R = never>(
  db: MemberDatabase,
  agentId: string,
  guard: AgentDeleteGuard<R>,
): Effect.Effect<
  Option.Option<{ readonly txid: string }>,
  StoreFailure | TaskAgentUnstopped,
  DatabaseServices | R
> {
  return transactionArmingDueChecks(
    Effect.gen(function* () {
      const found = yield* findReachedAgent({ db, agentId });

      if (Option.isNone(found)) return Option.none();

      const locked = yield* lockAgentConversation({
        conversationId: found.value.conversationId,
      });

      if (Option.isNone(locked)) return Option.none();
      const agent = yield* findReachedAgent({ db, agentId });

      if (Option.isNone(agent)) return Option.none();

      if (!(yield* guard.standsStopped(agent.value))) return yield* new TaskAgentUnstopped();
      yield* guard.beforeDelete([agent.value.conversationId]);

      const [deleted] = yield* deletingAttachments(
        deletingCommentThreads(
          threadsInConversations([agent.value.conversationId]),
          deletingInboxItems(
            eq(inboxItem.agentId, agentId),
            deleteReachedAgentRow({ db, agentId }),
          ),
        ),
      );

      if (deleted === undefined) return Option.none();
      yield* deleteSectionEntries({ agentIds: [agentId] });
      yield* deleteFollowers({ agentIds: [agentId] });
      yield* deletePinsOn(USER_PIN_TARGET.AGENT, [agentId]);
      yield* deleteReadStateForAgents([agentId]);
      yield* deleteConversations([deleted.conversationId]);

      return Option.some({ txid: deleted.txid });
    }),
  );
}

export function listAgents(
  userId: string,
  taskId: string,
  options: { readonly includeArchived?: boolean } = {},
): AgentStoreEffect<readonly Agent[]> {
  return findAgentsOfTask({ userId, taskId, includeArchived: options.includeArchived ?? false });
}

export function listAgentLines(
  db: MemberDatabase,
  taskId: string,
  options: { readonly includeArchived?: boolean } = {},
): AgentStoreEffect<readonly AgentLine[]> {
  return findAgentLinesOfTask({
    db,
    taskId,
    includeArchived: options.includeArchived ?? false,
  });
}

type AgentAround = typeof AgentAroundSchema.Type;

export interface NewestTurnAsked {
  readonly statuses: readonly TurnStatus[];
  readonly none: boolean;
}

interface WorkspaceAgentsAsked {
  readonly repository?: string;
  readonly taskId?: string;
  readonly words?: string;
  readonly archived?: ArchivedAgents;
  readonly startedBy?: string;
  readonly manager?: boolean;
  readonly automation?: boolean;
  readonly automationId?: string;
  readonly taskStatus?: TaskStatus;
  readonly newestTurn?: NewestTurnAsked;
  readonly pullRequest?: { readonly repository: string; readonly number: number };
  readonly except?: string;
  readonly around?: AgentAround;
  readonly offset?: number;
  readonly limit: number;
}

function workspaceRequest(organizationId: string, options: WorkspaceAgentsAsked) {
  return {
    organizationId,
    repository: options.repository ?? null,
    taskId: options.taskId ?? null,
    words: options.words ?? null,
    archived: options.archived ?? ARCHIVED_AGENTS.EXCLUDE,
    startedBy: options.startedBy ?? null,
    manager: options.manager ?? null,
    automation: options.automation ?? null,
    automationId: options.automationId ?? null,
    taskStatus: options.taskStatus ?? null,
    newestTurn: options.newestTurn ?? null,
    pullRequest: options.pullRequest ?? null,
    except: options.except ?? null,
    around: options.around ?? null,
    offset: options.offset ?? 0,
    limit: options.limit,
  };
}

export function listWorkspaceAgents(
  userId: string,
  organizationId: string,
  options: WorkspaceAgentsAsked,
): AgentStoreEffect<readonly Agent[]> {
  return findAgentsOfWorkspace({ userId, ...workspaceRequest(organizationId, options) });
}

export function listAgentsOfDeletedWorkspace(
  organizationId: string,
  page: { readonly offset: number; readonly limit: number },
): AgentStoreEffect<readonly Agent[]> {
  return findAgentsOfDeletedWorkspace({ organizationId, ...page });
}

export function listAgentsOfLeaver(
  organizationId: string,
  userId: string,
): AgentStoreEffect<readonly Agent[]> {
  return findAgentsOfLeaver({ organizationId, userId });
}

export function listWorkspaceAgentLines(
  db: MemberDatabase,
  organizationId: string,
  options: WorkspaceAgentsAsked,
): AgentStoreEffect<readonly AgentLine[]> {
  return findAgentLinesOfWorkspace({ db, ...workspaceRequest(organizationId, options) });
}

const findManagerInstructions = SqlSchema.findAll({
  Request: Schema.Struct({ db: MemberDatabaseSchema, agentIds: Schema.Array(Schema.String) }),
  Result: Schema.Struct({
    id: Schema.String,
    instructions: Schema.NullOr(Schema.String),
    managerRole: Schema.NullOr(Schema.Literals(Object.values(MANAGER_ROLE))),
    managerTemplate: Schema.NullOr(Schema.Literals(MANAGER_TEMPLATES)),
  }),
  execute: ({ db, agentIds }) =>
    db.selectAgents(
      {
        id: agentTable.id,
        instructions: agentTable.instructions,
        managerRole: agentTable.managerRole,
        managerTemplate: agentTable.managerTemplate,
      },
      and(inArray(agentTable.id, [...agentIds]), eq(agentTable.kind, AGENT_KIND.MANAGER)),
    ),
});

export interface ManagerInstructionsRead {
  readonly instructions: string | null;
  readonly managerRole: ManagerRole | null;
  readonly managerTemplate: ManagerTemplate | null;
}

export function managerInstructionsOf(
  db: MemberDatabase,
  agentIds: readonly string[],
): AgentStoreEffect<ReadonlyMap<string, ManagerInstructionsRead>> {
  const ids = [...new Set(agentIds)];

  if (ids.length === 0) return Effect.succeed(new Map());

  return Effect.map(
    findManagerInstructions({ db, agentIds: ids }),
    (rows) => new Map(rows.map(({ id, ...read }) => [id, read])),
  );
}

export interface AgentTaskName {
  readonly name: string;
}

const findTaskNames = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, taskIds: Schema.Array(Schema.String) }),
  Result: Schema.Struct({ id: Schema.String, name: Schema.String }),
  execute: ({ userId, taskIds }) =>
    Database.use((db) =>
      db
        .select({ id: task.id, name: task.name })
        .from(task)
        .where(and(inArray(task.id, [...taskIds]), taskReachableBy(userId))),
    ),
});

export function taskNamesOf(
  userId: string,
  taskIds: readonly string[],
): AgentStoreEffect<ReadonlyMap<string, AgentTaskName>> {
  const ids = [...new Set(taskIds)];

  if (ids.length === 0) return Effect.succeed(new Map());

  return Effect.map(
    findTaskNames({ userId, taskIds: ids }),
    (rows) => new Map(rows.map((row) => [row.id, { name: row.name }])),
  );
}

export interface PublishedAgent {
  readonly agent: Agent;
  readonly published: AgentPullRequest | null;
  readonly pullRequests: readonly AgentPullRequest[];
}

export function listPublishedAgentsById(
  userId: string,
  agentIds: readonly string[],
): AgentStoreEffect<readonly PublishedAgent[]> {
  if (agentIds.length === 0) return Effect.succeed([]);

  return Effect.map(findPublishedAgentsById({ userId, agentIds }), (rows) =>
    rows.map(({ published, pullRequests, ...agent }) => ({ agent, published, pullRequests })),
  );
}

const CONTINUATIONS_PER_AGENT = 20;

export interface AgentStartedFromIt {
  readonly agentId: string;
  readonly title: string | null;
  readonly messageId?: string;
}

export function continuationsOf(
  db: MemberDatabase,
  agentIds: readonly string[],
): AgentStoreEffect<ReadonlyMap<string, readonly AgentStartedFromIt[]>> {
  if (agentIds.length === 0) return Effect.succeed(new Map());
  const perSource = CONTINUATIONS_PER_AGENT;

  return Effect.map(findStartedFrom({ db, agentIds, perSource }), (rows) => {
    const bySource = new Map<string, AgentStartedFromIt[]>();

    for (const { id, title, startedFrom } of rows) {
      if (startedFrom === null) continue;
      const each = bySource.get(startedFrom.agentId) ?? [];
      each.push(
        startedFrom.messageId === undefined
          ? { agentId: id, title }
          : { agentId: id, title, messageId: startedFrom.messageId },
      );
      bySource.set(startedFrom.agentId, each);
    }

    return bySource;
  });
}

export function newlyMerged(
  kept: StoredPullRequest | null,
  published: StoredPullRequest | null,
): boolean {
  if (published?.state !== PULL_REQUEST_STATE.MERGED) return false;

  return kept?.number !== published.number || kept.state !== PULL_REQUEST_STATE.MERGED;
}

export function recordAgentPublishedRead(
  userId: string,
  agentId: string,
  read: StoredPublishedRead,
): AgentStoreEffect<void> {
  return updateAgentPublishedRead({ userId, agentId, publishedRead: read });
}

export function forgetAgentPublishedRead(userId: string, agentId: string): AgentStoreEffect<void> {
  return updateAgentPublishedReadForgotten({ userId, agentId });
}

export function taskHasMergedPullRequest(
  userId: string,
  taskId: string,
): AgentStoreEffect<boolean> {
  return Effect.map(findMergedAgentOfTask({ userId, taskId }), Option.isSome);
}

export function readAgentPublished(
  userId: string,
  agentId: string,
): AgentStoreEffect<StoredPullRequest | null> {
  return Effect.map(findAgentPublished({ userId, agentId }), (row) =>
    Option.isSome(row) ? row.value.published : null,
  );
}

export interface KeptPublished {
  readonly published: StoredPullRequest | null;
  readonly read: StoredPublishedRead;
}

export function readAgentKeptPublished(
  userId: string,
  agentId: string,
): AgentStoreEffect<KeptPublished | null> {
  return Effect.map(findAgentPublished({ userId, agentId }), (row) =>
    Option.isSome(row) && row.value.publishedRead !== null
      ? { published: row.value.published, read: row.value.publishedRead }
      : null,
  );
}

interface AgentFoundOn {
  readonly repository: string;
  readonly branch: string | null;
  readonly extra: boolean;
}

export interface OwnedAgent {
  readonly userId: string;
  readonly agent: Agent;
  readonly on: AgentFoundOn;
}

type FoundAgent = RowOf<typeof findAgentsOnBranches>;

function ownedNewestFirst(found: readonly FoundAgent[], limit: number): readonly OwnedAgent[] {
  const once = found.filter(
    (each, at) =>
      found.findIndex(
        (other) =>
          other.id === each.id &&
          other.onRepository.toLowerCase() === each.onRepository.toLowerCase(),
      ) === at,
  );

  const sorted = once.toSorted(
    (a, b) =>
      b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );

  return sorted.slice(0, limit).map(({ onRepository, onBranch, onExtra, ...agent }) => ({
    userId: agent.userId,
    agent,
    on: { repository: onRepository, branch: onBranch, extra: onExtra },
  }));
}

export function listAgentsOnBranches(
  repository: string,
  branches: readonly string[],
  limit: number,
  options: { readonly unarchivedOnly?: boolean } = {},
): AgentStoreEffect<readonly OwnedAgent[]> {
  if (branches.length === 0) return Effect.succeed([]);
  const request = { repository, branches, limit, unarchivedOnly: options.unarchivedOnly ?? false };

  return Effect.map(
    Effect.all([findAgentsOnBranches(request), findAgentsOnLinkedBranches(request)]),
    ([working, linked]) => ownedNewestFirst([...working, ...linked], limit),
  );
}

export function listAgentsOnPullRequest(
  repository: string,
  number: number,
  limit: number,
  options: { readonly unarchivedOnly?: boolean } = {},
): AgentStoreEffect<readonly OwnedAgent[]> {
  const request = { repository, number, limit, unarchivedOnly: options.unarchivedOnly ?? false };

  return Effect.map(findAgentsOnPullRequest(request), (linked) => ownedNewestFirst(linked, limit));
}

export function listAgentsOnHead(
  repository: string,
  branches: readonly string[],
  sha: string,
  limit: number,
  options: { readonly unarchivedOnly?: boolean } = {},
): AgentStoreEffect<readonly OwnedAgent[]> {
  if (branches.length === 0) return Effect.succeed([]);
  const unarchivedOnly = options.unarchivedOnly ?? false;

  return Effect.map(
    findAgentsOnHead({ repository, branches, sha, limit, unarchivedOnly }),
    (linked) => ownedNewestFirst(linked, limit),
  );
}

export function hasAgentOnBranches(
  repository: string,
  branches: readonly string[],
  options: { readonly unarchivedOnly?: boolean } = {},
): AgentStoreEffect<boolean> {
  if (branches.length === 0) return Effect.succeed(false);

  return Effect.map(
    findAnyAgentOnBranches({
      repository,
      branches,
      unarchivedOnly: options.unarchivedOnly ?? false,
    }),
    Option.isSome,
  );
}

export function hasAgentOnPullRequest(
  repository: string,
  number: number,
  options: { readonly unarchivedOnly?: boolean } = {},
): AgentStoreEffect<boolean> {
  return Effect.map(
    findAnyAgentOnPullRequest({
      repository,
      number,
      unarchivedOnly: options.unarchivedOnly ?? false,
    }),
    Option.isSome,
  );
}

export function hasAgentOnHead(
  repository: string,
  branches: readonly string[],
  sha: string,
  options: { readonly unarchivedOnly?: boolean; readonly failingOnly?: boolean } = {},
): AgentStoreEffect<boolean> {
  if (branches.length === 0) return Effect.succeed(false);

  return Effect.map(
    findAnyAgentOnHead({
      repository,
      branches,
      sha,
      unarchivedOnly: options.unarchivedOnly ?? false,
      failingOnly: options.failingOnly ?? false,
    }),
    Option.isSome,
  );
}

export function readChosenIdHolder(id: string): AgentStoreEffect<Option.Option<Agent>> {
  return findAgentHoldingId(id);
}

export function readAgentByKey(
  userId: string,
  idempotencyKey: string,
): AgentStoreEffect<Option.Option<Agent>> {
  return findAgentByKey({ userId, idempotencyKey });
}

export function readNewestAgentPlace(
  userId: string,
  taskId: string,
): AgentStoreEffect<Option.Option<RowOf<typeof findNewestAgentPlace>>> {
  return findNewestAgentPlace({ userId, taskId });
}

export function readAgent(userId: string, agentId: string): AgentStoreEffect<Option.Option<Agent>> {
  return findAgent({ userId, agentId });
}

export function readShownAgent(
  db: MemberDatabase,
  id: string,
): AgentStoreEffect<Option.Option<ShownAgent>> {
  return findShownAgent({ db, agentId: id });
}

export function readReachedAgent(
  db: MemberDatabase,
  id: string,
): AgentStoreEffect<Option.Option<Agent>> {
  return findReachedAgent({ db, agentId: id });
}

export function readVisibleAgent(
  userId: string,
  agentId: string,
): AgentStoreEffect<Option.Option<Agent>> {
  return findVisibleAgent({ userId, agentId });
}

export function readAgentStarter(agentId: string): AgentStoreEffect<Option.Option<string>> {
  return Effect.map(
    findAgentStarter(agentId),
    Option.map((row) => row.userId),
  );
}

export function readStandingStarter(
  started: Pick<Agent, "id" | "startedByAgentId" | "organizationId">,
): AgentStoreEffect<Option.Option<Agent>> {
  const starterId = started.startedByAgentId;

  if (starterId === null) return Effect.succeed(Option.none());

  return Effect.gen(function* () {
    const starter = yield* findStandingStarter({
      starterId,
      organizationId: started.organizationId,
    });

    if (Option.isNone(starter)) return starter;
    const seen = yield* findVisibleAgent({ userId: starter.value.userId, agentId: started.id });

    return Option.isSome(seen) ? starter : Option.none<Agent>();
  });
}

export function readMessageableAgent(
  userId: string,
  agentId: string,
): AgentStoreEffect<Option.Option<Agent>> {
  return findMessageableAgent({ userId, agentId });
}

export function listVisibleAgentsByIdPrefix(
  userId: string,
  organizationId: string,
  prefix: string,
  limit: number,
): AgentStoreEffect<readonly Agent[]> {
  return findVisibleAgentsByIdPrefix({ userId, organizationId, prefix, limit });
}

function choiceColumns({ model, effort, contextWindow = CONTEXT_WINDOW.LONG }: ModelChoice) {
  return { model, effort, contextWindow };
}

export function recordAgentFallback(input: {
  readonly db: MemberDatabase;
  readonly agentId: string;
  readonly model: string;
  readonly fallbackModel: string | null;
}): AgentStoreEffect<void> {
  return updateAgentFallback(input);
}

export function updateAgentChoice(
  userId: string,
  agentId: string,
  choice: ModelChoice,
): AgentStoreEffect<Option.Option<Agent>> {
  return updateOwnersAgentChoice({ userId, agentId, ...choiceColumns(choice) });
}

export function updateAgentChoiceCommitted(
  db: MemberDatabase,
  agentId: string,
  choice: ModelChoice,
): AgentStoreEffect<Option.Option<AgentCommitted>> {
  return Effect.map(
    updateAgentChoiceRow({ db, agentId, ...choiceColumns(choice) }),
    Option.map(({ txid, ...agent }) => ({ agent, txid })),
  );
}

export function updateAgentServersCommitted(
  db: MemberDatabase,
  agentId: string,
  disabledServers: readonly string[],
): AgentStoreEffect<Option.Option<AgentCommitted>> {
  return Effect.map(
    updateAgentServersRow({ db, agentId, disabledServers: storedServers(disabledServers) }),
    Option.map(({ txid, ...agent }) => ({ agent, txid })),
  );
}

export function updateAgentPermissionModeCommitted(
  db: MemberDatabase,
  agentId: string,
  permissionMode: AgentPermissionMode,
): AgentStoreEffect<Option.Option<AgentCommitted>> {
  return Effect.map(
    updateAgentPermissionModeRow({ db, agentId, permissionMode }),
    Option.map(({ txid, ...agent }) => ({ agent, txid })),
  );
}

export function updateManagerFaceCommitted(
  db: MemberDatabase,
  agentId: string,
  face: ManagerFace,
): AgentStoreEffect<Option.Option<AgentCommitted>> {
  return Effect.map(
    updateManagerFaceRow({ db, agentId, face }),
    Option.map(({ txid, ...agent }) => ({ agent, txid })),
  );
}

export interface ManagerPhotoFile {
  readonly db: MemberDatabase;
  readonly agentId: string;
  readonly contentType: InboxImageType;
  readonly stored: StoredAttachment;
  readonly width: number;
  readonly height: number;
}

const deleteBackgroundFiles = (agentId: string) =>
  Database.use((db) => db.delete(attachment).where(eq(attachment.backgroundManagerId, agentId)));

const insertBackgroundFile = (photo: ManagerPhotoFile, now: Date) =>
  Database.use((db) =>
    db.insert(attachment).values({
      ...storedAttachmentColumns(photo.stored),
      backgroundManagerId: photo.agentId,
      userId: photo.db.userId,
      contentType: photo.contentType,
      width: photo.width,
      height: photo.height,
      createdAt: now,
    }),
  );

export function updateManagerBackgroundCommitted(
  write: typeof ManagerBackgroundWriteSchema.Type,
): AgentStoreEffect<Option.Option<AgentCommitted>> {
  return deletingAttachments(
    Effect.gen(function* () {
      const written = yield* updateManagerBackgroundRow(write);

      if (Option.isNone(written)) return Option.none();
      yield* deleteBackgroundFiles(write.agentId);
      const { txid, ...agent } = written.value;

      return Option.some({ agent, txid });
    }),
  );
}

export function keepManagerPhotoBackground(
  photo: ManagerPhotoFile,
): AgentStoreEffect<Option.Option<ManagerPhotoBackground>> {
  const background: ManagerPhotoBackground = {
    kind: MANAGER_BACKGROUND_KIND.PHOTO,
    dark: photo.stored.id,
    light: photo.stored.id,
  };

  return deletingAttachments(
    Effect.gen(function* () {
      const written = yield* updateManagerBackgroundCommitted({
        db: photo.db,
        agentId: photo.agentId,
        background,
      });

      if (Option.isNone(written)) return Option.none();
      yield* insertBackgroundFile(photo, yield* DateTime.nowAsDate);

      return Option.some(background);
    }),
  );
}

const findBackgroundFile = SqlSchema.findOneOption({
  Request: Schema.Struct({ agentId: Schema.String, id: Schema.String }),
  Result: Schema.Struct({
    contentType: conversationMediaTypeSchema,
    ...attachmentBodyFields,
  }),
  execute: ({ agentId, id }) =>
    Database.use((db) =>
      db
        .select({ contentType: attachment.contentType, blobKey: attachment.blobKey })
        .from(attachment)
        .where(and(eq(attachment.backgroundManagerId, agentId), eq(attachment.id, id))),
    ),
});

export function readManagerBackgroundFile(
  manager: Pick<Agent, "id">,
  id: string,
): AgentStoreEffect<Option.Option<ServedPicture>> {
  return Effect.map(
    findBackgroundFile({ agentId: manager.id, id }),
    Option.map(({ contentType, blobKey }) => ({
      contentType,
      body: attachmentBodyOf({ blobKey }),
    })),
  );
}

export function updateManagerPersonalNameCommitted(
  write: typeof ManagerPersonalNameSchema.Type,
): AgentStoreEffect<Option.Option<AgentCommitted>> {
  return Effect.map(
    updateManagerPersonalNameRow({
      ...write,
      personalName: storedPersonalName(write.personalName),
    }),
    Option.map(({ txid, ...agent }) => ({ agent, txid })),
  );
}

export function updateManagerInstructionsCommitted(
  db: MemberDatabase,
  agentId: string,
  instructions: string | null,
): AgentStoreEffect<Option.Option<AgentCommitted>> {
  return Effect.map(
    updateManagerInstructionsRow({ db, agentId, instructions }),
    Option.map(({ txid, ...agent }) => ({ agent, txid })),
  );
}

export function updateManagerCredentialSourceCommitted(
  write: typeof ManagerCredentialSourceSchema.Type,
): AgentStoreEffect<Option.Option<AgentCommitted>> {
  return Effect.map(
    updateManagerCredentialSourceRow(write),
    Option.map(({ txid, ...agent }) => ({ agent, txid })),
  );
}

export function dispatchMentioningServers<E, R>(
  userId: string,
  agentId: string,
  mentioned: readonly string[],
  dispatch: Effect.Effect<boolean, E, R>,
): Effect.Effect<boolean, E | StoreFailure, R | DatabaseServices> {
  if (mentioned.length === 0) return dispatch;

  return Effect.gen(function* () {
    const read = yield* readReachableMentionedServers({ userId, agentId });

    if (Option.isNone(read)) return yield* dispatch;
    const standing = new Set(read.value.mentionedServers);
    const added = [...new Set(mentioned)].filter((name) => !standing.has(name));

    return yield* Effect.acquireUseRelease(
      addMentionedServers({ agentId, names: added }),
      () => dispatch,
      (_, exit) =>
        Exit.isSuccess(exit) && exit.value
          ? Effect.void
          : removeMentionedServers({ agentId, names: added }),
    );
  });
}

export function takeAgentMentionedServers(
  userId: string,
  conversationId: string,
): AgentStoreEffect<readonly string[]> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const locked = yield* lockAgentMentionedServers({ userId, conversationId });

        if (Option.isNone(locked) || locked.value.mentionedServers.length === 0) return [];
        yield* setAgentMentionedServers({ agentId: locked.value.id, mentionedServers: null });

        return locked.value.mentionedServers;
      }),
    ),
  );
}

export function updateAgentBranch(
  userId: string,
  agentId: string,
  branch: string | null,
): AgentStoreEffect<void> {
  return updateAgentBranchRow({ userId, agentId, branch });
}

export function updateAgentTargetDevice(
  db: MemberDatabase,
  agentId: string,
  targetDeviceId: string,
): AgentStoreEffect<void> {
  return updateAgentTargetDeviceRow({ db, agentId, targetDeviceId });
}

export type TurnDescriptionNotes = typeof TurnDescriptionNotesSchema.Type;

export function reserveTurnDescriptionNotes(
  userId: string,
  conversationId: string,
  requested: number,
): AgentStoreEffect<Option.Option<TurnDescriptionNotes>> {
  return reserveTurnNotes({ userId, conversationId, requested });
}

export function settleTurnDescriptionNotes(
  userId: string,
  turnId: string,
  requested: number,
  saved: number,
): AgentStoreEffect<void> {
  return releaseTurnNotes({ userId, turnId, released: requested - saved });
}

export interface AgentCommitted {
  readonly agent: Agent;
  readonly txid?: string;
}

export function renameAgentCommitted(
  db: MemberDatabase,
  agentId: string,
  title: string | null,
): AgentStoreEffect<Option.Option<AgentCommitted>> {
  return Effect.map(
    updateAgentTitle({ db, agentId, title }),
    Option.map(({ txid, ...agent }) => ({ agent, txid })),
  );
}

export interface AgentArchiveCommitted extends AgentCommitted {
  readonly archivedNow: boolean;
}

const lockAgentArchivedAt = SqlSchema.findOneOption({
  Request: ReachedAgentKeySchema,
  Result: Schema.Struct({ archivedAt: Schema.NullOr(InstantColumnSchema) }),
  execute: ({ db, agentId }) =>
    db
      .selectAgents({ archivedAt: agentTable.archivedAt }, eq(agentTable.id, agentId))
      .limit(1)
      .for("update", { of: agentTable }),
});

export function archiveAgentCommitted(
  db: MemberDatabase,
  agentId: string,
  archived: boolean,
  archivedBy: StoredArchive = { by: AGENT_ARCHIVER.MEMBER, userId: db.userId },
): AgentStoreEffect<Option.Option<AgentArchiveCommitted>> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const now = yield* DateTime.nowAsDate;

        const archivedBefore = archived
          ? Option.getOrUndefined(yield* lockAgentArchivedAt({ db, agentId }))?.archivedAt
          : undefined;

        if (archived && archivedBefore !== undefined && archivedBefore !== null) {
          const kept = yield* findReachedAgent({ db, agentId });

          return Option.map(kept, (agent) => ({ agent, archivedNow: false }));
        }

        const written = yield* updateAgentArchived({
          db,
          agentId,
          archivedAt: archived ? now : null,
          archivedBy: archived ? archivedBy : null,
        });

        if (Option.isNone(written)) return Option.none();

        if (archived) yield* settleAgentInboxItems([agentId], now);
        const { txid, ...agent } = written.value;
        yield* writeReceiptKept;

        return Option.some({ agent, txid, archivedNow: archived && archivedBefore === null });
      }),
    ),
  );
}

const lockAgentConversation = SqlSchema.findOneOption({
  Request: Schema.Struct({ conversationId: Schema.String }),
  Result: IdRowSchema,
  execute: ({ conversationId }) =>
    Database.use((db) =>
      db
        .select({ id: conversations.id })
        .from(conversations)
        .where(eq(conversations.id, conversationId))
        .for("update"),
    ),
});

const unarchiveIfStamped = SqlSchema.void({
  Request: Schema.Struct({
    userId: Schema.String,
    agentId: Schema.String,
    archivedAt: Schema.Date,
  }),
  execute: ({ userId, agentId, archivedAt }) =>
    Database.use((db) =>
      db
        .update(agentTable)
        .set({ archivedAt: null, archivedBy: null })
        .where(and(reachableAgent(userId, agentId), eq(agentTable.archivedAt, archivedAt))),
    ),
});

export function unarchiveAgentFrom(
  userId: string,
  agentId: string,
  archivedAt: Date,
): AgentStoreEffect<void> {
  return unarchiveIfStamped({ userId, agentId, archivedAt });
}

export function pinAgentCommitted(
  db: MemberDatabase,
  agentId: string,
  pinned: boolean,
  position?: string,
): AgentStoreEffect<Option.Option<AgentCommitted>> {
  return Effect.gen(function* () {
    const found = yield* findReachedAgent({ db, agentId });

    if (Option.isNone(found)) return Option.none();
    const now = yield* DateTime.nowAsDate;

    const written = yield* writePin(db, USER_PIN_TARGET.AGENT, agentId, { pinned, position, now });

    const txid = Option.getOrUndefined(written)?.txid;

    return Option.some(txid === undefined ? { agent: found.value } : { agent: found.value, txid });
  });
}

const SettledTurnAgentSchema = Schema.Struct({
  kind: Schema.Literals(Object.values(AGENT_KIND)),
  organizationId: Schema.String,
});

const findSettledTurnAgent = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: SettledTurnAgentSchema,
  execute: (turnId) =>
    Database.use((db) =>
      db
        .select({ kind: agentTable.kind, organizationId: agentTable.organizationId })
        .from(turns)
        .innerJoin(agentTable, eq(agentTable.conversationId, turns.conversationId))
        .where(and(eq(turns.id, turnId), inArray(turns.status, [...TURN_TERMINAL]))),
    ),
});

export type SettledTurnAgent = typeof SettledTurnAgentSchema.Type;

export function settledTurnAgent(
  turnId: string,
): AgentStoreEffect<Option.Option<SettledTurnAgent>> {
  return findSettledTurnAgent(turnId);
}

export function archiveUnmovedAgent(
  userId: string,
  agentId: string,
  seenSeq: number,
  archivedBy: StoredArchive,
): AgentStoreEffect<boolean> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const archivedAt = yield* DateTime.nowAsDate;

        const rows = yield* updateUnmovedArchived({
          userId,
          agentId,
          seenSeq,
          archivedAt,
          archivedBy,
        });

        yield* settleAgentInboxItems(
          rows.map(({ id }) => id),
          archivedAt,
        );

        return rows.length > 0;
      }),
    ),
  );
}

export function fillAgentTitle(
  userId: string,
  agentId: string,
  title: string,
): AgentStoreEffect<boolean> {
  return Effect.map(fillAgentTitleRows({ userId, agentId, title }), (rows) => rows.length > 0);
}

export function settleAgentAuthor(
  userId: string,
  agentId: string,
  author: AgentAuthor,
): AgentStoreEffect<Option.Option<AgentAuthor>> {
  return Effect.map(settleAgentAuthorRow({ userId, agentId, author }), (row) =>
    Option.map(row, (settled) => settled.author),
  );
}

export function recordAgentAuthor(
  userId: string,
  agentId: string,
  author: AgentAuthor,
): AgentStoreEffect<void> {
  return updateAgentAuthor({ userId, agentId, author });
}

export function readAgentRouting(
  userId: string,
  agentId: string,
): AgentStoreEffect<Option.Option<AgentRouting>> {
  return Effect.map(
    findAgentRouting({ userId, agentId }),
    Option.map((row) => ({ ...row, runtime: row.runtime ?? CONVERSATION_RUNTIME.RETIRED })),
  );
}

export function readVisibleAgentWorkspace(
  userId: string,
  agentId: string,
): AgentStoreEffect<Option.Option<string>> {
  return Effect.map(
    findVisibleAgentWorkspace({ userId, agentId }),
    Option.map((row) => row.organizationId),
  );
}

export interface NativeRuntimeStanding {
  readonly runtime: (typeof NATIVE_RUNTIMES)[number];
  readonly pendingSwitch: WireValue | null;
}

export function nativeRuntimesOfReached(
  conversationIds: readonly string[],
): AgentStoreEffect<ReadonlyMap<string, NativeRuntimeStanding>> {
  if (conversationIds.length === 0) return Effect.succeed(new Map());

  return Effect.map(
    findNativeRuntimes({ conversationIds }),
    (rows) =>
      new Map(
        rows.map((row) => [
          row.conversationId,
          { runtime: row.runtime, pendingSwitch: row.pendingSwitch },
        ]),
      ),
  );
}

export function openSandboxesOfReached(
  conversationIds: readonly string[],
): AgentStoreEffect<ReadonlySet<string>> {
  if (conversationIds.length === 0) return Effect.succeed(new Set());

  return Effect.map(
    findOpenSandboxes({ conversationIds }),
    (rows) => new Set(rows.map((row) => row.conversationId)),
  );
}

export type NativeRoute = typeof NativeRouteSchema.Type;

export function lockedConversation(conversationId: string): AgentStoreEffect<boolean> {
  return Effect.map(lockAgentConversation({ conversationId }), Option.isSome);
}

export function nativeRouteOfReached(
  conversationId: string,
): AgentStoreEffect<Option.Option<NativeRoute>> {
  return findNativeRoute({ conversationId });
}

export function recordAgentNativeSession(
  userId: string,
  agentId: string,
  nativeSession: string | null,
): AgentStoreEffect<boolean> {
  return Effect.map(
    updateAgentNativeSession({ userId, agentId, nativeSession }),
    (rows) => rows.length > 0,
  );
}

export function recordConversationRuntime(
  userId: string,
  agentId: string,
  runtime: ConversationRuntime,
): AgentStoreEffect<boolean> {
  return Effect.map(
    Effect.tap(updateConversationRuntime({ userId, agentId, runtime }), () =>
      clearPayer({ userId, agentId }),
    ),
    (rows) => rows.length > 0,
  );
}

export function recordAgentRunnerLaunch(
  userId: string,
  agentId: string,
  launched: {
    readonly runnerTokenHash: string;
    readonly payer: AgentPayer;
    readonly subscriptionId: string | null;
  },
): AgentStoreEffect<Option.Option<number>> {
  return Effect.flatMap(DateTime.nowAsDate, (launchedAt) =>
    Effect.map(updateAgentRunnerLaunch({ userId, agentId, ...launched, launchedAt }), (rows) =>
      Option.map(Option.fromNullishOr(rows[0]), (row) => row.launch),
    ),
  );
}

export function readNativeHanded(target: ConversationTarget): AgentStoreEffect<WireValue | null> {
  return Effect.map(findNativeHanded(target), (row) =>
    Option.match(row, { onNone: () => null, onSome: ({ handed }) => handed }),
  );
}

export function recordNativeHanded(
  target: ConversationTarget,
  handed: WireValue,
): AgentStoreEffect<void> {
  return updateNativeHanded({ ...target, handed });
}

export function recordPendingSwitch(
  target: ConversationTarget,
  pending: WireValue | null,
): AgentStoreEffect<boolean> {
  return Effect.map(updatePendingSwitch({ ...target, pending }), (rows) => rows.length > 0);
}

export function recordConversationSwitched(target: ConversationTarget): AgentStoreEffect<boolean> {
  return Effect.map(updateSwitchedBefore(target), (rows) => rows.length > 0);
}

export function recordAgentRunnerToken(
  userId: string,
  agentId: string,
  runnerTokenHash: string | null,
): AgentStoreEffect<boolean> {
  return Effect.flatMap(
    runnerTokenHash === null ? Effect.succeed(null) : DateTime.nowAsDate,
    (launchedAt) =>
      Effect.map(
        updateAgentRunnerToken({ userId, agentId, runnerTokenHash, launchedAt }),
        (rows) => rows.length > 0,
      ),
  );
}

export function touchAgentRunnerLaunchedAt(
  db: ScopedDatabase,
  id: string,
  launch: number,
  launchedAt: Date,
): AgentStoreEffect<void> {
  return updateAgentRunnerLaunchedAt(db)({ agentId: id, launch, launchedAt });
}

export function restoreAgentRunnerToken(
  userId: string,
  agentId: string,
  runnerTokenHash: string,
): AgentStoreEffect<void> {
  return updateRunnerTokenRestored({ userId, agentId, runnerTokenHash });
}

export function runnerLaunchOf(agentId: string): AgentStoreEffect<number> {
  return Effect.map(findRunnerLaunch({ agentId }), (row) =>
    Option.match(row, { onNone: () => 0, onSome: ({ launch }) => launch }),
  );
}

export interface RunnerTokenConversation {
  readonly userId: string;
  readonly conversationId: string;
  readonly runtimeSessionId: string | null;
  readonly launch: number;
}

export function readRunnerTokenConversation(
  runnerTokenHash: string,
): AgentStoreEffect<Option.Option<RunnerTokenConversation>> {
  return Effect.gen(function* () {
    const found = yield* findRunnerTokenConversation({ runnerTokenHash });

    if (Option.isNone(found)) return found;
    const { userId, conversationId } = found.value;
    const agent = yield* findAgentHeaderOfConversation({ userId, conversationId });

    return Option.isSome(agent) ? found : Option.none();
  });
}

export interface NativeRunStanding {
  readonly conversationId: string;
  readonly ended: boolean;
}

export function readNativeRunStanding(
  agentId: string,
): AgentStoreEffect<Option.Option<NativeRunStanding>> {
  return Effect.gen(function* () {
    const found = isUuid(agentId) ? yield* findNativeAgentConversation(agentId) : Option.none();

    if (Option.isNone(found)) return Option.none();
    const { conversationId } = found.value;
    const newest = yield* latestTurnOfReached(conversationId);
    const ended = TURN_TERMINAL.some((status) => status === newest?.status);

    return Option.some({ conversationId, ended });
  });
}

export function readAgentOfConversation(
  userId: string,
  conversationId: string,
): AgentStoreEffect<Option.Option<Agent>> {
  return findAgentOfConversation({ userId, conversationId });
}

export function readAgentBriefSizeOfConversation(
  db: ScopedDatabase,
  conversationId: string,
): AgentStoreEffect<Option.Option<AgentWithBriefSize>> {
  return findAgentBriefSizeOfConversation(db)(conversationId);
}

export type AgentHeader = Pick<
  Agent,
  "id" | "userId" | "organizationId" | "taskId" | "repository" | "title" | "archivedAt"
> & { readonly machine: AgentMachineKind; readonly sandboxProvider: SandboxProviderKey | null };

export function readAgentHeaderOfConversation(
  userId: string,
  conversationId: string,
): AgentStoreEffect<Option.Option<AgentHeader>> {
  return findAgentHeaderOfConversation({ userId, conversationId });
}

export type AgentContextRow = RowOf<typeof findAgentContext>;

export function recordAgentStep(
  userId: string,
  agentId: string,
  lastStep: StoredAgentStep,
): AgentStoreEffect<void> {
  return updateAgentStep({ userId, agentId, lastStep });
}

export function recordAgentLiveStep(
  agent: LiveStepOwner,
  step: StoredAgentStep,
): AgentStoreEffect<void> {
  return Effect.flatMap(Redis, ({ use }) =>
    use((client) => client.set(liveStepKey(agent), step, { px: Duration.toMillis(LIVE_STEP_TTL) })),
  ).pipe(Effect.asVoid);
}

export function keepAgentLiveStep(db: ScopedDatabase, id: string): AgentStoreEffect<void> {
  return Effect.gen(function* () {
    const row = yield* findOwnedStep(db)(id);

    if (Option.isNone(row) || row.value.ownerId === null) return;
    const { ownerId, lastStep } = row.value;
    const newest = yield* newestStep({ id, userId: ownerId }, lastStep);

    if (newest !== lastStep) yield* db.updateAgents({ lastStep: newest }, ownedAgent(id));
  });
}

export function recordAgentCompaction(
  userId: string,
  agentId: string,
  at: Date,
): AgentStoreEffect<void> {
  return updateAgentCompaction({ userId, agentId, at });
}

export function readAgentContext(
  userId: string,
  agentId: string,
): AgentStoreEffect<Option.Option<AgentContextRow>> {
  return Effect.gen(function* () {
    const row = yield* findAgentContext({ userId, agentId });

    if (Option.isNone(row) || row.value.ownerId === null) return row;
    const { ownerId, lastStep } = row.value;

    return Option.some({
      ...row.value,
      lastStep: yield* newestStep({ id: agentId, userId: ownerId }, lastStep),
    });
  });
}

export interface AgentDelegation extends ModelChoice {
  readonly createdAt: Date;
}

const findDelegation = findRowOption({
  Request: Schema.Struct({
    userId: Schema.String,
    parentConversationId: Schema.String,
    childConversationId: Schema.String,
  }),
  decode: { delegation: ConversationDelegationSchema },
  execute: ({ userId, parentConversationId, childConversationId }) =>
    Database.use((db) =>
      db
        .select({ delegation: conversations.delegation, createdAt: conversations.createdAt })
        .from(conversations)
        .where(
          and(
            eq(conversations.id, childConversationId),
            ownedBy(conversations.userId, userId),
            eq(conversations.parentConversationId, parentConversationId),
            isNotNull(conversations.delegation),
          ),
        ),
    ),
});

export function readDelegation(
  parent: ConversationTarget,
  childConversationId: string,
): AgentStoreEffect<Option.Option<AgentDelegation>> {
  return Effect.map(
    findDelegation({
      userId: parent.userId,
      parentConversationId: parent.conversationId,
      childConversationId,
    }),
    Option.map(({ delegation: { model, effort }, createdAt }) => ({ model, effort, createdAt })),
  );
}

const findDelegationStarts = findRows({
  Request: Schema.Struct({
    userId: Schema.String,
    parentConversationId: Schema.String,
    childConversationIds: Schema.Array(Schema.String),
  }),
  execute: ({ userId, parentConversationId, childConversationIds }) =>
    Database.use((db) =>
      db
        .select({ childConversationId: conversations.id, createdAt: conversations.createdAt })
        .from(conversations)
        .where(
          and(
            inArray(conversations.id, [...childConversationIds]),
            ownedBy(conversations.userId, userId),
            eq(conversations.parentConversationId, parentConversationId),
            isNotNull(conversations.delegation),
          ),
        ),
    ),
});

export function delegationStartsOf(
  parent: ConversationTarget,
  childConversationIds: readonly string[],
): AgentStoreEffect<ReadonlyMap<string, Date>> {
  if (childConversationIds.length === 0) return Effect.succeed(new Map());

  return Effect.map(
    findDelegationStarts({
      userId: parent.userId,
      parentConversationId: parent.conversationId,
      childConversationIds,
    }),
    (rows) => new Map(rows.map((row) => [row.childConversationId, row.createdAt])),
  );
}

export type LineSent =
  | {
      readonly kind: typeof MESSAGE_SENDER.MEMBER;
      readonly member: { readonly userId: string; readonly name: string } | undefined;
      readonly via: WriteVia | undefined;
    }
  | { readonly kind: typeof MESSAGE_SENDER.APP }
  | {
      readonly kind: typeof MESSAGE_SENDER.AUTOMATION;
      readonly name: string;
      readonly automationId: string | undefined;
    }
  | { readonly kind: typeof MESSAGE_SENDER.GITHUB; readonly login: string }
  | { readonly kind: typeof MESSAGE_SENDER.SLACK; readonly name: string }
  | {
      readonly kind: typeof MESSAGE_SENDER.AGENT;
      readonly name: string;
      readonly model: string | undefined;
      readonly agent: SendingAgent | undefined;
    };

interface SendingAgent {
  readonly id: string;
}

const LINE_SENDER_ROW_DECODERS = {
  sender: messageSenderSchema,
};

const findLineSenders = findRows({
  Request: Schema.Struct({
    userId: Schema.String,
    conversationId: Schema.String,
    messageIds: Schema.Array(Schema.String),
  }),
  decode: LINE_SENDER_ROW_DECODERS,
  execute: ({ userId, conversationId, messageIds }) =>
    Database.use((db) =>
      db
        .select({
          id: messages.id,
          sender: messages.sender,
          memberId: user.id,
          memberName: user.name,
          senderName: messages.senderName,
          senderModel: messages.senderModel,
          agentId: agentTable.id,
          automationId: messages.senderAutomationId,
          viaClientId: messages.viaClientId,
          viaName: oauthClient.name,
        })
        .from(messages)
        .leftJoin(user, eq(user.id, messages.senderUserId))
        .leftJoin(agentTable, eq(agentTable.id, messages.senderAgentId))
        .leftJoin(oauthClient, eq(oauthClient.clientId, messages.viaClientId))
        .where(
          and(
            inArray(messages.id, [...messageIds]),
            ownedBy(messages.userId, userId),
            eq(messages.conversationId, conversationId),
            isNotNull(messages.sender),
          ),
        ),
    ),
});

function lineSentOf(row: RowOf<typeof findLineSenders>): LineSent | undefined {
  switch (row.sender) {
    case MESSAGE_SENDER.MEMBER:
      return {
        kind: MESSAGE_SENDER.MEMBER,
        member:
          row.memberId === null || row.memberName === null
            ? undefined
            : { userId: row.memberId, name: row.memberName },
        via: writeViaOf(row),
      };
    case MESSAGE_SENDER.APP:
      return { kind: MESSAGE_SENDER.APP };
    case MESSAGE_SENDER.AUTOMATION:
      return row.senderName === null
        ? undefined
        : {
            kind: MESSAGE_SENDER.AUTOMATION,
            name: row.senderName,
            automationId: row.automationId ?? undefined,
          };
    case MESSAGE_SENDER.GITHUB:
      return row.senderName === null
        ? undefined
        : { kind: MESSAGE_SENDER.GITHUB, login: row.senderName };
    case MESSAGE_SENDER.SLACK:
      return row.senderName === null
        ? undefined
        : { kind: MESSAGE_SENDER.SLACK, name: row.senderName };
    case MESSAGE_SENDER.AGENT:
      return row.senderName === null
        ? undefined
        : {
            kind: MESSAGE_SENDER.AGENT,
            name: row.senderName,
            model: row.senderModel ?? undefined,
            agent: row.agentId === null ? undefined : { id: row.agentId },
          };
  }
}

export function lineSendersOf(
  target: ConversationTarget,
  messageIds: readonly string[],
): AgentStoreEffect<ReadonlyMap<string, LineSent>> {
  if (messageIds.length === 0) return Effect.succeed(new Map());

  return Effect.map(
    findLineSenders({ userId: target.userId, conversationId: target.conversationId, messageIds }),
    (rows) =>
      new Map(
        rows.flatMap((row) => {
          const sent = lineSentOf(row);

          return sent === undefined ? [] : [[row.id, sent] as const];
        }),
      ),
  );
}

export interface LinePlace {
  readonly journalId: string;
  readonly afterStep: number;
}

const takingJournal = alias(messages, "taking_journal");

const findLinePlaces = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    conversationId: Schema.String,
    messageIds: Schema.Array(Schema.String),
  }),
  Result: Schema.Struct({ id: Schema.String, journalId: Schema.String, afterStep: Schema.Int }),
  execute: ({ userId, conversationId, messageIds }) =>
    Database.use((db) =>
      db
        .select({
          id: messages.id,
          journalId: takingJournal.id,
          afterStep: sql<number>`${messages.takenAfterStep}`.mapWith(Number),
        })
        .from(messages)
        .innerJoin(
          takingJournal,
          and(
            eq(takingJournal.conversationId, messages.conversationId),
            eq(takingJournal.clientId, sql`${messages.turnId}::text`),
          ),
        )
        .where(
          and(
            inArray(messages.id, [...messageIds]),
            ownedBy(messages.userId, userId),
            eq(messages.conversationId, conversationId),
            isNotNull(messages.takenAfterStep),
          ),
        ),
    ),
});

export function linePlacesOf(
  target: ConversationTarget,
  messageIds: readonly string[],
): AgentStoreEffect<ReadonlyMap<string, LinePlace>> {
  if (messageIds.length === 0) return Effect.succeed(new Map());

  return Effect.map(
    findLinePlaces({ userId: target.userId, conversationId: target.conversationId, messageIds }),
    (rows) =>
      new Map(rows.map(({ id, journalId, afterStep }) => [id, { journalId, afterStep }] as const)),
  );
}

export interface DelegationRecord {
  readonly callId: string;
  readonly childConversationId: string;
  readonly model: string;
  readonly effort: string;
  readonly createdAt: Date;
}

const DELEGATION_CALL_ID = sql<string>`${conversations.delegation} ->> 'callId'`;

const findDelegations = findRows({
  Request: Schema.Struct({ userId: Schema.String, parentConversationId: Schema.String }),
  decode: {
    delegation: Schema.Struct({ ...ConversationDelegationSchema.fields, callId: Schema.String }),
  },
  execute: ({ userId, parentConversationId }) =>
    Database.use((db) =>
      db
        .select({
          childConversationId: conversations.id,
          delegation: conversations.delegation,
          createdAt: conversations.createdAt,
        })
        .from(conversations)
        .where(
          and(
            ownedBy(conversations.userId, userId),
            eq(conversations.parentConversationId, parentConversationId),
            isNotNull(DELEGATION_CALL_ID),
          ),
        )
        .orderBy(asc(conversations.createdAt)),
    ),
});

export function delegationsOf(
  parent: ConversationTarget,
): AgentStoreEffect<readonly DelegationRecord[]> {
  return Effect.map(
    findDelegations({ userId: parent.userId, parentConversationId: parent.conversationId }),
    (rows) => rows.map(({ delegation, ...row }) => ({ ...row, ...delegation })),
  );
}

const findDelegationTitles = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, parentConversationId: Schema.String }),
  Result: Schema.Struct({ callId: Schema.String, title: Schema.String }),
  execute: ({ userId, parentConversationId }) =>
    Database.use((db) =>
      db
        .select({ callId: DELEGATION_CALL_ID, title: conversations.title })
        .from(conversations)
        .where(
          and(
            ownedBy(conversations.userId, userId),
            eq(conversations.parentConversationId, parentConversationId),
            isNotNull(DELEGATION_CALL_ID),
            isNotNull(conversations.title),
          ),
        )
        .orderBy(asc(conversations.createdAt)),
    ),
});

export function delegationTitlesOf(
  parent: ConversationTarget,
): AgentStoreEffect<readonly AgentSubagentTitle[]> {
  return findDelegationTitles({
    userId: parent.userId,
    parentConversationId: parent.conversationId,
  });
}

export const RUNNING_TURN_STATUSES: ReadonlySet<string> = new Set(TURN_UNFINISHED);
