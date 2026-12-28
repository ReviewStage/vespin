import { describe, expect, it } from "vitest";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "./manager-face.js";
import {
  MANAGER_VIEW,
  managerOverview,
  managerOverviewHolds,
  managerViewOnInbox,
  managerViewsShown,
  shownManagerView,
} from "./manager-overview-model.js";
import { standsLive, TASK_LIVE_WINDOW_MILLIS } from "./task-list-live.js";
import { TASK_STATUS, type TaskStatus, type TaskSummary } from "./task-wire.js";

describe("managerViewsShown", () => {
  it("shows only Messages on a fresh Manager", () => {
    expect(
      managerViewsShown({
        view: MANAGER_VIEW.MESSAGES,
        inbox: false,
        pinned: false,
        overview: false,
      }),
    ).toEqual([MANAGER_VIEW.MESSAGES]);
  });

  it("adds Inbox, Pinned, and Overview once they have content", () => {
    expect(
      managerViewsShown({ view: MANAGER_VIEW.MESSAGES, inbox: true, pinned: true, overview: true }),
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
        inbox: true,
        pinned: false,
        overview: false,
        developer: true,
      }),
    ).toEqual([MANAGER_VIEW.MESSAGES, MANAGER_VIEW.INBOX, MANAGER_VIEW.TRANSCRIPT]);
  });

  it.each([MANAGER_VIEW.INBOX, MANAGER_VIEW.CHAT_PINS, MANAGER_VIEW.OVERVIEW])(
    "keeps the open view's tab while it empties: %s",
    (view) => {
      expect(managerViewsShown({ view, inbox: false, pinned: false, overview: false })).toContain(
        view,
      );
    },
  );
});

describe("shownManagerView", () => {
  it("falls back from Transcript to Messages once Developer mode is off", () => {
    expect(shownManagerView(MANAGER_VIEW.TRANSCRIPT, true)).toBe(MANAGER_VIEW.TRANSCRIPT);
    expect(shownManagerView(MANAGER_VIEW.TRANSCRIPT, false)).toBe(MANAGER_VIEW.MESSAGES);
    expect(shownManagerView(MANAGER_VIEW.OVERVIEW, false)).toBe(MANAGER_VIEW.OVERVIEW);
  });
});

describe("managerViewOnInbox", () => {
  it("moves an emptied Inbox to Messages", () => {
    expect(managerViewOnInbox(MANAGER_VIEW.INBOX, { read: true, holds: false })).toBe(
      MANAGER_VIEW.MESSAGES,
    );
  });

  it("stays on the Inbox while it is still being read or holds an item", () => {
    expect(managerViewOnInbox(MANAGER_VIEW.INBOX, { read: false, holds: false })).toBe(
      MANAGER_VIEW.INBOX,
    );
    expect(managerViewOnInbox(MANAGER_VIEW.INBOX, { read: true, holds: true })).toBe(
      MANAGER_VIEW.INBOX,
    );
  });

  it("leaves every other view alone", () => {
    expect(managerViewOnInbox(MANAGER_VIEW.OVERVIEW, { read: true, holds: false })).toBe(
      MANAGER_VIEW.OVERVIEW,
    );
  });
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

  it("lists as done this week only tasks the live list still holds", () => {
    const week = 7 * 24 * 60 * 60 * 1000;
    const updatedAt = NOW - week;
    const oldest = { ...task(TASK_STATUS.DONE), updatedAt, completedAt: updatedAt };
    const plan = { status: TASK_STATUS.DONE, updatedAt, pinnedAt: null };

    expect(overviewOf([oldest]).doneThisWeek).toHaveLength(1);
    expect(standsLive(plan, false, NOW - TASK_LIVE_WINDOW_MILLIS)).toBe(true);
  });

  it("holds an ask waiting on the reader", () => {
    expect(managerOverviewHolds(overviewOf([]), 1)).toBe(true);
  });
});
