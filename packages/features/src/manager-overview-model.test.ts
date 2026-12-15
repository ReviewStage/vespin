import { describe, expect, it } from "vitest";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "./manager-face.js";
import {
  MANAGER_VIEW,
  managerOverview,
  managerOverviewHolds,
  managerViewsShown,
} from "./manager-overview-model.js";
import { TASK_STATUS, type TaskStatus, type TaskSummary } from "./task-wire.js";

describe("managerViewsShown", () => {
  it("shows only Messages and Inbox on a fresh Manager", () => {
    expect(
      managerViewsShown({ view: MANAGER_VIEW.MESSAGES, pinned: false, overview: false }),
    ).toEqual([MANAGER_VIEW.MESSAGES, MANAGER_VIEW.INBOX]);
  });

  it("adds Pinned and Overview once they have content", () => {
    expect(
      managerViewsShown({ view: MANAGER_VIEW.MESSAGES, pinned: true, overview: true }),
    ).toEqual([
      MANAGER_VIEW.MESSAGES,
      MANAGER_VIEW.INBOX,
      MANAGER_VIEW.CHAT_PINS,
      MANAGER_VIEW.OVERVIEW,
    ]);
  });

  it("adds Transcript last only in Developer mode", () => {
    expect(
      managerViewsShown({
        view: MANAGER_VIEW.MESSAGES,
        pinned: false,
        overview: false,
        developer: true,
      }),
    ).toEqual([MANAGER_VIEW.MESSAGES, MANAGER_VIEW.INBOX, MANAGER_VIEW.TRANSCRIPT]);
  });

  it.each([MANAGER_VIEW.CHAT_PINS, MANAGER_VIEW.OVERVIEW])(
    "keeps the open view's tab while it empties: %s",
    (view) => {
      expect(managerViewsShown({ view, pinned: false, overview: false })).toContain(view);
    },
  );
});

describe("managerOverviewHolds", () => {
  const MANAGER = "manager";
  const NOW = 10 * 24 * 60 * 60 * 1000;

  const task = (status: TaskStatus): TaskSummary => ({
    id: status,
    workspaceId: "workspace",
    name: status,
    createdAt: NOW,
    updatedAt: NOW,
    repository: null,
    status,
    manager: {
      agentId: MANAGER,
      name: "Manager",
      face: { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.BLUE },
    },
  });

  const overviewOf = (tasks: readonly TaskSummary[]) =>
    managerOverview({ managerId: MANAGER, tasks, agents: [], pullRequests: undefined, now: NOW });

  it("holds nothing for a fresh Manager", () => {
    expect(managerOverviewHolds(overviewOf([]), 0)).toBe(false);
  });

  it("holds an open task it manages", () => {
    expect(managerOverviewHolds(overviewOf([task(TASK_STATUS.TODO)]), 0)).toBe(true);
  });

  it("holds nothing once its only task is canceled", () => {
    expect(managerOverviewHolds(overviewOf([task(TASK_STATUS.CANCELED)]), 0)).toBe(false);
  });

  it("holds an ask waiting on the reader", () => {
    expect(managerOverviewHolds(overviewOf([]), 1)).toBe(true);
  });
});
