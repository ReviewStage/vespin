import { expect, test } from "vitest";
import {
  memoriesListed,
  memoryKeeper,
  memorySavedLine,
  memorySourceDoor,
  memoryUseLine,
} from "./memory-list-model.js";
import type { MemorySummary } from "./memory-wire.js";
import { FORMER_PEOPLE_KEY, peopleCounted } from "./people-filter-model.js";
import { WORKSPACE_ROLE } from "./workspace-wire.js";

const HOUR = 3_600_000;
const NOW = 100 * 24 * HOUR;

const DEAN = { userId: "user-dean", name: "Dean" };
const CHARLES = { userId: "user-charles", name: "Charles" };
const GONE = { userId: "user-gone", name: "Ada" };

const PEOPLE = {
  readerId: DEAN.userId,
  members: [DEAN, CHARLES].map((person) => ({
    ...person,
    email: `${person.userId}@example.com`,
    role: WORKSPACE_ROLE.MEMBER,
  })),
  former: undefined,
};

function memory(id: string, over: Partial<MemorySummary> = {}): MemorySummary {
  return {
    id,
    text: `Fact ${id}`,
    keptBy: DEAN,
    forgettable: true,
    createdAt: NOW - 2 * HOUR,
    updatedAt: NOW - 2 * HOUR,
    source: null,
    recalls30d: 0,
    lastRecalledAt: null,
    ...over,
  };
}

const ids = (memories: readonly MemorySummary[]) => memories.map(({ id }) => id);

test("groups pinned memories apart, and narrows both groups by words and by person", () => {
  const memories = [
    memory("a"),
    memory("b", { keptBy: CHARLES, pinned: true }),
    memory("c", { keptBy: CHARLES, recalls30d: 2 }),
    memory("d", { keptBy: GONE }),
    memory("e", { keptBy: null }),
  ];

  const listed = (found: readonly string[], kept: readonly string[]) => {
    const { pinned, other } = memoriesListed(memories, PEOPLE, found, new Set(kept));

    return [ids(pinned), ids(other)];
  };

  expect(listed([], [])).toEqual([["b"], ["c", "a", "d", "e"]]);
  expect(listed(["charles"], [])).toEqual([["b"], ["c"]]);
  expect(listed(["dean"], [])).toEqual([[], ["a"]]);
  expect(listed(["deleted"], [])).toEqual([[], ["e"]]);
  expect(listed([], [DEAN.userId])).toEqual([[], ["a"]]);
  expect(listed([], [FORMER_PEOPLE_KEY])).toEqual([[], ["d", "e"]]);

  expect(
    peopleCounted(memories.map((each) => memoryKeeper(each, PEOPLE))).map(({ label, count }) => [
      label,
      count,
    ]),
  ).toEqual([
    ["Me", 1],
    ["Charles", 2],
    ["Former members", 2],
  ]);
});

test("says who saved a memory, where it came from, and how often it is recalled", () => {
  const source = { agentId: "agent-1", messageId: null, taskId: "task-1", taskName: "Invites" };
  const managerSource = { agentId: "agent-2", messageId: null, name: "Releases" };

  const saved = (over: Partial<MemorySummary>) => {
    const each = memory("a", over);

    return memorySavedLine(each, memoryKeeper(each, PEOPLE), NOW);
  };

  expect(saved({})).toBe("Saved 2h ago by You");
  expect(saved({ keptBy: CHARLES, source })).toBe("Saved 2h ago by Charles from Invites");
  expect(saved({ keptBy: null, managerSource })).toBe(
    "Saved 2h ago by Deleted account via Releases",
  );

  expect(memoryUseLine(memory("a"), NOW)).toBe("Never recalled");
  expect(memoryUseLine(memory("a", { lastRecalledAt: NOW - HOUR }), NOW)).toBe(
    "No recalls · Last 1h ago",
  );
  expect(memoryUseLine(memory("a", { recalls30d: 1, lastRecalledAt: NOW - HOUR }), NOW)).toBe(
    "1 recall · Last 1h ago",
  );
});

test("opens a memory's source at the message that saved it, or at its task or Manager", () => {
  const source = { agentId: "agent-1", messageId: "line-1", taskId: "task-1", taskName: "Invites" };
  const managerSource = { agentId: "agent-2", messageId: null, name: "Releases" };
  const opens = (over: Partial<MemorySummary>) => memorySourceDoor(memory("a", over), "acme");

  expect(opens({})).toBeUndefined();
  expect(opens({ source })).toEqual({
    label: "Open task",
    address: "https://vespin.dev/acme/task/task-1/agent/agent-1/message/line-1",
  });
  expect(opens({ source: { ...source, messageId: null } })?.address).toBe(
    "https://vespin.dev/acme/task/task-1",
  );
  expect(opens({ managerSource })).toEqual({
    label: "Open agent",
    address: "https://vespin.dev/acme/agent/agent-2",
  });
});
