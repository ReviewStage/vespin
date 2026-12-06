import { describe, expect, it } from "vitest";
import { searchFoundTasks } from "./search-found-model.js";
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
