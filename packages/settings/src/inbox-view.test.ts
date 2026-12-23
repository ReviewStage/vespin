import { describe, expect, it } from "vitest";
import { EXPERIMENT } from "./experiments.js";
import { INBOX_VIEW, shownInboxViews } from "./inbox-view.js";

describe("shownInboxViews", () => {
  it("offers Focus then Feed to everyone, and adds Mail but never the paused Priority while Inbox views is on", () => {
    expect(shownInboxViews({})).toEqual([INBOX_VIEW.FOCUS, INBOX_VIEW.FEED]);
    expect(
      shownInboxViews({
        [EXPERIMENT.INBOX_VIEWS]: true,
        [EXPERIMENT.INBOX_PRIORITY_VIEW]: true,
      }),
    ).toEqual([INBOX_VIEW.FOCUS, INBOX_VIEW.FEED, INBOX_VIEW.MAIL]);
  });
});
