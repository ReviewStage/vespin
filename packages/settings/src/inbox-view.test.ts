import { describe, expect, it } from "vitest";
import { EXPERIMENT } from "./experiments.js";
import { chosenInboxView, INBOX_VIEW, shownInboxViews } from "./inbox-view.js";

describe("shownInboxViews", () => {
  it("offers Focus then Feed to everyone, and adds Mail and Priority while Inbox views is on", () => {
    expect(shownInboxViews({})).toEqual([INBOX_VIEW.FOCUS, INBOX_VIEW.FEED]);
    expect(shownInboxViews({ [EXPERIMENT.INBOX_VIEWS]: true })).toEqual([
      INBOX_VIEW.FOCUS,
      INBOX_VIEW.FEED,
      INBOX_VIEW.MAIL,
      INBOX_VIEW.PRIORITY,
    ]);
  });
});

describe("chosenInboxView", () => {
  it("still reads a view a member chose before Inbox views became a switch", () => {
    const chose = { [EXPERIMENT.INBOX_VIEWS]: true, [EXPERIMENT.INBOX_PRIORITY_VIEW]: true };

    expect(chosenInboxView(chose)).toBe(INBOX_VIEW.PRIORITY);
    expect(chosenInboxView({ ...chose, [EXPERIMENT.INBOX_VIEWS]: false })).toBe(INBOX_VIEW.FEED);
  });
});
