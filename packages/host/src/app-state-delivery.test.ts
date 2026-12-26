import type { ListedAgent } from "@repo/features/agent-wire";
import type { AutomationSummary } from "@repo/features/automation-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import type { ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import type { TaskListParts } from "@repo/features/tasks-view";
import { describe, expect, it } from "vitest";
import {
  type AppHostRead,
  type AppManagerChatThread,
  type AppStateSnapshot,
  appStateDelivery,
  taskListDelivery,
  withAppStateDelivery,
  withoutPanelReads,
} from "./app-state.js";

const WORKSPACE = "workspace-1";

function automation(id: string, name: string): AutomationSummary {
  // SAFETY: a delivery reads a row only by its id and its identity, so the other fields of the summary are never read.
  return { id, name } as AutomationSummary;
}

function agent(id: string, title: string): ListedAgent {
  // SAFETY: a delivery reads a row only by its id and its identity, so the other fields of the agent are never read.
  return { id, title } as ListedAgent;
}

function snapshot(version: number, rows: readonly AutomationSummary[]): AppStateSnapshot {
  const held: Partial<AppStateSnapshot> = {
    version,
    [LIVE_READ.AUTOMATIONS]: { [WORKSPACE]: { rows } },
  };

  // SAFETY: a delivery reads only the entries a snapshot holds, and this one holds its version and the automations slice.
  return held as AppStateSnapshot;
}

function laid(
  held: AppStateSnapshot,
  next: AppStateSnapshot,
): readonly AutomationSummary[] | undefined {
  const delivery = appStateDelivery(held, next);
  const now = delivery === undefined ? held : withAppStateDelivery(held, delivery);

  return now[LIVE_READ.AUTOMATIONS][WORKSPACE]?.rows;
}

type ThreadRead = AppHostRead<AppManagerChatThread>;

function reply(id: string): ManagerChatLiveMessage {
  // SAFETY: a delivery reads a row only by its id and its identity, so the other fields of the message are never read.
  return { id } as ManagerChatLiveMessage;
}

function threadSnapshot(version: number, read: ThreadRead): AppStateSnapshot {
  const held: Partial<AppStateSnapshot> = {
    version,
    [LIVE_READ.MANAGER_CHAT_THREAD]: { "agent-1": { "root-1": read } },
  };

  // SAFETY: a delivery reads only the entries a snapshot holds, and this one holds its version and the threads slice.
  return held as AppStateSnapshot;
}

function threadLaid(sent: ThreadRead, next: ThreadRead): ThreadRead | undefined {
  const held = threadSnapshot(1, sent);
  const delivery = appStateDelivery(held, threadSnapshot(2, next));
  const now = delivery === undefined ? held : withAppStateDelivery(held, delivery);

  return now[LIVE_READ.MANAGER_CHAT_THREAD]["agent-1"]?.["root-1"];
}

function movedRows(sent: TaskListParts, next: TaskListParts): readonly object[] | undefined {
  return taskListDelivery(sent, next, 1)?.moved?.flatMap((move) =>
    "rows" in move ? move.rows : [],
  );
}

describe("appStateDelivery", () => {
  it("hands each window the rows that moved since its own last delivery", () => {
    const [one, two] = [automation("one", "One"), automation("two", "Two")];
    const [oneRenamed, twoRenamed] = [automation("one", "One 2"), automation("two", "Two 2")];
    const base = snapshot(1, [one, two]);
    const first = snapshot(2, [oneRenamed, two]);
    const second = snapshot(3, [oneRenamed, twoRenamed]);

    expect(laid(base, first)).toEqual([oneRenamed, two]);
    expect(laid(base, second)).toEqual([oneRenamed, twoRenamed]);
    expect(laid(first, second)).toEqual([oneRenamed, twoRenamed]);
  });

  it("hands a window how a read stands as well as the rows it holds", () => {
    // SAFETY: a delivery reads a thread's rows and passes its other fields through, so the rest are left out.
    const rows = { messages: [reply("one")] } as AppManagerChatThread;
    const grown = { ...rows, messages: [reply("two"), ...rows.messages] };
    const stored: ThreadRead = { rows, kept: true };
    const unanswered: ThreadRead = { rows, kept: true, failed: true };

    expect(threadLaid(stored, unanswered)).toStrictEqual(unanswered);
    expect(threadLaid(unanswered, stored)).toStrictEqual(stored);
    expect(threadLaid(stored, { rows })).toStrictEqual({ rows });
    expect(threadLaid(unanswered, { rows: grown })).toStrictEqual({ rows: grown });
    expect(threadLaid(unanswered, stored)?.rows).toBe(rows);
  });
});

describe("taskListDelivery", () => {
  it("hands each window the parts that moved since its own last delivery", () => {
    const [a, b] = [agent("a", "A"), agent("b", "B")];
    const [aRenamed, bRenamed] = [agent("a", "A 2"), agent("b", "B 2")];
    const base: TaskListParts = { tasks: [], taskAgents: [a, b] };
    const first: TaskListParts = { tasks: [], taskAgents: [aRenamed, b] };
    const second: TaskListParts = { tasks: [], taskAgents: [aRenamed, bRenamed] };

    expect(movedRows(base, first)).toEqual([aRenamed]);
    expect(movedRows(base, second)).toEqual([aRenamed, bRenamed]);
  });
});

describe("withoutPanelReads", () => {
  it("hands a side window none of the pool's rows", () => {
    const held: Partial<AppStateSnapshot> = {
      version: 1,
      [LIVE_READ.POOL_ROWS]: { inboxThread: { agent: { "agent-1": { rows: [] } } } },
    };

    // SAFETY: a side window's document is the held document less the panel's reads, and this one holds only its version and the pool's rows.
    const side = withoutPanelReads(held as AppStateSnapshot);

    expect(side[LIVE_READ.POOL_ROWS]).toEqual({});
  });
});
