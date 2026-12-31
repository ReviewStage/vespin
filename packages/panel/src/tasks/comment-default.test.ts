// @vitest-environment jsdom

import { AGENT_KIND, AGENT_STATUS, type AgentSummary } from "@repo/features/agent-wire";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import type { TaskSummary } from "@repo/features/task-wire";
import { DESCRIPTION_COMMENT_CALL_FAILURE } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { taskListFollowing } from "@repo/host/task-list-following";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { PanelHostData } from "../host-data.js";
import { fakeActPort } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { testQueryClientNow, withQueryClient } from "../testing/copy-feedback.js";
import { DOCUMENT_TASK } from "../testing/document-task.js";
import { listedAgent } from "../testing/tasks-control.js";
import { CommentsTo } from "./comment-recipients.js";
import { useDescriptionComments } from "./use-description-comments.js";

const { description: _description, ...LISTED } = DOCUMENT_TASK;

const TASK: TaskSummary = LISTED;

const PAGE_ID = "7c2e9a41-3b5d-4f6e-8a1c-9d0b2e4f6a85";

const FACE = { character: MANAGER_FACE_CHARACTER.GHOST, color: MANAGER_FACE_COLOR.BLUE };

const MANAGER_NAME = "Release manager";

const MANAGER: AgentSummary = {
  id: "11111111-1111-4111-8111-111111111111",
  taskId: null,
  kind: AGENT_KIND.MANAGER,
  face: FACE,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: MANAGER_NAME,
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
};

function coder(id: string, title: string, createdAt: number): AgentSummary {
  const { kind: _kind, face: _face, ...agent } = MANAGER;

  return { ...agent, id, title, createdAt, taskId: TASK.id };
}

const SHOWER = coder("22222222-2222-4222-8222-222222222222", "Page writer", 2);

const NEWEST = coder("33333333-3333-4333-8333-333333333333", "Newest agent", 3);

const ARCHIVED_MANAGER = { ...MANAGER, archivedAt: 5 };

const MANAGED: TaskSummary = {
  ...TASK,
  manager: { agentId: MANAGER.id, name: MANAGER_NAME, face: FACE },
};

const DESCRIPTION = { taskId: TASK.id } as const;

const PAGE = { taskId: TASK.id, pageId: PAGE_ID } as const;

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
});

function Comment({
  subject,
  shownBy,
}: {
  subject: typeof DESCRIPTION | typeof PAGE;
  shownBy: string | undefined;
}): React.JSX.Element | null {
  const control = useDescriptionComments(subject, true, undefined, shownBy);

  if (control === undefined) return null;

  return createElement(
    "button",
    {
      type: "button",
      onClick: () =>
        void control.start({
          clientKey: "key",
          page: { id: PAGE_ID, version: 1 },
          words: "Why three steps?",
        }),
    },
    createElement(CommentsTo, { control, comments: [{ words: "Why three steps?" }] }),
  );
}

test.each([
  { on: "a description", subject: DESCRIPTION, names: MANAGER_NAME, to: MANAGER.id },
  { on: "a page", subject: PAGE, shownBy: SHOWER.id, names: MANAGER_NAME, to: MANAGER.id },
  { on: "a description with no manager", subject: DESCRIPTION, task: TASK },
  {
    on: "a page with no manager",
    subject: PAGE,
    task: TASK,
    shownBy: SHOWER.id,
    names: SHOWER.title,
  },
  {
    on: "a description whose manager is archived",
    subject: DESCRIPTION,
    manager: ARCHIVED_MANAGER,
  },
  {
    on: "a page whose manager is archived",
    subject: PAGE,
    manager: ARCHIVED_MANAGER,
    shownBy: SHOWER.id,
    names: SHOWER.title,
  },
])(
  "a comment on $on names $names and asks the service for $to",
  async ({ subject, task = MANAGED, manager = MANAGER, shownBy, names, to }) => {
    const sent: unknown[] = [];
    handState({});
    fakeActPort({
      [ACT_KIND.TASKS_COMMENT_START]: ({ start }) => {
        sent.push(start.to);

        return Promise.resolve({ failure: DESCRIPTION_COMMENT_CALL_FAILURE.UNANSWERED });
      },
    });
    const following = taskListFollowing();
    following.write(1, {
      tasks: [task],
      taskAgents: [manager, SHOWER, NEWEST].map((agent) => listedAgent(agent)),
    });
    const container = document.createElement("div");
    root = createRoot(container);

    await act(async () =>
      root?.render(
        withQueryClient(
          createElement(PanelHostData, {
            client: testQueryClientNow(),
            taskList: following.collections,
            children: createElement(Comment, { subject, shownBy }),
          }),
        ),
      ),
    );

    expect(container.querySelector("[data-comment-to]")?.textContent).toBe(
      names === undefined ? undefined : `To${names}`,
    );

    await act(async () => container.querySelector("button")?.click());
    expect(sent).toEqual([to]);
  },
);
