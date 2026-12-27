import { liveKeysIn, liveStatementOf } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import type { ScopedQueries } from "@repo/database/core/scoped-db";
import { agentVisibleTo } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { agentBrowserTab } from "@repo/database/schemas/agent-browser-tab";
import { TOPIC } from "@repo/database/sync/notification";
import { agentBrowserTabSync, agentSync } from "@repo/database/sync/tables";
import { agentBrowserTabOf } from "@repo/features/agent-browser-tab-wire";
import { AGENT_BROWSER_TABS_READ, TASK_BROWSER_TABS_READ } from "@repo/features/browser-tabs-live";
import { and, eq, exists, not, or, type SQL, sql } from "drizzle-orm";
import { unionAll } from "drizzle-orm/pg-core";
import type { SyncMoved } from "../../sync/live-query.js";
import { liveRowsStatement, WATCHED_LOOK } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";
import { type ServeArgs, serveRows } from "../serve.js";

function tabsStatement(db: ScopedQueries, ordered: boolean, where: SQL | undefined) {
  return liveRowsStatement(
    TASK_BROWSER_TABS_READ.parts.tabs,
    {
      ordered,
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
      db
        .selectBrowserTabs(selection, where)
        .innerJoin(agentTable, eq(agentTable.conversationId, agentBrowserTab.conversationId)),
  );
}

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

function tabsSelect(ofPlace: (id: string) => SQL) {
  return (db: ScopedQueries, { input: id, moved }: ServeArgs<string>) =>
    (ordered: boolean) => ({
      tabs: tabsStatement(
        db,
        ordered,
        and(ofPlace(id), moved === undefined ? undefined : movedTabs(moved)),
      ),
    });
}

const TABS_DELTA = {
  anyTopic: [],
  own: { tabs: agentBrowserTabSync },
  withheld: ({ userId }: TabsParams, moved: SyncMoved) => ({ tabs: unseenTabs(userId, moved) }),
};

function tabsAnswer({ tabs }: typeof TASK_BROWSER_TABS_READ.rows.Type, now: number) {
  return tabs.map((line) => agentBrowserTabOf(line, now));
}

function agentsLeft({ userId, id }: TabsParams, moved: SyncMoved): SQL | undefined {
  const agents = moved.topics(agentSync, TOPIC.REACH);

  if (agents.length === 0) return undefined;

  const staying = queryBuilder
    .select({ count: sql<number>`count(*)` })
    .from(agentTable)
    .where(
      and(liveKeysIn(agentTable.id, agents), eq(agentTable.taskId, id), agentVisibleTo(userId)),
    );

  return sql`(${staying}) < ${agents.length}`;
}

export const taskBrowserTabsServed = serveRows(
  TASK_BROWSER_TABS_READ,
  tabsSelect((id) => eq(agentTable.taskId, id)),
  {
    scope: { of: LIVE_SCOPE.TASK, id: "id", alsoLost: agentsLeft },
    reads: [agentBrowserTabSync, agentSync],
    topics: ({ userId, id }) => [
      [TOPIC.TASK, id],
      [TOPIC.ACCOUNT, userId],
    ],
    delta: TABS_DELTA,
    look: WATCHED_LOOK,
    input: ({ id }) => id,
    answer: tabsAnswer,
  },
);

export const taskBrowserTabsRead = taskBrowserTabsServed.live;

export const agentBrowserTabsServed = serveRows(
  AGENT_BROWSER_TABS_READ,
  tabsSelect((id) => eq(agentTable.id, id)),
  {
    scope: { of: LIVE_SCOPE.AGENT, id: "id" },
    reads: [agentBrowserTabSync],
    topics: ({ userId, id }) => [
      [TOPIC.AGENT, id],
      [TOPIC.ACCOUNT, userId],
    ],
    delta: TABS_DELTA,
    look: WATCHED_LOOK,
    input: ({ id }) => id,
    answer: tabsAnswer,
  },
);

export const agentBrowserTabsRead = agentBrowserTabsServed.live;
