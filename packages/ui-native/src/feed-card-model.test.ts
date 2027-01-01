import assert from "node:assert/strict";
import { cardNewLineOf, type NewLineMessage } from "@repo/features/new-line-model";
import { shownHolds } from "@repo/features/shown-replies-model";
import { describe, expect, it, test } from "vitest";
import {
  feedCardMessageHasMedia,
  feedCardMessageWords,
  feedCardSlice,
  feedPlaceHeld,
  feedReturn,
  feedRowsDrawn,
  offsetClearOfKeyboard,
} from "./feed-card-model.js";

const row = (key: string) => ({ key });

const DRAWN = [row("needs-you"), row("a"), row("b"), row("new"), row("c")];

const settled = (
  drawn: readonly { readonly key: string }[],
  latest: readonly { readonly key: string }[],
  holding: string | undefined,
) => feedRowsDrawn({ drawn, latest, holding, moving: false, released: false });

test("a card whose field holds the keyboard stays in its place when the feed drops it", () => {
  const next = [row("needs-you"), row("a"), row("new"), row("c")];

  assert.deepEqual(
    settled(DRAWN, next, "b").map(({ key }) => key),
    ["needs-you", "a", "b", "new", "c"],
  );
});

test("the card goes once its field lets the keyboard go", () => {
  const next = [row("needs-you"), row("a"), row("new"), row("c")];

  assert.deepEqual(
    settled(DRAWN, next, undefined).map(({ key }) => key),
    ["needs-you", "a", "new", "c"],
  );
});

test("the feed keeps its order while a card's field holds the keyboard, and new cards land in place", () => {
  const next = [row("needs-you"), row("c"), row("a"), row("d"), row("b"), row("new")];

  assert.deepEqual(
    settled(DRAWN, next, "b").map(({ key }) => key),
    ["needs-you", "a", "d", "b", "new", "c"],
  );
});

test("a card the feed drops mid-scroll stays once its field takes the keyboard", () => {
  const latest = [row("needs-you"), row("a"), row("new"), row("c")];
  const scrolling = { latest, moving: true, released: false };
  const dropped = feedRowsDrawn({ ...scrolling, drawn: DRAWN, holding: undefined });
  const focused = feedRowsDrawn({ ...scrolling, drawn: dropped, holding: "b" });

  assert.deepEqual(
    settled(focused, latest, "b").map(({ key }) => key),
    ["needs-you", "a", "b", "new", "c"],
  );
});

const msg = (id: string, at: number, own = false): NewLineMessage => ({ id, at, own });

const identity = (reply: NewLineMessage) => reply;

test("an unread thread shows every reply from New onward and hides earlier replies behind N more", () => {
  const root = msg("r0", 10);
  const replies = [msg("r1", 20), msg("r2", 30), msg("r3", 40), msg("r4", 50)];
  const lineNow = cardNewLineOf({ root, replies, unread: true, readThrough: 30 });

  const collapsed = feedCardSlice({
    key: "k1",
    ready: true,
    root,
    replies,
    lineOf: identity,
    lineNow,
    earlierOpen: false,
  });

  expect(collapsed.shown.map((each) => each.id)).toEqual(["r3", "r4"]);
  expect(collapsed.skipped).toBe(2);
  expect(collapsed.newAboveRoot).toBe(false);
  expect(collapsed.newAt).toBe(0);

  const expanded = feedCardSlice({
    key: "k1",
    ready: true,
    root,
    replies,
    lineOf: identity,
    lineNow,
    earlierOpen: true,
  });

  expect(expanded.shown.map((each) => each.id)).toEqual(["r1", "r2", "r3", "r4"]);
  expect(expanded.skipped).toBe(0);
  expect(expanded.newAboveRoot).toBe(false);
  expect(expanded.newAt).toBe(2);
});

test("a read thread shows the latest reply and folds earlier replies", () => {
  const root = msg("r0", 10);
  const replies = [msg("r1", 20), msg("r2", 30), msg("r3", 40)];
  const lineNow = cardNewLineOf({ root, replies, unread: false, readThrough: 40 });

  const slice = feedCardSlice({
    key: "k2",
    ready: true,
    root,
    replies,
    lineOf: identity,
    lineNow,
    earlierOpen: false,
  });

  expect(slice.shown.map((each) => each.id)).toEqual(["r3"]);
  expect(slice.skipped).toBe(2);
  expect(slice.newAboveRoot).toBe(false);
  expect(slice.newAt).toBeUndefined();
});

test("a thread unread from the root shows New above root and all replies", () => {
  const root = msg("r0", 10);
  const replies = [msg("r1", 20), msg("r2", 30)];
  const lineNow = cardNewLineOf({ root, replies, unread: true, readThrough: null });

  const slice = feedCardSlice({
    key: "k3",
    ready: true,
    root,
    replies,
    lineOf: identity,
    lineNow,
    earlierOpen: false,
  });

  expect(slice.shown.map((each) => each.id)).toEqual(["r1", "r2"]);
  expect(slice.skipped).toBe(0);
  expect(slice.newAboveRoot).toBe(true);
  expect(slice.newAt).toBeUndefined();
});

test("an open ask and the replies after it stay unfolded", () => {
  const root = msg("r0", 10);
  const replies = [msg("r1", 20), msg("r2", 30), msg("r3", 40), msg("r4", 50)];
  const lineNow = cardNewLineOf({ root, replies, unread: false, readThrough: 50 });

  const slice = feedCardSlice({
    key: "k4",
    ready: true,
    root,
    replies,
    lineOf: identity,
    lineNow,
    openAskId: "r2",
    earlierOpen: false,
  });

  expect(slice.shown.map((each) => each.id)).toEqual(["r2", "r3", "r4"]);
  expect(slice.skipped).toBe(1);
});

test("shownHolds keeps unread replies visible after the card is marked read", () => {
  const holds = shownHolds();
  const root = msg("r0", 10);
  const replies = [msg("r1", 20), msg("r2", 30), msg("r3", 40)];
  const unreadLine = cardNewLineOf({ root, replies, unread: true, readThrough: 20 });

  const first = feedCardSlice({
    key: "k5",
    ready: true,
    root,
    replies,
    lineOf: identity,
    lineNow: unreadLine,
    earlierOpen: false,
    holds,
  });

  expect(first.shown.map((each) => each.id)).toEqual(["r2", "r3"]);

  const afterRead = feedCardSlice({
    key: "k5",
    ready: true,
    root,
    replies,
    lineOf: identity,
    lineNow: null,
    earlierOpen: false,
    holds,
  });

  expect(afterRead.shown.map((each) => each.id)).toEqual(["r2", "r3"]);
  expect(afterRead.skipped).toBe(1);
});

test("feedCardMessageWords strips standalone image lines and markdown syntax while keeping paragraphs", () => {
  const raw = [
    "[@Grace Hopper](https://vespin.dev/personal/person/user-grace) checked **both** paths.",
    "",
    "![The invite page](https://vespin.dev/personal/inbox/item-1/attachments/pic-1)",
    "",
    "Next step: run `pnpm test`.",
  ].join("\n");

  expect(feedCardMessageWords(raw)).toBe(
    "Grace Hopper checked both paths.\n\nNext step: run pnpm test.",
  );
});

test("feedCardMessageHasMedia detects media, inline word pictures, drawn media, and markdown images", () => {
  expect(feedCardMessageHasMedia({ words: "Plain reply with no attachments." })).toBe(false);
  expect(
    feedCardMessageHasMedia({
      words: "[Picture 1] Check this layout.",
      wordPictures: new Set(["Picture 1"]),
    }),
  ).toBe(true);
  expect(
    feedCardMessageHasMedia({
      words: "Merge #128 now?",
      media: [{ key: "pic-1" }],
    }),
  ).toBe(true);
  expect(
    feedCardMessageHasMedia({
      words: "See below.",
      drawnMedia: true,
    }),
  ).toBe(true);
  expect(
    feedCardMessageHasMedia({
      words: "Look:\n![Preview](https://vespin.dev/personal/inbox/item-1/attachments/pic-1)",
    }),
  ).toBe(true);
});

it("keeps the feed's rows mounted as a focused field starts holding the feed's place", () => {
  const before = feedPlaceHeld(false);
  const after = feedPlaceHeld(true);

  expect(before.maintainVisibleContentPosition.disabled).toBe(true);
  expect(after.maintainVisibleContentPosition.disabled).toBe(false);
  expect(before.overrideProps.maintainVisibleContentPosition).toBeDefined();
  expect(after.overrideProps.maintainVisibleContentPosition).toBeDefined();
});

it("anchors natively on FlashList's scroll anchor only while the place is held", () => {
  const nativeAnchor = (holds: boolean) =>
    feedPlaceHeld(holds).overrideProps.maintainVisibleContentPosition.minIndexForVisible;

  expect(nativeAnchor(true)).toBe(0);
  expect(nativeAnchor(false)).toBeGreaterThan(1000);
});

describe("a card's box held clear of the keyboard", () => {
  const seen = { offset: 400, height: 800, keyboard: 300, gap: 8 };

  it("brings the foot of a card the keyboard covers just above it", () => {
    const offset = offsetClearOfKeyboard({ ...seen, row: { top: 700, bottom: 1100 } });

    expect(offset).toBe(608);
    expect(1100 + seen.gap - (offset ?? 0)).toBe(seen.height - seen.keyboard);
  });

  it("leaves the list where it is when the card stands clear", () => {
    expect(offsetClearOfKeyboard({ ...seen, row: { top: 450, bottom: 800 } })).toBeUndefined();
  });

  it("moves nothing while the keyboard is down", () => {
    expect(
      offsetClearOfKeyboard({ ...seen, keyboard: 0, row: { top: 700, bottom: 1300 } }),
    ).toBeUndefined();
  });
});

describe("a feed as the keyboard leaves", () => {
  const seen = { height: 800, top: 116, bottom: 34 };

  it("comes back to its end when the keyboard's room had let it past", () => {
    expect(feedReturn().begin({ ...seen, content: 2000, offset: 1500 })).toBe(1234);
  });

  it("comes back to its top when its cards are shorter than the screen", () => {
    expect(feedReturn().begin({ ...seen, content: 400, offset: 0 })).toBe(-116);
  });

  it("stays where it is anywhere before its end", () => {
    expect(feedReturn().begin({ ...seen, content: 2000, offset: 1234 })).toBeUndefined();
    expect(feedReturn().begin({ ...seen, content: 400, offset: -116 })).toBeUndefined();
  });

  it("follows its end when a sent reply changes its cards on the way", () => {
    const back = feedReturn();
    const phone = { height: 874, top: 116, bottom: 34 };

    expect(back.begin({ ...phone, content: 1148, offset: 590 })).toBe(308);
    expect(back.rested(590)).toBe(false);

    expect(back.resized({ ...phone, content: 1199 })).toBe(359);
    expect(back.rested(359)).toBe(false);
    expect(back.resized({ ...phone, content: 1166 })).toBe(326);
    expect(back.resized({ ...phone, content: 1166 })).toBeUndefined();
    expect(back.rested(326)).toBe(false);
    expect(back.keyboardGone(326)).toBe(true);
    expect(back.resized({ ...phone, content: 1300 })).toBeUndefined();
  });

  it("keeps the keyboard's room until it reaches its end, where the keyboard goes first", () => {
    const back = feedReturn();
    back.begin({ ...seen, content: 2000, offset: 1500 });

    expect(back.keyboardGone(1300)).toBe(false);
    expect(back.rested(1234)).toBe(true);
    expect(back.over()).toBe(false);

    back.begin({ ...seen, content: 2000, offset: 1500 });
    back.keyboardGone(1300);

    expect(back.rested(900)).toBe(true);
  });

  it("leaves the reader alone once they scroll, or where it never left", () => {
    const back = feedReturn();
    back.begin({ ...seen, content: 2000, offset: 1500 });
    expect(back.over()).toBe(true);
    expect(back.resized({ ...seen, content: 2300 })).toBeUndefined();

    back.begin({ ...seen, content: 2000, offset: 900 });

    expect(back.resized({ ...seen, content: 2300 })).toBeUndefined();
  });
});
