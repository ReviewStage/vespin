// feed-card-model.test.ts -- a feed card's body: the latest replies under a fold of the earlier ones, where New stands among them, and whether its foot is its thread's live box.

import { newLineOf } from "@repo/features/new-line-model";
import { describe, expect, it } from "vitest";
import { FEED_FOOT, type FeedThread, feedCardBody, feedFootOf } from "./feed-card-model.js";

/** A message sent at minute `at`, by the reader where `own`. */
function sent(id: string, at: number, own = false) {
  return { id, at: at * 60_000, own };
}

const root = sent("root", 0);

const replies = [sent("a", 1), sent("b", 2), sent("c", 3, true), sent("d", 4), sent("e", 5)];

/** The card's body with New where the thread's mark puts it as the card is first drawn. */
function drawn(thread: FeedThread<ReturnType<typeof sent>>) {
  return feedCardBody(thread, newLineOf(thread));
}

describe("feedCardBody", () => {
  it("draws the latest three replies under a fold counting every earlier one, those the read left out among them", () => {
    const body = drawn({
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
    {
      name: "over every reply drawn where the thread keeps no mark of its own and its first reply is folded",
      readThrough: null,
      newAt: 0,
    },
    {
      name: "over the first reply someone else sent where the thread keeps no mark of its own and the one the read leaves out is the reader's",
      readThrough: null,
      held: [sent("b", 2, true), sent("c", 3), sent("d", 4, true)],
      count: 4,
      newAt: 1,
    },
  ])("stands New $name", ({ readThrough, newAt, ...read }) => {
    const held = "held" in read ? read.held : replies;

    const body = drawn({
      root,
      replies: held,
      replyCount: "count" in read ? read.count : held.length,
      unread: true,
      readThrough: readThrough === null ? null : readThrough * 60_000,
    });

    expect(body.newAt).toBe(newAt);
  });

  it("stands New before the newest reply someone else sent where the thread keeps no mark", () => {
    const body = drawn({
      root,
      replies: [sent("a", 1), sent("b", 2), sent("c", 3, true)],
      replyCount: 3,
      unread: true,
    });

    expect(body.newAt).toBe(1);
  });
});

describe("feedFootOf", () => {
  it.each([
    { name: "a box on screen", onScreen: true, elsewhere: false, foot: FEED_FOOT.BOX },
    { name: "the press off screen", onScreen: false, elsewhere: false, foot: FEED_FOOT.PRESS },
    {
      name: "the press while the thread's box stands elsewhere",
      onScreen: true,
      elsewhere: true,
      foot: FEED_FOOT.PRESS,
    },
  ])("stands $name", ({ onScreen, elsewhere, foot }) => {
    expect(feedFootOf({ onScreen, elsewhere })).toBe(foot);
  });
});
