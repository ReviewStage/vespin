// @vitest-environment jsdom

import {
  AGENT_KIND,
  AGENT_STATUS,
  type ListedAgent,
  MANAGER_ROLE,
} from "@repo/features/agent-wire";
import {
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_COLOR,
  type ManagerFace,
} from "@repo/features/manager-face";
import type { TaskSummary } from "@repo/features/task-wire";
import { IDLE_TASKS_VIEW, TASKS_READ } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { FAKE_ANSWER, fakeActs } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { settle, withQueryClient } from "../testing/copy-feedback.js";
import { type StandingDoor, useStandingDoor } from "./task-row-parts.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const ACME = {
  id: "workspace-acme",
  name: "Acme",
  slug: "acme",
  role: WORKSPACE_ROLE.MEMBER,
  github: null,
};

const FACE: ManagerFace = {
  character: MANAGER_FACE_CHARACTER.MUG,
  color: MANAGER_FACE_COLOR.GREEN,
};

function managerNamed(id: string, more: Partial<ListedAgent> = {}): ListedAgent {
  return {
    id,
    taskId: null,
    workspaceId: ACME.id,
    repository: null,
    model: "anthropic/claude-opus-5.6",
    effort: "medium",
    title: id,
    createdAt: 1,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
    kind: AGENT_KIND.MANAGER,
    face: FACE,
    ...more,
  };
}

const CHIEF = managerNamed("chief", { managerRole: MANAGER_ROLE.CHIEF_OF_STAFF, isPrivate: true });
const SHARED = managerNamed("shared");
const SECRET = managerNamed("secret", { isPrivate: true });

function taskUnder(manager: ListedAgent): TaskSummary {
  return {
    id: `task-under-${manager.id}`,
    workspaceId: ACME.id,
    name: "Ship the importer",
    createdAt: 1,
    updatedAt: 2,
    repository: null,
    agents: { total: 0, working: 0, pullRequestTotal: 0 },
    manager: { agentId: manager.id, name: manager.id, face: FACE },
  };
}

const OPEN = taskUnder(CHIEF);
const CLOSED = taskUnder(SECRET);

let root: Root | undefined;

let door: StandingDoor | undefined;

function Probe(): null {
  door = useStandingDoor({ typedNamesNow: () => new Map() });

  return null;
}

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  door = undefined;
});

test("a task moves between Managers everyone can open, and a move into or out of a private one is put back unsent", async () => {
  const sent: unknown[] = [];

  fakeActs({
    act: (request) => {
      if (request.kind !== ACT_KIND.TASKS_SET_STANDING) {
        return Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." });
      }

      sent.push([request.payload.taskId, request.payload.managerAgentId]);

      return Promise.resolve({ status: FAKE_ANSWER.DONE, value: true });
    },
  });

  handState(
    {},
    {
      tasks: {
        ...IDLE_TASKS_VIEW,
        listStatus: TASKS_READ.READY,
        workspaces: [ACME],
        tasks: [OPEN, CLOSED],
        taskAgents: [CHIEF, SHARED, SECRET],
      },
    },
  );

  root = createRoot(document.createElement("div"));
  act(() => root?.render(withQueryClient(createElement(Probe))));
  await settle();

  const moved = async (task: TaskSummary, managerAgentId: string | null) => {
    const putBack = vi.fn();
    await act(async () => door?.set(task, { managerAgentId }, putBack));

    return putBack.mock.calls.length;
  };

  expect(await moved(OPEN, SECRET.id)).toBe(1);
  expect(await moved(CLOSED, SHARED.id)).toBe(1);
  expect(await moved(CLOSED, null)).toBe(1);
  expect(sent).toEqual([]);

  expect(await moved(OPEN, SHARED.id)).toBe(0);
  expect(sent).toEqual([[OPEN.id, SHARED.id]]);
});
