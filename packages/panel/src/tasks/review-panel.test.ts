// @vitest-environment jsdom

import { AGENT_KIND, AGENT_STATUS, type AgentSummary } from "@repo/features/agent-wire";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import { taskListFollowing } from "@repo/host/task-list-following";
import type { DescriptionCommentsControl } from "@repo/ui/description-comments";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { TaskListCollectionsProvider } from "../task-list-collections.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { listedAgent } from "../testing/tasks-control.js";
import { ReviewTo } from "./comment-recipients.js";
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
  shownBy: SHOWER.id,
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

function openReview(review: ReactNode): void {
  const following = taskListFollowing();
  following.write(1, { tasks: [], taskAgents: [listedAgent(SHOWER)] });
  const container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);

  act(() =>
    root?.render(
      withQueryClient(
        createElement(TaskListCollectionsProvider, {
          collections: following.collections,
          children: review,
        }),
      ),
    ),
  );
  act(() => container.querySelector<HTMLElement>('[aria-haspopup="dialog"]')?.click());
}

test("a review names the agent it goes to, and a pull request's names no one", () => {
  openReview(
    createElement(CommentReviewPress, {
      review: REVIEW,
      toOf: (summary) => createElement(ReviewTo, { control: CONTROL, held: [], summary }),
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
