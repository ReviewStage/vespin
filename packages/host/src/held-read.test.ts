import { FEED_LIST } from "@repo/features/inbox-feed-model";
import { describe, expect, it } from "vitest";
import { HELD_STANDING, inboxFeedStanding } from "./held-read.js";

describe("inboxFeedStanding", () => {
  it("draws the Inbox items it read when the Manager threads' read failed, telling that failure apart", () => {
    expect(
      inboxFeedStanding(FEED_LIST.NEEDS_YOU, HELD_STANDING.LIVE, HELD_STANDING.NEVER_FAILED),
    ).toEqual({ list: HELD_STANDING.LIVE, threadsFailed: true });
  });
});
