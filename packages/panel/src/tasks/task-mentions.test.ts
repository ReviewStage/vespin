// @vitest-environment jsdom

import { AGENT_KIND, AGENT_STATUS, type ListedAgent } from "@repo/features/agent-wire";
import type { PagePlace } from "@repo/features/page-wire";
import type { TaskSummary } from "@repo/features/task-wire";
import { taskListFollowing } from "@repo/host/task-list-following";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { LinkWorkspaceProvider } from "../copy-link-item.js";
import { TaskListCollectionsProvider } from "../task-list-collections.js";
import {
  PagePlaceMentions,
  SharedMentionsProvider,
  TaskMentions,
  type TaskMentionsValue,
  useMentionDoors,
  useTaskMentions,
} from "./task-mentions.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const WORKSPACE = { id: "workspace-personal", slug: "ada" } as const;

const TASK: TaskSummary = {
  id: "0f6a2c4e-8b1d-4e3f-9a57-1c2b3d4e5f60",
  workspaceId: WORKSPACE.id,
  name: "Teammate invitations",
  createdAt: 1,
  updatedAt: 1,
  repository: "ada/relay",
};

const MANAGER: ListedAgent = {
  id: "81e2a425-6d3f-4a07-92df-9eafb0c1d2e8",
  taskId: null,
  workspaceId: WORKSPACE.id,
  repository: "ada/relay",
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Release manager",
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
  kind: AGENT_KIND.MANAGER,
};

const AROUND: TaskMentionsValue = {
  holder: { taskId: "5d1c8e2a-4b7f-4a9e-8c3d-2f6a1b0e9d7c" },
  taskName: "Billing usage alerts",
  workspace: WORKSPACE.slug,
  repository: "ada/billing",
  text: () => "",
  doors: {
    holder: { taskId: "5d1c8e2a-4b7f-4a9e-8c3d-2f6a1b0e9d7c" },
    place: { workspace: WORKSPACE.slug, repository: "ada/billing" },
    anchors: new Set(),
    onOpenTask: () => undefined,
    onOpenFile: undefined,
  },
};

let unmount: (() => void) | undefined;

afterEach(() => {
  unmount?.();
  unmount = undefined;
});

function mentionsOnPage(place: PagePlace, around: (page: ReactNode) => ReactNode) {
  const following = taskListFollowing();
  following.write(1, { tasks: [TASK], taskAgents: [MANAGER] });
  let seen: TaskMentionsValue | undefined;

  function Composer(): null {
    seen = useTaskMentions();

    return null;
  }

  const root = createRoot(document.createElement("div"));
  unmount = () => act(() => root.unmount());

  act(() =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(TaskListCollectionsProvider, {
          collections: following.collections,
          children: around(
            createElement(PagePlaceMentions, { place, children: createElement(Composer) }),
          ),
        }),
      ),
    ),
  );

  return seen;
}

function inInbox(page: ReactNode): ReactNode {
  return createElement(SharedMentionsProvider, {
    workspace: WORKSPACE,
    workspaces: [WORKSPACE],
    naming: { typedNames: new Map(), models: undefined },
    me: undefined,
    onOpenTask: () => undefined,
    children: page,
  });
}

test("a page opened from the Inbox gives its comment composers mentions in the page's own place", () => {
  const managerPage = mentionsOnPage({ agentId: MANAGER.id }, inInbox);

  expect(managerPage?.holder).toBeUndefined();
  expect(managerPage?.doors.place).toEqual({ workspace: WORKSPACE.slug, repository: "ada/relay" });

  const taskPage = mentionsOnPage({ taskId: TASK.id }, inInbox);

  expect(taskPage?.holder).toEqual({ taskId: TASK.id });
  expect(taskPage?.taskName).toBe(TASK.name);
});

test("a page opened in a task keeps the mentions of the task around it", () => {
  const seen = mentionsOnPage({ agentId: MANAGER.id }, (page) =>
    createElement(TaskMentions, { value: AROUND, children: page }),
  );

  expect(seen).toBe(AROUND);
});

test("words drawn outside any task, as on a person's page, look their links up in the page's workspace", () => {
  const following = taskListFollowing();
  let workspace: string | undefined;

  function Words(): null {
    workspace = useMentionDoors().place.workspace;

    return null;
  }

  const root = createRoot(document.createElement("div"));
  unmount = () => act(() => root.unmount());

  act(() =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(TaskListCollectionsProvider, {
          collections: following.collections,
          children: createElement(LinkWorkspaceProvider, {
            value: WORKSPACE.slug,
            children: createElement(Words),
          }),
        }),
      ),
    ),
  );

  expect(workspace).toBe(WORKSPACE.slug);
});
