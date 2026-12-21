import { liveKeysIn, liveStatementOf } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { readVisibleAgent } from "@repo/database/models/agent-store";
import { readTaskHeader } from "@repo/database/models/task-store";
import { agentVisibleTo } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { agentBrowserTab } from "@repo/database/schemas/agent-browser-tab";
import { member } from "@repo/database/schemas/auth";
import { task } from "@repo/database/schemas/task";
import { TOPIC } from "@repo/database/sync/notification";
import {
  agentBrowserTabSync,
  agentSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  managerMemberSync,
  memberSync,
  taskSync,
} from "@repo/database/sync/tables";
import { AGENT_BROWSER_TABS_READ, TASK_BROWSER_TABS_READ } from "@repo/features/browser-tabs-live";
import { and, eq, exists, not, or, type SQL, sql } from "drizzle-orm";
import { unionAll } from "drizzle-orm/pg-core";
import { Effect, Option } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import type { SyncMoved } from "../../sync/live-query.js";
import { bindLiveRead, liveRowsStatement, WATCHED_LOOK } from "../live-read-binding.js";
import { lostAgent, TASK_ADMISSION_TABLES, taskReached } from "./task-reach.js";

function tabsStatement(userId: string, ofAgent: SQL) {
  return liveRowsStatement(
    TASK_BROWSER_TABS_READ.parts.tabs,
    {
      ordered: false,
      columns: {
        id: agentBrowserTab.id,
        agentId: agentTable.id,
        address: agentBrowserTab.address,
        title: agentBrowserTab.title,
        openedBy: agentBrowserTab.openedBy,
        openedByUserId: agentBrowserTab.openedByUserId,
        driverUserId: agentBrowserTab.driverUserId,
        cursorX: agentBrowserTab.cursorX,
        cursorY: agentBrowserTab.cursorY,
        cursorKind: agentBrowserTab.cursorKind,
        cursorViewportW: agentBrowserTab.cursorViewportW,
        cursorViewportH: agentBrowserTab.cursorViewportH,
      },
      instants: {
        heldUntil: agentBrowserTab.heldUntil,
        createdAt: agentBrowserTab.createdAt,
        lastActedAt: agentBrowserTab.lastActedAt,
        cursorAt: agentBrowserTab.cursorAt,
      },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(agentBrowserTab)
        .innerJoin(agentTable, eq(agentTable.conversationId, agentBrowserTab.conversationId))
        .innerJoin(
          member,
          and(eq(member.organizationId, agentTable.organizationId), eq(member.userId, userId)),
        )
        .where(and(ofAgent, agentVisibleTo(userId))),
  );
}

const TAB_READS = [
  agentBrowserTabSync,
  agentSync,
  taskSync,
  memberSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  managerMemberSync,
];

function movedTabs(moved: SyncMoved): SQL {
  return (
    or(
      liveKeysIn(agentBrowserTab.id, moved.keys(agentBrowserTabSync, agentBrowserTab.id)),
      liveKeysIn(agentTable.id, moved.keys(agentSync, agentTable.id)),
    ) ?? sql`false`
  );
}

function hiddenTabs(userId: string, agentId: string, keys: readonly string[]) {
  const visible = queryBuilder
    .select({ one: sql`1` })
    .from(agentTable)
    .where(and(eq(agentTable.id, agentId), agentVisibleTo(userId)));

  return queryBuilder
    .select({ id: sql<string>`moved.key`.as("id") })
    .from(sql`jsonb_array_elements_text(${JSON.stringify(keys)}::jsonb) as moved(key)`)
    .where(not(exists(visible)));
}

function unseenTabs(userId: string, moved: SyncMoved) {
  const keysOf = new Map<string, string[]>();

  for (const { key, topics } of moved.named(agentBrowserTabSync, agentBrowserTab.id, TOPIC.AGENT)) {
    for (const agentId of topics) keysOf.set(agentId, [...(keysOf.get(agentId) ?? []), key]);
  }

  const standing = queryBuilder
    .select({ id: sql<string>`${agentBrowserTab.id}::text`.as("id") })
    .from(agentBrowserTab)
    .where(liveKeysIn(agentBrowserTab.id, moved.keys(agentBrowserTabSync, agentBrowserTab.id)));

  const [first, ...rest] = [...keysOf].map(([agentId, keys]) => hiddenTabs(userId, agentId, keys));

  return liveStatementOf(first === undefined ? standing : unionAll(standing, first, ...rest));
}

interface TabsParams {
  readonly userId: string;
  readonly id: string;
}

function tabsDelta(ofAgent: (params: TabsParams) => SQL) {
  return {
    whole: TASK_ADMISSION_TABLES,
    anyTopic: [],
    own: { tabs: agentBrowserTabSync },
    withheld: ({ userId }: TabsParams, moved: SyncMoved) => ({ tabs: unseenTabs(userId, moved) }),
    statements: (params: TabsParams, moved: SyncMoved) => ({
      tabs: tabsStatement(params.userId, and(ofAgent(params), movedTabs(moved)) ?? sql`false`),
    }),
  };
}

function leftTask(userId: string, taskId: string, moved: SyncMoved) {
  const agents = moved.topics(agentSync, TOPIC.REACH);
  const taskMoved = moved.keys(taskSync, task.id).includes(taskId);

  if (agents.length === 0 && !taskMoved) return undefined;

  const staying = queryBuilder
    .select({ count: sql<number>`count(*)` })
    .from(agentTable)
    .where(
      and(liveKeysIn(agentTable.id, agents), eq(agentTable.taskId, taskId), agentVisibleTo(userId)),
    );

  return liveStatementOf(
    queryBuilder
      .select({ id: sql<string>`${taskId}::text` })
      .from(sql`(select 1) as "one"`)
      .where(
        or(
          sql`(${staying}) < ${agents.length}`,
          taskMoved ? not(taskReached(userId, taskId)) : sql`false`,
        ),
      ),
  );
}

export const taskBrowserTabsRead = bindLiveRead(TASK_BROWSER_TABS_READ, {
  reads: TAB_READS,
  topics: ({ userId, id }) => [
    [TOPIC.TASK, id],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ userId, id }) => ({ tabs: tabsStatement(userId, eq(agentTable.taskId, id)) }),
  delta: {
    ...tabsDelta(({ id }) => eq(agentTable.taskId, id)),
    lost: ({ userId, id }, moved) => leftTask(userId, id, moved),
  },
  admit: ({ userId, id }) =>
    Effect.flatMap(hostedStoreOrUnavailable(readTaskHeader(userId, id)), (task) =>
      Option.isNone(task) ? Effect.fail(HOSTED_REFUSAL.NOT_FOUND) : Effect.void,
    ),
  look: WATCHED_LOOK,
});

export const agentBrowserTabsRead = bindLiveRead(AGENT_BROWSER_TABS_READ, {
  reads: TAB_READS,
  topics: ({ userId, id }) => [
    [TOPIC.AGENT, id],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ userId, id }) => ({ tabs: tabsStatement(userId, eq(agentTable.id, id)) }),
  delta: {
    ...tabsDelta(({ id }) => eq(agentTable.id, id)),
    lost: ({ userId, id }) => lostAgent(id, agentVisibleTo(userId)),
  },
  admit: ({ userId, id }) =>
    Effect.flatMap(hostedStoreOrUnavailable(readVisibleAgent(userId, id)), (agent) =>
      Option.isNone(agent) ? Effect.fail(HOSTED_REFUSAL.NOT_FOUND) : Effect.void,
    ),
  look: WATCHED_LOOK,
});
