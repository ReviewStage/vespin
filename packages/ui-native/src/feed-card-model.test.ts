// feed-card-model.test.ts -- a feed card's body: the latest replies under a fold of the earlier ones, where New stands among them, and whether its foot is its thread's live box.

import { describe, expect, it } from "vitest";
import { FEED_FOOT, feedCardBody, feedFootOf } from "./feed-card-model.js";

/** A message sent at minute `at`, by the reader where `own`. */
function sent(id: string, at: number, own = false) {
  return { id, at: at * 60_000, own };
}

const root = sent("root", 0);

const replies = [sent("a", 1), sent("b", 2), sent("c", 3, true), sent("d", 4), sent("e", 5)];

describe("feedCardBody", () => {
  it("draws the latest three replies under a fold counting every earlier one, those the read left out among them", () => {
    const body = feedCardBody({
      root,
      replies: replies.slice(-3),
      replyCount: 12,
      unread: false,
    });

    expect(body.replies.map(({ id }) => id)).toEqual(["c", "d", "e"]);
    expect(body.earlier).toBe(9);
    expect(body.newAt).toBeUndefined();
  });

  it.each([
    { name: "before the first reply sent after the mark", readThrough: 3.5, newAt: 1 },
    { name: "over every reply drawn where a folded one is new", readThrough: 1.5, newAt: 0 },
    { name: "past the reader's own reply, which is never new", readThrough: 2.5, newAt: 1 },
    { name: "nowhere where the root itself is new", readThrough: -1, newAt: undefined },
  ])("stands New $name", ({ readThrough, newAt }) => {
    const body = feedCardBody({
      root,
      replies,
      replyCount: replies.length,
      unread: true,
      readThrough: readThrough * 60_000,
    });

    expect(body.newAt).toBe(newAt);
  });

  it("stands New before the newest reply someone else sent where the thread keeps no mark", () => {
    const body = feedCardBody({
      root,
      replies: [sent("a", 1), sent("b", 2), sent("c", 3, true)],
      replyCount: 3,
      unread: true,
    });

    expect(body.newAt).toBe(1);
  });
});

describe("feedFootOf", () => {
  const standing = { onScreen: true, elsewhere: false, asks: false, opened: false };

  it.each([
    { name: "a box where an ask waits on screen", change: { asks: true }, foot: FEED_FOOT.BOX },
    { name: "a box once opened", change: { opened: true }, foot: FEED_FOOT.BOX },
    { name: "the press with nothing asked or opened", change: {}, foot: FEED_FOOT.PRESS },
    {
      name: "the press off screen",
      change: { asks: true, opened: true, onScreen: false },
      foot: FEED_FOOT.PRESS,
    },
    {
      name: "the press while the thread's box stands elsewhere",
      change: { asks: true, opened: true, elsewhere: true },
      foot: FEED_FOOT.PRESS,
    },
  ])("stands $name", ({ change, foot }) => {
    expect(feedFootOf({ ...standing, ...change })).toBe(foot);
  });
});
