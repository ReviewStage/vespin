import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import type { LinkedMessageKey } from "@repo/features/message-preview-wire";
import { isUuid, Viewer } from "@repo/wire";
import {
  and,
  eq,
  exists,
  isNotNull,
  isNull,
  or,
  type SQL,
  type SQLWrapper,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { attachmentReadableBy } from "../models/attachment-reach.js";
import { automationReachedBy } from "../models/automation-store.js";
import { inboxMessageReachableBy } from "../models/inbox-message-reach.js";
import { agentLineNamed } from "../models/message-previews.js";
import { PRIMARY_REPOSITORY } from "../models/primary-repository.js";
import {
  AGENT_IS_PRIVATE,
  AGENT_PRIVATE_MANAGER_ID,
  type AgentReachColumns,
  agentReachableBy,
  agentVisibleTo,
  itemVisibleTo,
  pageReadableBy,
  type Reader,
  TASK_IS_PRIVATE,
  TASK_PRIVATE_MANAGER_ID,
  taskReachableBy,
  type ViewerReach,
  workspaceReachableBy,
} from "../models/workspace-store.js";
import { agentTable } from "../schemas/agent.js";
import { member } from "../schemas/auth.js";
import { automation } from "../schemas/automation.js";
import { device } from "../schemas/device.js";
import type {
  deviceAgentLine,
  deviceAgentRequest,
  sandboxRequest,
} from "../schemas/device-agent.js";
import type { hostSandboxTable } from "../schemas/host-sandbox.js";
import { inboxItem } from "../schemas/inbox.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { messageQuote } from "../schemas/message-quote.js";
import { messages } from "../schemas/storage.js";
import { task } from "../schemas/task.js";
import { taskPageVersion } from "../schemas/task-page.js";
import type { workspaceRepository } from "../schemas/workspace-repository.js";
import type { workspaceTokenRepository } from "../schemas/workspace-token-repository.js";
import { queryBuilder } from "./query.js";

type AgentViewer = Extract<Viewer, { readonly _tag: "Agent" }>;

type TokenScope = AgentViewer["scope"];

type RunnerViewer = Extract<Viewer, { readonly _tag: "Runner" }>;

type DeviceViewer = Extract<Viewer, { readonly _tag: "Device" }>;

interface MachineReach {
  readonly runner: (runner: RunnerViewer) => SQL | undefined;
  readonly device: (device: DeviceViewer) => SQL | undefined;
}

const REACHES_NOTHING = sql`false`;

const NO_MACHINE: MachineReach = {
  runner: () => REACHES_NOTHING,
  device: () => REACHES_NOTHING,
};

function reachScopeOf(
  viewer: Viewer,
  reach: ViewerReach | undefined,
  reachedBy: (reader: Reader) => SQL,
  narrowedTo: (agent: AgentViewer) => SQL | undefined,
  machine: (reachedBy: (userId: string) => SQL) => MachineReach = () => NO_MACHINE,
): SQL {
  const byReader = (userId: string) => {
    if (reach === undefined) return reachedBy(userId);

    return reach.userId === userId ? reachedBy(reach) : REACHES_NOTHING;
  };

  return scopeOf(viewer, byReader, narrowedTo, machine(byReader));
}

function scopeOf(
  viewer: Viewer,
  reachedBy: (userId: string) => SQL,
  narrowedTo: (agent: AgentViewer) => SQL | undefined,
  machine: MachineReach = NO_MACHINE,
): SQL {
  const nothing = () => REACHES_NOTHING;

  return Viewer.match(viewer, {
    Member: ({ userId }) => reachedBy(userId),
    Agent: (agent) => and(reachedBy(agent.userId), narrowedTo(agent)) ?? REACHES_NOTHING,
    Runner: (runner) => machine.runner(runner) ?? REACHES_NOTHING,
    Device: (device) => machine.device(device) ?? REACHES_NOTHING,
    Webhook: nothing,
    System: nothing,
  });
}

function onSide(
  { side }: AgentViewer,
  isPrivate: SQLWrapper,
  privateManagerId: SQLWrapper,
): SQL | undefined {
  if (side.seesPrivate) return sql`true`;

  return or(
    sql`not ${isPrivate}`,
    side.privateManagerId === null ? undefined : eq(privateManagerId, side.privateManagerId),
  );
}

function throughToken(
  { scope: { repository }, side: { soleReader } }: AgentViewer,
  row: typeof task | typeof agentTable,
  named: SQLWrapper,
): SQL | undefined {
  const byToken = eq(row.githubAccess, GITHUB_ACCESS.TOKEN);

  return or(
    eq(row.githubAccess, GITHUB_ACCESS.APP),
    soleReader === null ? undefined : and(byToken, eq(row.userId, soleReader), isNotNull(named)),
    repository === null
      ? undefined
      : and(
          byToken,
          eq(row.userId, repository.ownerId),
          eq(sql`lower(${named})`, repository.repository),
        ),
  );
}

function ownTask({ scope: { taskId } }: AgentViewer, column: SQLWrapper): SQL | undefined {
  return taskId === null ? undefined : eq(column, taskId);
}

function taskAnswered(agent: AgentViewer): SQL | undefined {
  return or(
    ownTask(agent, task.id),
    and(
      onSide(agent, TASK_IS_PRIVATE, TASK_PRIVATE_MANAGER_ID),
      throughToken(agent, task, task.repository),
    ),
  );
}

function onAnsweredTask(agent: AgentViewer, taskId: SQLWrapper): SQL | undefined {
  return or(
    isNull(taskId),
    exists(
      queryBuilder
        .select({ one: task.id })
        .from(task)
        .where(and(eq(task.id, taskId), taskAnswered(agent))),
    ),
  );
}

function agentAnswered(agent: AgentViewer): SQL | undefined {
  return or(
    eq(agentTable.id, agent.agentId),
    and(
      or(
        ownTask(agent, agentTable.taskId),
        onSide(agent, AGENT_IS_PRIVATE, AGENT_PRIVATE_MANAGER_ID),
      ),
      throughToken(agent, agentTable, PRIMARY_REPOSITORY),
      onAnsweredTask(agent, agentTable.taskId),
    ),
  );
}

const tokenTask = alias(task, "token_task");

function withinTaskWorkspace(
  { taskId }: TokenScope,
  organizationId: string | SQLWrapper,
): SQL | undefined {
  return taskId === null
    ? undefined
    : exists(
        queryBuilder
          .select({ one: tokenTask.id })
          .from(tokenTask)
          .where(and(eq(tokenTask.id, taskId), eq(tokenTask.organizationId, organizationId))),
      );
}

export function selfScope(viewer: Viewer, userId: SQLWrapper): SQL {
  return scopeOf(
    viewer,
    (viewerId) => eq(userId, viewerId),
    () => REACHES_NOTHING,
  );
}

export function workspaceScope(
  viewer: Viewer,
  organizationId: string | SQLWrapper,
  reach?: ViewerReach,
): SQL {
  return reachScopeOf(
    viewer,
    reach,
    (reader) => workspaceReachableBy(reader, organizationId),
    ({ scope }) => withinTaskWorkspace(scope, organizationId),
  );
}

type RepositoryRow = typeof workspaceRepository | typeof workspaceTokenRepository;

export function repositoryScope(viewer: Viewer, row: RepositoryRow): SQL {
  return scopeOf(
    viewer,
    (userId) => workspaceReachableBy(userId, row.organizationId),
    () => REACHES_NOTHING,
  );
}

export function automationScope(viewer: Viewer): SQL {
  return scopeOf(
    viewer,
    (userId) => automationReachedBy(userId) ?? REACHES_NOTHING,
    ({ scope }) => withinTaskWorkspace(scope, automation.organizationId),
  );
}

export function taskScope(viewer: Viewer, reach?: ViewerReach): SQL {
  return reachScopeOf(viewer, reach, taskReachableBy, taskAnswered);
}

export function agentScope(viewer: Viewer, reach?: ViewerReach): SQL {
  return reachScopeOf(
    viewer,
    reach,
    (reader) => agentReachableBy(reader),
    agentAnswered,
    (reachedBy) => ({
      runner: ({ conversationId, userId }) =>
        and(eq(agentTable.conversationId, conversationId), reachedBy(userId)),
      device: ({ userId }) => and(eq(agentTable.userId, userId), reachedBy(userId)),
    }),
  );
}

export function joinedAgentScope(
  viewer: Viewer,
  agent: AgentReachColumns,
  reach?: ViewerReach,
): SQL {
  return reachScopeOf(
    viewer,
    reach,
    (reader) => agentReachableBy(reader, agent),
    () => REACHES_NOTHING,
  );
}

const lender = alias(member, "lender");

const borrower = alias(member, "borrower");

function lentTo(userId: string, within?: SQL): SQL | undefined {
  return and(
    isNull(device.agentsPausedAt),
    exists(
      queryBuilder
        .select({ one: lender.id })
        .from(lender)
        .innerJoin(borrower, eq(borrower.organizationId, lender.organizationId))
        .where(and(eq(lender.userId, device.userId), eq(borrower.userId, userId), within)),
    ),
  );
}

const ownDeviceRow: MachineReach = {
  runner: () => REACHES_NOTHING,
  device: ({ deviceId, userId }) => and(eq(device.userId, userId), eq(device.id, deviceId)),
};

export function deviceScope(viewer: Viewer): SQL {
  return scopeOf(
    viewer,
    (userId) => or(eq(device.userId, userId), lentTo(userId)) ?? REACHES_NOTHING,
    ({ userId, scope }) =>
      or(
        eq(device.userId, userId),
        lentTo(userId, withinTaskWorkspace(scope, lender.organizationId)),
      ),
    ownDeviceRow,
  );
}

export function ownDeviceScope(viewer: Viewer): SQL {
  return scopeOf(
    viewer,
    (userId) => eq(device.userId, userId),
    () => REACHES_NOTHING,
    ownDeviceRow,
  );
}

export function deviceWorkScope(
  viewer: Viewer,
  row:
    | typeof deviceAgentLine
    | typeof deviceAgentRequest
    | typeof sandboxRequest
    | typeof hostSandboxTable,
): SQL {
  const nothing = () => REACHES_NOTHING;

  return scopeOf(viewer, nothing, nothing, {
    runner: nothing,
    device: ({ deviceId, userId }) => and(eq(row.userId, userId), eq(row.deviceId, deviceId)),
  });
}

export function itemScope(viewer: Viewer, reach?: ViewerReach): SQL {
  return reachScopeOf(viewer, reach, itemVisibleTo, (agent) =>
    and(
      onAnsweredTask(agent, inboxItem.taskId),
      exists(
        queryBuilder
          .select({ one: agentTable.id })
          .from(agentTable)
          .where(and(eq(agentTable.id, inboxItem.agentId), agentAnswered(agent))),
      ),
    ),
  );
}

export function pageReadScope(viewer: Viewer): SQL {
  return scopeOf(viewer, pageReadableBy, () => REACHES_NOTHING);
}

export function pageScope(viewer: Viewer, reach?: ViewerReach): SQL {
  const onReachedTask = exists(
    queryBuilder
      .select({ one: task.id })
      .from(task)
      .where(and(eq(task.id, taskPageVersion.taskId), taskScope(viewer, reach))),
  );

  return reachScopeOf(
    viewer,
    reach,
    (reader) =>
      sql`(${pageReadableBy(reader)} and (${isNull(taskPageVersion.taskId)} or ${onReachedTask}))`,
    () => REACHES_NOTHING,
  );
}

export function attachmentScope(viewer: Viewer): SQL {
  return scopeOf(viewer, attachmentReadableBy, () => REACHES_NOTHING);
}

function rowIdOf({ messageId }: LinkedMessageKey): string | null {
  return isUuid(messageId) ? messageId : null;
}

interface HeldBy {
  readonly message: SQL;
  readonly line: SQL;
}

function holderReachedBy(userId: string, holder: LinkedMessageKey, held?: HeldBy): SQL {
  const { agentId, messageId } = holder;

  const byMessage = exists(
    queryBuilder
      .select({ one: inboxMessage.id })
      .from(inboxMessage)
      .leftJoin(agentTable, eq(agentTable.id, inboxMessage.agentId))
      .leftJoin(inboxItem, eq(inboxItem.id, inboxMessage.itemId))
      .where(
        and(
          inboxMessageReachableBy(userId, { agentId, chatId: messageId, rowId: rowIdOf(holder) }),
          held?.message,
        ),
      ),
  );

  const byAgentLine = exists(
    queryBuilder
      .select({ one: messages.id })
      .from(messages)
      .innerJoin(agentTable, eq(agentTable.conversationId, messages.conversationId))
      .where(and(agentLineNamed(holder), agentVisibleTo(userId), held?.line)),
  );

  return sql`(${byMessage} or ${byAgentLine})`;
}

function quoteHeldFor(userId: string, holder: LinkedMessageKey): SQL {
  const { agentId, messageId } = holder;

  const reached = holderReachedBy(userId, holder, {
    message: sql`${messageQuote.holderMessageId} in (${messageId}, ${inboxMessage.chatId})`,
    line: eq(messageQuote.holderMessageId, messageId),
  });

  return sql`(${eq(messageQuote.holderAgentId, agentId)} and ${reached})`;
}

export function quoteHolderScope(viewer: Viewer, holder: LinkedMessageKey): SQL {
  return scopeOf(
    viewer,
    (userId) => holderReachedBy(userId, holder),
    () => REACHES_NOTHING,
  );
}

export function messageQuoteScope(viewer: Viewer, holder: LinkedMessageKey): SQL {
  return scopeOf(
    viewer,
    (userId) => quoteHeldFor(userId, holder),
    () => REACHES_NOTHING,
  );
}
