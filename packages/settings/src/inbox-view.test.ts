import { describe, expect, it } from "vitest";
import { INBOX_VIEW, shownInboxViews } from "./inbox-view.js";

describe("shownInboxViews", () => {
  it("offers Focus then Feed to everyone, and adds Mail while Inbox views is on", () => {
    expect(shownInboxViews(false)).toEqual([INBOX_VIEW.FOCUS, INBOX_VIEW.FEED]);
    expect(shownInboxViews(true)).toEqual([INBOX_VIEW.FOCUS, INBOX_VIEW.FEED, INBOX_VIEW.MAIL]);
  });
});
