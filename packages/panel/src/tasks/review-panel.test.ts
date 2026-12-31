// @vitest-environment jsdom

import { AGENT_KIND, AGENT_STATUS, type AgentSummary, DIFF_SIDE } from "@repo/features/agent-wire";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import { taskListFollowing } from "@repo/host/task-list-following";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { PanelHostData } from "../host-data.js";
import { testQueryClientNow, withQueryClient } from "../testing/copy-feedback.js";
import { listedAgent } from "../testing/tasks-control.js";
import { ReviewTo } from "./comment-recipients.js";
import { HeldComments } from "./description-comments.js";
import type { DescriptionCommentsControl } from "./description-comments-control.js";
import { LineComment } from "./line-comment.js";
import { CommentReviewPress, type PendingComment, type ReviewControl } from "./page-review.js";
import { PullRequestReview } from "./pull-request-review.js";
import { usePullRequestWrites } from "./pull-request-writes.js";
import { REVIEW_PANEL_WORDS } from "./review-panel.js";

const SHOWER: AgentSummary = {
  id: "agent-shower",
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

const CONTROL: DescriptionCommentsControl = {
  taskId: undefined,
  to: SHOWER.id,
  threads: [],
  read: true,
  failed: false,
  onRetry: () => undefined,
  notes: new Map(),
  start: () => Promise.reject(new Error("No comment is started here.")),
  act: () => Promise.resolve(true),
};

const REVIEW: ReviewControl<PendingComment> = {
  held: [],
  landed: false,
  sending: false,
  failed: false,
  edit: () => undefined,
  remove: () => undefined,
  discard: () => undefined,
  send: () => Promise.resolve(true),
  editing: false,
  markEditing: () => undefined,
};

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
});

function draw(drawn: ReactNode): HTMLElement {
  const following = taskListFollowing();
  following.write(1, { tasks: [], taskAgents: [listedAgent(SHOWER)] });
  const container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);

  act(() =>
    root?.render(
      withQueryClient(
        createElement(PanelHostData, {
          client: testQueryClientNow(),
          taskList: following.collections,
          children: drawn,
        }),
      ),
    ),
  );

  return container;
}

function openReview(review: ReactNode): void {
  const container = draw(review);
  act(() => container.querySelector<HTMLElement>('[aria-haspopup="dialog"]')?.click());
}

test("a review names the agent it goes to, and a pull request's names no one", () => {
  openReview(
    createElement(CommentReviewPress, {
      review: REVIEW,
      toOf: (summary) =>
        createElement(ReviewTo, { control: CONTROL, held: [{ words: "Tighten this." }], summary }),
      pendingOf: () => null,
    }),
  );
  expect(document.body.textContent).toContain(REVIEW_PANEL_WORDS.TITLE);
  expect(document.querySelector("[data-comment-to]")?.textContent).toBe("ToBug Fixer");

  act(() => root?.unmount());

  function Review() {
    return createElement(PullRequestReview, {
      writes: usePullRequestWrites(() => undefined),
      pending: null,
    });
  }

  openReview(createElement(Review));
  expect(document.body.textContent).toContain(REVIEW_PANEL_WORDS.TITLE);
  expect(document.querySelector("[data-comment-to]")).toBeNull();
});

test("a pull request's line comment names its lines and no one it goes to, and closes from its header", () => {
  const onClose = vi.fn();

  const container = draw(
    createElement(LineComment, {
      path: "src/store.ts",
      lines: { line: 4, side: DIFF_SIDE.RIGHT },
      headSha: "a".repeat(40),
      pending: null,
      body: "",
      onBody: () => undefined,
      suggestion: undefined,
      onClose,
      onWritten: () => undefined,
      onRefresh: () => undefined,
    }),
  );

  expect(container.querySelector(".line-comment")).not.toBeNull();
  expect(container.querySelector("[data-comment-to]")).toBeNull();
  expect(container.querySelector("header")?.textContent).toBe("Commentline 4");

  act(() => container.querySelector<HTMLElement>('header [aria-label="Close"]')?.click());
  expect(onClose).toHaveBeenCalledOnce();
});

test("held comments close from their header, except while one is being edited", () => {
  const onClose = vi.fn();

  const closeOf = (editing: boolean) =>
    draw(
      createElement(HeldComments, { held: [], review: { ...REVIEW, editing }, onClose }),
    ).querySelector<HTMLButtonElement>('header [aria-label="Close"]');

  expect(closeOf(true)?.disabled).toBe(true);
  act(() => root?.unmount());

  const close = closeOf(false);
  act(() => close?.click());
  expect(onClose).toHaveBeenCalledOnce();
});
