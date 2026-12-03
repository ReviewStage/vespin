import { queryBuilder } from "@repo/database/core/query";
import { readVisibleAgent } from "@repo/database/models/agent-store";
import { readTaskHeader } from "@repo/database/models/task-store";
import { agentVisibleTo } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { agentBrowserTab } from "@repo/database/schemas/agent-browser-tab";
import { member } from "@repo/database/schemas/auth";
import { TOPIC } from "@repo/database/sync/notification";
import {
  agentBrowserTabSync,
  agentSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  memberSync,
  taskSync,
} from "@repo/database/sync/tables";
import { AGENT_BROWSER_TABS_READ, TASK_BROWSER_TABS_READ } from "@repo/features/browser-tabs-live";
import { and, eq, type SQL } from "drizzle-orm";
import { Effect, Option } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import { bindLiveRead, liveRowsStatement, WATCHED_LOOK } from "../live-read-binding.js";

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
];

export const taskBrowserTabsRead = bindLiveRead(TASK_BROWSER_TABS_READ, {
  reads: TAB_READS,
  topics: ({ userId, id }) => [
    [TOPIC.TASK, id],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ userId, id }) => ({ tabs: tabsStatement(userId, eq(agentTable.taskId, id)) }),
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
  admit: ({ userId, id }) =>
    Effect.flatMap(hostedStoreOrUnavailable(readVisibleAgent(userId, id)), (agent) =>
      Option.isNone(agent) ? Effect.fail(HOSTED_REFUSAL.NOT_FOUND) : Effect.void,
    ),
  look: WATCHED_LOOK,
});
