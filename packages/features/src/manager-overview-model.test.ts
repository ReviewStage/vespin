import { describe, expect, it } from "vitest";
import { MANAGER_VIEW, managerOverviewHolds, managerViewsShown } from "./manager-overview-model.js";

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

  it.each([MANAGER_VIEW.CHAT_PINS, MANAGER_VIEW.OVERVIEW])(
    "keeps the open view's tab while it empties: %s",
    (view) => {
      expect(managerViewsShown({ view, pinned: false, overview: false })).toContain(view);
    },
  );
});

describe("managerOverviewHolds", () => {
  it.each<[string, readonly { archivedAt?: number }[] | undefined, readonly unknown[], boolean]>([
    ["nothing started", undefined, [], false],
    ["only archived agents", [{ archivedAt: 1 }], [], false],
    ["an agent at work", [{}], [], true],
    ["a task it manages", [], [{}], true],
  ])("%s", (_case, agents, tasks, holds) => {
    expect(managerOverviewHolds({ agents, tasks })).toBe(holds);
  });
});
