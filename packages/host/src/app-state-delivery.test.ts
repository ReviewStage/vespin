import type { ListedAgent } from "@repo/features/agent-wire";
import type { AutomationSummary } from "@repo/features/automation-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import type { TaskListParts } from "@repo/features/tasks-view";
import { describe, expect, it } from "vitest";
import {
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
