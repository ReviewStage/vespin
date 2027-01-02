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
import { PanelHostData } from "../host-data.js";
import { testQueryClientNow, withQueryClient } from "../testing/copy-feedback.js";
import { listedAgent } from "../testing/tasks-control.js";
import { COMMENTS_FILTER } from "./comment-focus.js";
import { MediaComments } from "./description-comments.js";
import type { DescriptionCommentsControl } from "./description-comments-control.js";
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

function drawComments({
  agents,
  mediaSrc,
  shownBy,
  onOpenLink = () => undefined,
  act: acted = () => Promise.resolve(true),
  ...comments
}: {
  readonly agents: readonly AgentSummary[];
  readonly threads: readonly DescriptionCommentThread[];
  readonly mediaSrc?: string;
  readonly shownBy?: string;
  readonly open?: string;
  readonly onOpen?: (thread: DescriptionCommentThread | undefined) => void;
  readonly onOpenLink?: (link: ReadLink) => void;
  readonly act?: DescriptionCommentsControl["act"];
}): HTMLElement {
  const container = document.createElement("div");
  root = createRoot(container);
  const following = taskListFollowing();
  following.write(1, { tasks: [], taskAgents: agents.map((agent) => listedAgent(agent)) });

  act(() =>
    root?.render(
      withQueryClient(
        createElement(PanelHostData, {
          client: testQueryClientNow(),
          taskList: following.collections,
          children: createElement(
            OpenLinkProvider,
            { value: onOpenLink },
            createElement(MediaComments, {
              control: {
                taskId: undefined,
                mediaId: "media-1",
                ...(shownBy === undefined ? undefined : { shownBy }),
                threads: comments.threads,
                read: true,
                failed: false,
                onRetry: () => undefined,
                notes: new Map(),
                start: () => Promise.reject(new Error("No comment is started here.")),
                act: acted,
              },
              doors: { agents: undefined, me: "user-1" },
              ...(mediaSrc === undefined ? undefined : { mediaSrc }),
              open: comments.open,
              filter: COMMENTS_FILTER.OPEN,
              onFilter: () => undefined,
              onOpen: comments.onOpen ?? (() => undefined),
            }),
          ),
        }),
      ),
    ),
  );

  return container;
}

const ON_PICTURE: DescriptionCommentThread = {
  ...THREAD,
  quote: "Settings → Agents waiting.png",
  media: {
    id: "media-1",
    region: { x: 0.15, y: 0.2, width: 0.5, height: 0.4 },
  },
};

test("a Manager's and an agent's replies on a picture opened outside a task show their names and marks and open them", () => {
  const opened: ReadLink[] = [];

  const container = drawComments({
    agents: [MANAGER, WRITER],
    threads: [THREAD],
    open: THREAD.id,
    onOpenLink: (link) => opened.push(link),
  });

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
  const focused: DescriptionCommentThread[] = [];

  const container = drawComments({
    agents: [WRITER],
    threads: [ON_PICTURE],
    mediaSrc: "data:image/png;base64,iVBORw0KGgo=",
    onOpen: (next) => {
      if (next !== undefined) focused.push(next);
    },
  });

  expect(container.textContent).not.toContain("Settings → Agents waiting.png");

  const thumbButton = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
    (button) => button.getAttribute("aria-label") === "Show on image",
  );

  expect(thumbButton).not.toBeUndefined();
  expect(thumbButton?.querySelector("img")?.getAttribute("src")).toBe(
    "data:image/png;base64,iVBORw0KGgo=",
  );

  act(() => thumbButton?.click());
  expect(focused.map((each) => each.id)).toEqual([THREAD.id]);
});

test("media comments without mediaSrc omit the filename quote fallback", () => {
  const container = drawComments({ agents: [WRITER], threads: [ON_PICTURE] });

  expect(container.textContent).not.toContain("Settings → Agents waiting.png");

  const showButton = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
    (button) =>
      button.getAttribute("aria-label") === "Show on image" ||
      button.getAttribute("aria-label") === "Show in the description",
  );

  expect(showButton).toBeUndefined();
});

test("a reply on a picture names who gets it, and says when an archived agent won't", () => {
  const container = drawComments({
    agents: [MANAGER, { ...WRITER, archivedAt: 5 }],
    threads: [THREAD],
    shownBy: MANAGER.id,
    open: THREAD.id,
  });

  expect(container.querySelector("[data-comment-to]")?.textContent).toBe(
    "ToBug FixerReport writerArchived, won't get this",
  );
});

test("a comment draws each reaction with its count, and pressing one gives or takes back the reader's own", () => {
  const acted: unknown[] = [];
  const [entry, ...rest] = THREAD.entries;

  if (entry === undefined) throw new Error("The thread holds a comment.");
  const wave = { kind: "wave::skin-tone-4", emoji: "👋🏽" };
  const ada = { userId: "user-2", name: "Ada" };

  const reactions = [
    { ...wave, by: { userId: "user-1", name: "Dean" } },
    { ...wave, by: ada },
    { kind: "eyes", emoji: "👀", by: ada },
  ];

  const container = drawComments({
    agents: [WRITER],
    threads: [{ ...THREAD, entries: [{ ...entry, reactions }, ...rest] }],
    open: THREAD.id,
    act: (threadId, action, emoji) => {
      acted.push([threadId, action, emoji]);

      return Promise.resolve(true);
    },
  });

  const chips = [
    ...container.querySelectorAll<HTMLButtonElement>('[aria-label="Reactions"] button'),
  ];

  expect(chips.map((chip) => [chip.getAttribute("aria-label"), chip.ariaPressed])).toEqual([
    ["You and Ada reacted with :wave:", "true"],
    ["Ada reacted with :eyes:", "false"],
  ]);
  expect(container.querySelectorAll('button[aria-label="Add reaction"]')).toHaveLength(
    THREAD.entries.length,
  );

  act(() => {
    for (const chip of chips) chip.click();
  });

  const press = { action: "react", entry: entry.id };
  expect(acted).toEqual([
    [THREAD.id, { ...press, kind: wave.kind, reacted: false }, wave.emoji],
    [THREAD.id, { ...press, kind: "eyes", reacted: true }, "👀"],
  ]);
});
