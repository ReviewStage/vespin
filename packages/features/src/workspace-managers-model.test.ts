import assert from "node:assert/strict";
import { it, test } from "vitest";
import { AGENT_KIND, AGENT_STATUS, MANAGER_ROLE } from "./agent-wire.js";
import {
  agentPinsWith,
  chiefOfStaffOf,
  MANAGER_SORT,
  type ManagerSort,
  sortedManagers,
  workspaceManagersOf,
} from "./workspace-managers-model.js";

/**
 * workspace-managers-model.test.ts -- the workspace's Managers, as the
 * desktop's sidebar and the iOS app's DMs tab and Search list them: its
 * unarchived agents of kind `manager` on no task, newest started first;
 * and the same Managers sorted as a reader chose. Synthetic ids.
 */

const HERE = "workspace-here";

function agent(
  id: string,
  fields: {
    readonly createdAt: number;
    readonly manager?: boolean;
    readonly taskId?: string | null;
    readonly workspaceId?: string;
    readonly archivedAt?: number;
    readonly chiefOfStaffFor?: string;
  },
) {
  return {
    id,
    createdAt: fields.createdAt,
    taskId: fields.taskId ?? null,
    workspaceId: fields.workspaceId ?? HERE,
    ...(fields.manager === false ? undefined : { kind: AGENT_KIND.MANAGER }),
    ...(fields.archivedAt === undefined ? undefined : { archivedAt: fields.archivedAt }),
    ...(fields.chiefOfStaffFor === undefined
      ? undefined
      : {
          managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
          startedBy: { userId: fields.chiefOfStaffFor, name: "Member" },
        }),
  };
}

test("lists the workspace's unarchived Managers alone, newest started first", () => {
  const listed = [
    agent("older", { createdAt: 1 }),
    agent("newer", { createdAt: 3 }),
    agent("archived", { createdAt: 4, archivedAt: 5 }),
    agent("elsewhere", { createdAt: 6, workspaceId: "workspace-other" }),
    agent("coder", { createdAt: 7, manager: false }),
    agent("on-a-task", { createdAt: 8, taskId: "task-1" }),
    agent("chief-of-staff", { createdAt: 9, chiefOfStaffFor: "member-ada" }),
  ];

  assert.deepEqual(
    workspaceManagersOf(listed, HERE).map((each) => each.id),
    ["newer", "older"],
  );
});

test("finds the Chief of Staff serving a member in a workspace, and none for a member it does not serve", () => {
  const listed = [
    agent("shared", { createdAt: 1 }),
    agent("adas-elsewhere", {
      createdAt: 2,
      workspaceId: "workspace-other",
      chiefOfStaffFor: "member-ada",
    }),
    agent("deans", { createdAt: 3, chiefOfStaffFor: "member-dean" }),
    agent("adas", { createdAt: 4, chiefOfStaffFor: "member-ada" }),
  ];

  assert.equal(chiefOfStaffOf(listed, HERE, "member-ada")?.id, "adas");
  assert.equal(chiefOfStaffOf(listed, HERE, "member-grace"), undefined);
});

/** Three Managers whose name, start, and last move each order them apart: Charlie started first and moved last; Bravo, at work, started last. */
const SORTED = [
  {
    ...agent("charlie", { createdAt: 1 }),
    title: "Charlie",
    status: AGENT_STATUS.COMPLETED,
    runStartedAt: 8,
    settledAt: 9,
  },
  {
    ...agent("alpha", { createdAt: 2 }),
    title: "alpha",
    status: AGENT_STATUS.COMPLETED,
    runStartedAt: 3,
    settledAt: 4,
  },
  {
    ...agent("bravo", { createdAt: 5 }),
    title: "Bravo",
    status: AGENT_STATUS.RUNNING,
    runStartedAt: 6,
  },
];

it.each<[ManagerSort, readonly string[]]>([
  [MANAGER_SORT.RECENT_ACTIVITY, ["charlie", "bravo", "alpha"]],
  [MANAGER_SORT.NAME, ["alpha", "bravo", "charlie"]],
  [MANAGER_SORT.CREATED, ["bravo", "alpha", "charlie"]],
])("sorted by %s", (sort, ids) => {
  assert.deepEqual(
    sortedManagers(SORTED, sort).map((each) => each.id),
    ids,
  );
});

it("stands a Manager pressed pinned among the pins and leaves one pressed unpinned out, while the read still holds the pins before", () => {
  const read = [{ agentId: "manager-old", taskId: null, pinnedAt: 1_000 }];

  const pending = new Map([
    ["manager-new", { pinned: true, taskId: null, at: 2_000 }],
    ["manager-old", { pinned: false, taskId: null, at: 2_000 }],
  ]);

  assert.deepEqual(
    agentPinsWith(read, pending).map(({ agentId }) => agentId),
    ["manager-new"],
  );
});
