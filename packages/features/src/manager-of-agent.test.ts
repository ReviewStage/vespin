import { expect, test } from "vitest";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "./manager-face.js";
import { managerOfAgent } from "./manager-of-agent.js";

/** An agent works under its task's Manager, else the Manager that started it, else none. Synthetic ids. */

const TASK_MANAGER = "00000000-0000-4000-8000-00000000aaaa";
const STARTER_MANAGER = "00000000-0000-4000-8000-00000000bbbb";
const CODER = "00000000-0000-4000-8000-00000000cccc";
const MANAGED_TASK = "11111111-0000-4000-8000-000000000001";
const UNMANAGED_TASK = "11111111-0000-4000-8000-000000000002";
const FACE = { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.BLUE };

const TASKS = new Map([
  [MANAGED_TASK, { manager: { agentId: TASK_MANAGER, name: "Release", face: FACE } }],
  [UNMANAGED_TASK, {}],
]);

const MANAGERS = new Set([TASK_MANAGER, STARTER_MANAGER]);

test.each([
  {
    case: "its task's Manager, over the Manager that started it",
    agent: { taskId: MANAGED_TASK, startedByAgentId: STARTER_MANAGER },
    expected: TASK_MANAGER,
  },
  {
    case: "the Manager that started it, on a task under none",
    agent: { taskId: UNMANAGED_TASK, startedByAgentId: STARTER_MANAGER },
    expected: STARTER_MANAGER,
  },
  {
    case: "none, where a coder started it on a task under none",
    agent: { taskId: UNMANAGED_TASK, startedByAgentId: CODER },
    expected: undefined,
  },
])("an agent works under $case", ({ agent, expected }) => {
  expect(managerOfAgent(agent, TASKS, MANAGERS)).toBe(expected);
});
