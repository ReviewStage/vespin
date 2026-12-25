// @vitest-environment jsdom

import { AGENT_KIND, AGENT_STATUS, type AgentSummary } from "@repo/features/agent-wire";
import {
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_ENTRY,
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import { LINK_DESTINATION, type ReadLink } from "@repo/features/link-grammar";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import { taskListFollowing } from "@repo/host/task-list-following";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { TaskListCollectionsProvider } from "../task-list-collections.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { listedAgent } from "../testing/tasks-control.js";
import { COMMENTS_FILTER } from "./comment-focus.js";
import { MediaComments } from "./description-comments.js";
import { OpenLinkProvider } from "./use-open-link.js";

const MANAGER: AgentSummary = {
  id: "agent-manager",
  taskId: null,
  kind: AGENT_KIND.MANAGER,
  face: { character: MANAGER_FACE_CHARACTER.GHOST, color: MANAGER_FACE_COLOR.BLUE },
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Bug Fixer",
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
};

const WRITER: AgentSummary = {
  id: "agent-report",
  taskId: "task-report",
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Report writer",
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
};

const THREAD: DescriptionCommentThread = {
  id: "0f9b5f6e-6a8e-4c51-9a0e-2c1f2f0b7a11",
  scope: DESCRIPTION_COMMENT_SCOPE.MEDIA,
  quote: "",
  section: "",
  status: DESCRIPTION_COMMENT_STATUS.OPEN,
  entries: [MANAGER, WRITER].map((agent, index) => ({
    id: `entry-${agent.id}`,
    kind: DESCRIPTION_COMMENT_ENTRY.COMMENT,
    writer: { actor: DESCRIPTION_COMMENT_ACTOR.AGENT, agentId: agent.id },
    words: "Moved the button.",
    at: index + 1,
  })),
  createdAt: 1,
  updatedAt: 2,
  revision: 1,
};

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
});

test("a Manager's and an agent's replies on a picture opened outside a task show their names and marks and open them", () => {
  const container = document.createElement("div");
  root = createRoot(container);
  const opened: ReadLink[] = [];
  const following = taskListFollowing();
  following.write(1, { tasks: [], taskAgents: [listedAgent(MANAGER), listedAgent(WRITER)] });

  act(() =>
    root?.render(
      withQueryClient(
        createElement(TaskListCollectionsProvider, {
          collections: following.collections,
          children: createElement(
            OpenLinkProvider,
            { value: (link: ReadLink) => opened.push(link) },
            createElement(MediaComments, {
              control: {
                taskId: undefined,
                mediaId: "media-1",
                threads: [THREAD],
                read: true,
                failed: false,
                onRetry: () => undefined,
                notes: new Map(),
                start: () => Promise.reject(new Error("No comment is started here.")),
                act: () => Promise.resolve(true),
              },
              doors: { agents: undefined, me: "user-1" },
              open: THREAD.id,
              filter: COMMENTS_FILTER.OPEN,
              onFilter: () => undefined,
              onOpen: () => undefined,
            }),
          ),
        }),
      ),
    ),
  );

  const names = [...container.querySelectorAll<HTMLElement>("[data-actor-ref]")];
  expect(names.map((name) => name.textContent)).toEqual(["Bug Fixer", "Report writer"]);
  expect(container.querySelector(".ui-manager-face")).not.toBeNull();

  act(() => {
    for (const name of names) name.click();
  });

  expect(opened.map((link) => link.place)).toEqual([
    { kind: LINK_DESTINATION.AGENT, agentId: MANAGER.id },
    { kind: LINK_DESTINATION.AGENT, taskId: "task-report", agentId: WRITER.id },
  ]);
});

test("media comment headers render a cropped region thumbnail instead of the filename and use Show on image", () => {
  const container = document.createElement("div");
  root = createRoot(container);
  const following = taskListFollowing();
  following.write(1, { tasks: [], taskAgents: [listedAgent(WRITER)] });
  const focused: DescriptionCommentThread[] = [];

  const thread: DescriptionCommentThread = {
    ...THREAD,
    quote: "Settings → Agents waiting.png",
    media: {
      id: "media-1",
      region: { x: 0.15, y: 0.2, width: 0.5, height: 0.4 },
    },
  };

  act(() =>
    root?.render(
      withQueryClient(
        createElement(TaskListCollectionsProvider, {
          collections: following.collections,
          children: createElement(MediaComments, {
            control: {
              taskId: undefined,
              mediaId: "media-1",
              threads: [thread],
              read: true,
              failed: false,
              onRetry: () => undefined,
              notes: new Map(),
              start: () => Promise.reject(new Error("No comment is started here.")),
              act: () => Promise.resolve(true),
            },
            doors: { agents: undefined, me: "user-1" },
            mediaSrc: "data:image/png;base64,iVBORw0KGgo=",
            open: undefined,
            filter: COMMENTS_FILTER.OPEN,
            onFilter: () => undefined,
            onOpen: (next) => {
              if (next !== undefined) focused.push(next);
            },
          }),
        }),
      ),
    ),
  );

  expect(container.textContent).not.toContain("Settings → Agents waiting.png");

  const thumbButton = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
    (button) => button.getAttribute("aria-label") === "Show on image",
  );

  expect(thumbButton).not.toBeUndefined();
  expect(thumbButton?.querySelector("img")?.getAttribute("src")).toBe(
    "data:image/png;base64,iVBORw0KGgo=",
  );

  act(() => thumbButton?.click());
  expect(focused.map((each) => each.id)).toEqual([thread.id]);
});

test("media comments without mediaSrc omit the filename quote fallback", () => {
  const container = document.createElement("div");
  root = createRoot(container);
  const following = taskListFollowing();
  following.write(1, { tasks: [], taskAgents: [listedAgent(WRITER)] });

  const thread: DescriptionCommentThread = {
    ...THREAD,
    quote: "Settings → Agents waiting.png",
    media: {
      id: "media-1",
      region: { x: 0.15, y: 0.2, width: 0.5, height: 0.4 },
    },
  };

  act(() =>
    root?.render(
      withQueryClient(
        createElement(TaskListCollectionsProvider, {
          collections: following.collections,
          children: createElement(MediaComments, {
            control: {
              taskId: undefined,
              mediaId: "media-1",
              threads: [thread],
              read: true,
              failed: false,
              onRetry: () => undefined,
              notes: new Map(),
              start: () => Promise.reject(new Error("No comment is started here.")),
              act: () => Promise.resolve(true),
            },
            doors: { agents: undefined, me: "user-1" },
            open: undefined,
            filter: COMMENTS_FILTER.OPEN,
            onFilter: () => undefined,
            onOpen: () => undefined,
          }),
        }),
      ),
    ),
  );

  expect(container.textContent).not.toContain("Settings → Agents waiting.png");

  const showButton = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
    (button) =>
      button.getAttribute("aria-label") === "Show on image" ||
      button.getAttribute("aria-label") === "Show in the description",
  );

  expect(showButton).toBeUndefined();
});

test("a reply on a picture names who gets it, and says when an archived agent won't", () => {
  const container = document.createElement("div");
  root = createRoot(container);
  const following = taskListFollowing();
  following.write(1, {
    tasks: [],
    taskAgents: [listedAgent(MANAGER), listedAgent({ ...WRITER, archivedAt: 5 })],
  });

  act(() =>
    root?.render(
      withQueryClient(
        createElement(TaskListCollectionsProvider, {
          collections: following.collections,
          children: createElement(MediaComments, {
            control: {
              taskId: undefined,
              mediaId: "media-1",
              shownBy: MANAGER.id,
              threads: [THREAD],
              read: true,
              failed: false,
              onRetry: () => undefined,
              notes: new Map(),
              start: () => Promise.reject(new Error("No comment is started here.")),
              act: () => Promise.resolve(true),
            },
            doors: { agents: undefined, me: "user-1" },
            open: THREAD.id,
            filter: COMMENTS_FILTER.OPEN,
            onFilter: () => undefined,
            onOpen: () => undefined,
          }),
        }),
      ),
    ),
  );

  expect(container.querySelector("[data-comment-to]")?.textContent).toBe(
    "ToBug FixerReport writerArchived, won't get this",
  );
});
