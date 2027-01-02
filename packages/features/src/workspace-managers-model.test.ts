import assert from "node:assert/strict";
import { test } from "vitest";
import { AGENT_KIND, MANAGER_ROLE } from "./agent-wire.js";
import {
  managerChoicesOf,
  managersFirst,
  taskManagerChoicesOf,
  workspaceManagersOf,
} from "./workspace-managers-model.js";

const WORKSPACE = "workspace-a";

function manager(id: string, createdAt: number) {
  return {
    id,
    kind: AGENT_KIND.MANAGER,
    taskId: null,
    workspaceId: WORKSPACE,
    createdAt,
  };
}

test("a task may be put under the reader's own Chief of Staff, as the service admits one, though the workspace's shared Managers leave it out", () => {
  const chief = { ...manager("chief", 1), managerRole: MANAGER_ROLE.CHIEF_OF_STAFF };
  const shared = manager("shared", 2);
  const listed = [shared, chief];

  assert.deepEqual(
    managerChoicesOf(listed, WORKSPACE).map((agent) => agent.id),
    ["chief", "shared"],
  );
  assert.deepEqual(
    workspaceManagersOf(listed, WORKSPACE).map((agent) => agent.id),
    ["shared"],
  );
});

test("the Chief of Staff, then the other Managers, lead agents that keep their order", () => {
  const chief = { ...manager("chief", 1), managerRole: MANAGER_ROLE.CHIEF_OF_STAFF };
  const shared = manager("shared", 2);
  const onTask = { id: "work", taskId: "task-1" };

  const agents = [
    { id: onTask.id, summary: onTask },
    { id: "unknown", summary: undefined },
    { id: shared.id, summary: shared },
    { id: chief.id, summary: chief },
  ];

  assert.deepEqual(
    managersFirst(agents, (agent) => agent.summary).map(({ id }) => id),
    ["chief", "shared", "work", "unknown"],
  );
});

test("a task is offered only the Managers the service lets it move to: a private Manager neither takes a task nor gives one up", () => {
  const chief = {
    ...manager("chief", 1),
    managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
    isPrivate: true,
  };

  const shared = manager("shared", 2);
  const secret = { ...manager("secret", 3), isPrivate: true };
  const other = { ...manager("other", 4), isPrivate: true };
  const choices = [chief, other, secret, shared];

  const offered = (current: typeof secret | typeof chief | undefined) => {
    const { managers, clearable } = taskManagerChoicesOf(choices, current);

    return { ids: managers.map(({ id }) => id), clearable };
  };

  assert.deepEqual(offered(undefined), { ids: ["chief", "shared"], clearable: true });
  assert.deepEqual(offered(chief), { ids: ["chief", "shared"], clearable: true });
  assert.deepEqual(offered(secret), { ids: ["secret"], clearable: false });
});
