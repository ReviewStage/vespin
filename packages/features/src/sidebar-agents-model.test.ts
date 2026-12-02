import { expect, test } from "vitest";
import { AGENT_KIND, AGENT_STATUS } from "./agent-wire.js";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "./manager-face.js";
import { type AgentHolds, type GroupedAgent, sidebarAgentGroups } from "./sidebar-agents-model.js";

/** Which group each agent stands in, and which drop off. Synthetic ids. */

const RELEASE = "00000000-0000-4000-8000-00000000aaaa";
const CHIEF_OF_STAFF = "00000000-0000-4000-8000-00000000bbbb";
const MANAGED_TASK = "11111111-0000-4000-8000-000000000001";
const LOOSE_TASK = "11111111-0000-4000-8000-000000000002";
const CHIEF_TASK = "11111111-0000-4000-8000-000000000003";
const FACE = { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.BLUE };

const TASKS = new Map([
  [MANAGED_TASK, { manager: { agentId: RELEASE, name: "Release", face: FACE } }],
  [LOOSE_TASK, {}],
  [CHIEF_TASK, { manager: { agentId: CHIEF_OF_STAFF, name: "Chief of Staff", face: FACE } }],
]);

/** An agent on `taskId`, finished an hour in unless `fields` say otherwise. */
function agent(id: string, taskId: string | null, fields: Partial<GroupedAgent> = {}) {
  return {
    id,
    taskId,
    status: AGENT_STATUS.COMPLETED,
    createdAt: 1,
    settledAt: 3_600_000,
    ...fields,
  } satisfies GroupedAgent;
}

const HOLDS: AgentHolds = {
  unread: (each) => each.id === "unread",
  waiting: new Set(["waiting"]),
  pullRequestOpen: new Set(["reviewing"]),
  shown: "shown",
};

test("an open agent stands under its Manager, else under Other agents, and a finished one drops off", () => {
  const groups = sidebarAgentGroups({
    agents: [
      agent("working", MANAGED_TASK, { status: AGENT_STATUS.RUNNING, runStartedAt: 10 }),
      agent("reviewing", MANAGED_TASK, { settledAt: 20 }),
      agent("started-by-release", LOOSE_TASK, {
        startedByAgentId: RELEASE,
        status: AGENT_STATUS.STARTING,
        runStartedAt: 30,
      }),
      agent("waiting", LOOSE_TASK),
      // Its task's Manager is one the reader cannot see, so its starter, seen, stands for nothing.
      agent("unread", CHIEF_TASK, { startedByAgentId: RELEASE }),
      agent("shown", null),
      agent("done", MANAGED_TASK),
      agent("archived", MANAGED_TASK, { status: AGENT_STATUS.RUNNING, archivedAt: 5 }),
      agent("pinned", MANAGED_TASK, { status: AGENT_STATUS.RUNNING }),
      agent(RELEASE, null, { kind: AGENT_KIND.MANAGER, status: AGENT_STATUS.RUNNING }),
    ],
    // The reader sees Release, not another member's Chief of Staff.
    managerIds: new Set([RELEASE]),
    taskById: TASKS,
    holds: HOLDS,
    apart: new Set(["pinned"]),
  });

  expect(Object.fromEntries(groups.byManager)).toEqual({
    [RELEASE]: [
      expect.objectContaining({ id: "started-by-release" }),
      expect.objectContaining({ id: "reviewing" }),
      expect.objectContaining({ id: "working" }),
    ],
  });

  expect(groups.other.map((each) => each.id).toSorted()).toEqual(["shown", "unread", "waiting"]);
});
