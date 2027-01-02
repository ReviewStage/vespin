import type { HostedApiError } from "@repo/features";
import {
  AGENT_PERMISSION_MODE,
  type AgentPermissionMode,
} from "@repo/features/agent-approval-wire";
import type { QueuePause } from "@repo/features/agent-queue-wire";
import {
  AGENT_CREDENTIAL_SOURCE,
  AGENT_KIND,
  AGENT_MACHINE,
  type AgentArchiver,
  type AgentAuthor,
  type AgentCredentialSource,
  type AgentKind,
  type AgentMachineKind,
  type AgentPayer,
  type AgentPullRequest,
  type AgentSource,
  CONTEXT_WINDOW,
  type ContextWindow,
  type FromMessage,
  MANAGER_ROLE,
  type ManagerNotice,
  type ManagerRole,
} from "@repo/features/agent-wire";
import type { AutomationFiring } from "@repo/features/automation-wire";
import { GITHUB_ACCESS, type GitHubAccess } from "@repo/features/github-repositories-wire";
import type { ManagerFace } from "@repo/features/manager-face";
import type { ManagerTemplate } from "@repo/features/manager-templates";
import type { SandboxProviderKey } from "@repo/wire";
import type { ManagerBackground } from "@repo/wire/agents";
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { AgentBootState } from "../agent-boot-state.js";
import type { AgentWakeupState } from "../agent-wakeup-state.js";
import { createdAt, literal, timestamptz } from "./_helpers.js";
import { accountProviderKey } from "./account-provider-key.js";
import { organization, user } from "./auth.js";
import { automation, automationRun } from "./automation.js";
import { device } from "./device.js";
import { conversations } from "./storage.js";
import { task } from "./task.js";

export interface StoredAgentStep {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cachedInputTokens?: number;
  readonly cacheWriteTokens?: number;
  readonly systemPromptTokens: number;
  readonly toolDefinitionTokens: number;
  readonly briefTokens: number;
  readonly at: number;
}

export interface StoredAutomationOrigin {
  readonly name: string;
  readonly firing: AutomationFiring;
  readonly prompt: string;
  readonly body?: string;
  readonly taskName?: string;
}

export interface RepositoryBranch {
  readonly repository: string;
  readonly branch: string;
}

export interface StoredStartedFrom {
  readonly agentId: string;
  readonly messageId?: string;
  readonly steps: number;
  readonly totalSteps: number;
  readonly branch?: string;
  readonly copies?: readonly RepositoryBranch[];
  readonly snapshot?: string;
  readonly snapshotNamespace?: string;
  readonly snapshotProvider?: SandboxProviderKey;
  readonly sourceUnreachable?: true;
  readonly session?: string;
  readonly cutBefore?: string;
}

export interface StoredArchive {
  readonly by: AgentArchiver;
  readonly userId: string;
  readonly agentId?: string;
  readonly agentName?: string;
  readonly reason?: string;
  readonly withTask?: boolean;
}

export interface StoredPullRequest extends AgentPullRequest {
  readonly headSha?: string;
  readonly mergedAt?: number;
}

export interface StoredPublishedRead {
  readonly at: number;
  readonly branch: string | null;
  readonly pushed: boolean;
}

export const agentTable = pgTable(
  "agent",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    taskId: uuid("task_id").references(() => task.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    automationId: uuid("automation_id").references((): AnyPgColumn => automation.id, {
      onDelete: "set null",
    }),
    automationRunId: uuid("automation_run_id").references((): AnyPgColumn => automationRun.id, {
      onDelete: "set null",
    }),
    automationOrigin: jsonb("automation_origin").$type<StoredAutomationOrigin>(),
    startedFrom: jsonb("started_from").$type<StoredStartedFrom>(),
    source: jsonb("source").$type<AgentSource>(),
    startedByAgentId: uuid("started_by_agent_id").references((): AnyPgColumn => agentTable.id, {
      onDelete: "set null",
    }),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    model: text("model").notNull(),
    effort: text("effort").notNull(),
    fallbackModel: text("fallback_model"),
    contextWindow: text("context_window")
      .$type<ContextWindow>()
      .notNull()
      .default(CONTEXT_WINDOW.LONG),
    descriptionSnapshot: text("description_snapshot"),
    prompt: text("prompt"),
    repository: text("repository"),
    branch: text("branch"),
    startBranch: text("start_branch"),
    cwd: text("cwd"),
    title: text("title"),
    personalName: text("personal_name"),
    lastStep: jsonb("last_step").$type<StoredAgentStep>(),
    compactedAt: timestamptz("compacted_at"),
    publishedRead: jsonb("published_read").$type<StoredPublishedRead>(),
    saidAt: timestamptz("said_at"),
    notice: jsonb("notice").$type<ManagerNotice>(),
    face: jsonb("face").$type<ManagerFace>(),
    background: jsonb("background").$type<ManagerBackground>(),
    managerRole: text("manager_role").$type<ManagerRole>(),
    managerTemplate: text("manager_template").$type<ManagerTemplate>(),
    servesUserId: text("serves_user_id").references((): AnyPgColumn => user.id, {
      onDelete: "cascade",
    }),
    instructions: text("instructions"),
    archivedAt: timestamptz("archived_at"),
    archivedBy: jsonb("archived_by").$type<StoredArchive>(),
    disabledServers: jsonb("disabled_servers").$type<readonly string[]>(),
    allowedServers: jsonb("allowed_servers").$type<readonly string[]>(),
    mentionedServers: jsonb("mentioned_servers").$type<readonly string[]>(),
    author: text("author").$type<AgentAuthor>(),
    githubAccess: text("github_access").$type<GitHubAccess>().notNull().default(GITHUB_ACCESS.APP),
    payer: text("payer").$type<AgentPayer>(),
    credentialSource: text("credential_source")
      .$type<AgentCredentialSource>()
      .notNull()
      .default(AGENT_CREDENTIAL_SOURCE.OWNER),
    subscriptionId: text("subscription_id").references(() => accountProviderKey.id, {
      onDelete: "set null",
    }),
    runnerTokenHash: text("runner_token_hash"),
    runnerLaunch: bigint("runner_launch", { mode: "number" }).notNull().default(0),
    runnerLaunchedAt: timestamptz("runner_launched_at"),
    kind: text("kind").$type<AgentKind>().notNull().default(AGENT_KIND.CODER),
    machine: text("machine").$type<AgentMachineKind>().notNull().default(AGENT_MACHINE.VERCEL),
    deviceId: uuid("device_id").references(() => device.id, { onDelete: "set null" }),
    targetDeviceId: uuid("target_device_id").references(() => device.id, { onDelete: "set null" }),
    sandboxProvider: text("sandbox_provider").$type<SandboxProviderKey>(),
    permissionMode: text("permission_mode")
      .$type<AgentPermissionMode>()
      .notNull()
      .default(AGENT_PERMISSION_MODE.FULL_ACCESS),
    idempotencyKey: text("idempotency_key").notNull(),
    createdAt: createdAt(),
    fromMessage: jsonb("from_message").$type<FromMessage>(),
    bootState: jsonb("boot_state").$type<AgentBootState>(),
    queueRevision: integer("queue_revision").notNull().default(0),
    queuePausedBecause: text("queue_paused_because").$type<QueuePause>(),
    queuePausedRefusal: text("queue_paused_refusal").$type<HostedApiError>(),
    wakeupDueAt: timestamptz("wakeup_due_at"),
    wakeupState: jsonb("wakeup_state").$type<AgentWakeupState>(),
  },
  (table) => [
    uniqueIndex("agent_user_idempotency").on(table.userId, table.idempotencyKey),
    index("agent_task_created").on(table.taskId, table.createdAt),
    index("agent_user_live").on(table.userId).where(sql`${table.archivedAt} is null`),
    uniqueIndex("agent_conversation").on(table.conversationId),
    index("agent_org_created").on(table.organizationId, table.createdAt),
    index("agent_org_user_created").on(table.organizationId, table.userId, table.createdAt),
    index("agent_org_started_by").on(table.organizationId, table.startedByAgentId),
    index("agent_org_kind").on(table.organizationId, table.kind),
    index("agent_automation_run")
      .on(table.automationRunId)
      .where(sql`${table.automationRunId} is not null`),
    index("agent_started_from_agent").on(sql`(${table.startedFrom}->>'agentId')`),
    index("agent_from_message")
      .on(sql`(${table.fromMessage}->>'agentId')`, sql`(${table.fromMessage}->>'chatId')`)
      .where(sql`${table.fromMessage} is not null`),
    index("agent_started_from_snapshot")
      .on(sql`(${table.startedFrom}->>'snapshot')`)
      .where(sql`(${table.startedFrom}->>'snapshot') is not null`),
    uniqueIndex("agent_runner_token_hash")
      .on(table.runnerTokenHash)
      .where(sql`${table.runnerTokenHash} is not null`),
    index("agent_device_live")
      .on(table.deviceId)
      .where(sql`${table.deviceId} is not null and ${table.archivedAt} is null`),
    index("agent_on_branch")
      .on(sql`lower(${table.repository})`, table.branch)
      .where(sql`${table.branch} is not null`),
    index("agent_boot_state_deadline")
      .on(sql`((${table.bootState}->>'deadlineAt')::bigint)`)
      .where(sql`${table.bootState} is not null`),
    index("agent_wakeup_due_at").on(table.wakeupDueAt).where(sql`${table.wakeupDueAt} is not null`),
    uniqueIndex("agent_chief_of_staff")
      .on(table.organizationId, table.servesUserId)
      .where(sql`${table.managerRole} = ${literal(MANAGER_ROLE.CHIEF_OF_STAFF)}`),
  ],
);
