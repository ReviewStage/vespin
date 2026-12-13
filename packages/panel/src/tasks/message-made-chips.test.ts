// @vitest-environment jsdom

import { AGENT_STATUS, type AgentSummary } from "@repo/features/agent-wire";
import { MADE_KIND, type MadeThing } from "@repo/features/message-made-model";
import { IDLE_TASKS_VIEW } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { handState } from "../testing/app-state.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { listedAgent } from "../testing/tasks-control.js";
import { MessageMadeChips } from "./message-made-chips.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const WORKSPACE_ID = "workspace-stage";
const TASK_ID = "task-digest";
const AGENT_ID = "agent-docs";
const PULL_URL = "https://github.com/ada/relay/pull/128";

const TASK_NAMES = {
  [TASK_ID]: "Weekly digest email",
  "task-one": "Audit log export",
  "task-two": "Webhook retries",
  "task-1": "First sweep task",
  "task-2": "Second sweep task",
  "task-3": "Third sweep task",
  "task-4": "Fourth sweep task",
  "task-5": "Fifth sweep task",
} as const;

const AGENT_SUMMARY: AgentSummary = {
  id: AGENT_ID,
  taskId: null,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Docs manager",
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
};

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

async function mount(made: readonly MadeThing[] | undefined): Promise<HTMLElement> {
  handState(
    {},
    {
      tasks: {
        ...IDLE_TASKS_VIEW,
        workspaces: [
          {
            id: WORKSPACE_ID,
            slug: "stage",
            name: "Stage",
            role: WORKSPACE_ROLE.OWNER,
            github: null,
          },
        ],
        tasks: Object.entries(TASK_NAMES).map(([id, name]) => ({
          id,
          workspaceId: WORKSPACE_ID,
          name,
          createdAt: 1,
          updatedAt: 1,
          repository: null,
        })),
        taskAgents: [listedAgent(AGENT_SUMMARY, { workspaceId: WORKSPACE_ID })],
      },
    },
  );

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  await act(async () => {
    root.render(withQueryClient(createElement(MessageMadeChips, { made })));
  });
  await settleQueries();

  return container;
}

function taskThing(taskId: string, under?: readonly MadeThing[]): MadeThing {
  return {
    kind: MADE_KIND.TASK,
    taskId,
    workspaceId: WORKSPACE_ID,
    ...(under === undefined ? undefined : { under }),
  };
}

function agentThing(agentId: string): MadeThing {
  return {
    kind: MADE_KIND.AGENT,
    agentId,
    workspaceId: WORKSPACE_ID,
  };
}

test("renders nothing when a message started no drawable items", async () => {
  const drawn = await mount([]);

  expect(drawn.querySelector("[data-message-made]")).toBeNull();
});

test("folds a single started task to its singular count and expands on click", async () => {
  const drawn = await mount([taskThing(TASK_ID)]);
  const toggle = drawn.querySelector("button");

  expect(toggle?.textContent?.trim()).toBe("1 task");
  expect(toggle?.getAttribute("aria-expanded")).toBe("false");
  expect(drawn.textContent).toContain("Started");
  expect(drawn.textContent).not.toContain("Weekly digest email");

  await act(async () => {
    toggle?.click();
  });

  expect(toggle?.getAttribute("aria-expanded")).toBe("true");
  expect(drawn.textContent).toContain("Weekly digest email");
});

test("folds a single started agent to its singular count and expands on click", async () => {
  const drawn = await mount([agentThing(AGENT_ID)]);
  const toggle = drawn.querySelector("button");

  expect(toggle?.textContent?.trim()).toBe("1 agent");
  expect(toggle?.getAttribute("aria-expanded")).toBe("false");
  expect(drawn.textContent).not.toContain("Docs manager");

  await act(async () => {
    toggle?.click();
  });

  expect(toggle?.getAttribute("aria-expanded")).toBe("true");
  expect(drawn.textContent).toContain("Docs manager");
});

test("folds two started items to plural counts and expands on click", async () => {
  const drawn = await mount([taskThing("task-one"), taskThing("task-two")]);
  const toggle = drawn.querySelector("button");

  expect(toggle?.textContent?.trim()).toBe("2 tasks");
  expect(toggle?.getAttribute("aria-expanded")).toBe("false");
  expect(drawn.textContent).not.toContain("Audit log export");
  expect(drawn.textContent).not.toContain("Webhook retries");

  await act(async () => {
    toggle?.click();
  });

  expect(toggle?.getAttribute("aria-expanded")).toBe("true");
  expect(drawn.textContent).toContain("Audit log export");
  expect(drawn.textContent).toContain("Webhook retries");
});

test("folds three started items of mixed kinds and expands to show all pills", async () => {
  const drawn = await mount([
    taskThing(TASK_ID, [
      { kind: MADE_KIND.PULL_REQUEST, url: PULL_URL },
      {
        kind: MADE_KIND.THREAD,
        itemId: "ask-invite",
        title: "Who can withdraw an invite?",
        agentId: AGENT_ID,
        taskId: TASK_ID,
        workspaceId: WORKSPACE_ID,
      },
    ]),
  ]);

  const toggle = drawn.querySelector("button");

  expect(toggle?.textContent?.trim()).toBe("1 task, 1 PR, 1 ask");
  expect(toggle?.getAttribute("aria-expanded")).toBe("false");
  expect(drawn.textContent).not.toContain("Weekly digest email");
  expect(drawn.textContent).not.toContain("#128");
  expect(drawn.textContent).not.toContain("Who can withdraw an invite?");

  await act(async () => {
    toggle?.click();
  });

  expect(toggle?.getAttribute("aria-expanded")).toBe("true");
  expect(drawn.textContent).toContain("Weekly digest email");
  expect(drawn.textContent).toContain("#128");
  expect(drawn.textContent).toContain("Who can withdraw an invite?");
});

test("folds five started tasks behind counts and paginates past four lines", async () => {
  const drawn = await mount([
    taskThing("task-1"),
    taskThing("task-2"),
    taskThing("task-3"),
    taskThing("task-4"),
    taskThing("task-5"),
  ]);

  const toggle = drawn.querySelector("button");

  expect(toggle?.textContent?.trim()).toBe("5 tasks");
  expect(toggle?.getAttribute("aria-expanded")).toBe("false");

  await act(async () => {
    toggle?.click();
  });

  expect(toggle?.getAttribute("aria-expanded")).toBe("true");
  expect(drawn.textContent).toContain("First sweep task");
  expect(drawn.textContent).toContain("Fourth sweep task");
  expect(drawn.textContent).not.toContain("Fifth sweep task");

  const moreButton = [...drawn.querySelectorAll("button")].find((button) =>
    button.textContent?.includes("Show 1 more"),
  );

  expect(moreButton).toBeDefined();
  await act(async () => {
    moreButton?.click();
  });

  expect(drawn.textContent).toContain("Fifth sweep task");
  expect(drawn.textContent).toContain("Show less");
});
