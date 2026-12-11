import { describe, expect, it } from "vitest";
import { SEARCH_SCOPE, SEARCH_SECTION, searchFoundTasks } from "./search-found-model.js";
import type { TaskSummary } from "./task-wire.js";

function task(name: string, updatedAt: number): TaskSummary {
  return {
    id: name,
    workspaceId: "workspace",
    name,
    createdAt: updatedAt,
    updatedAt,
    repository: null,
  };
}

describe("searchFoundTasks", () => {
  it("draws the best match of a one-letter query even when it is the least recent of many", () => {
    const busy = Array.from({ length: 60 }, (_, n) => task(`Fix sessions ${n}`, 1_000 + n));
    const best = task("Sync cursor", 1);

    const { found, drawn } = searchFoundTasks({
      tasks: [...busy, best],
      workspaceId: "workspace",
      workspaceName: undefined,
      query: "s",
    });

    expect(found).toHaveLength(61);
    expect(drawn[0]?.name).toBe("Sync cursor");
  });
});

describe("search section and scope order", () => {
  it("lists Agents, Activity (Inbox), Settings, Automations, Tasks, People in usage order", () => {
    expect(Object.values(SEARCH_SECTION)).toEqual([
      SEARCH_SECTION.AGENTS,
      SEARCH_SECTION.INBOX,
      SEARCH_SECTION.SETTINGS,
      SEARCH_SECTION.AUTOMATIONS,
      SEARCH_SECTION.TASKS,
      SEARCH_SECTION.PEOPLE,
    ]);

    expect(Object.values(SEARCH_SCOPE)).toEqual([
      SEARCH_SCOPE.ALL,
      SEARCH_SCOPE.AGENTS,
      SEARCH_SCOPE.INBOX,
      SEARCH_SCOPE.SETTINGS,
      SEARCH_SCOPE.AUTOMATIONS,
      SEARCH_SCOPE.TASKS,
      SEARCH_SCOPE.PEOPLE,
    ]);
  });
});
