import { describe, expect, it } from "vitest";
import { arrivedSince, replyArrived } from "./transcript-arrivals-model.js";
import { TRANSCRIPT_ITEM, type TranscriptItem } from "./transcript-model.js";

const OPENED_AT = 1_000;
const ANIMATED = { openedAt: OPENED_AT, animates: true };
const BEFORE = OPENED_AT - 1;
const AFTER = OPENED_AT + 1;

type Said = Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.SAID }>;

function said(row: string, at: number, more: Partial<Said> = {}): Said {
  return {
    place: { message: row, row, member: undefined, piece: "line" },
    depth: 0,
    kind: TRANSCRIPT_ITEM.SAID,
    words: row,
    sender: undefined,
    received: true,
    by: undefined,
    at,
    stamp: undefined,
    joinsAbove: false,
    joinsBelow: false,
    ...more,
  };
}

function withReplies(item: Said, replies: number, repliedAt: number | undefined): Said {
  return {
    ...item,
    thread: {
      root: item.words,
      said: [],
      replies,
      repliedAt,
      repliers: [],
      words: "",
      unread: false,
    },
  };
}

const HELD = [said("one", BEFORE), said("two", BEFORE)];

function arrivedRows(was: readonly TranscriptItem[], now: readonly TranscriptItem[]) {
  return arrivedSince(was, now, ANIMATED).rows.map(({ place }) => place.row);
}

describe("which rows of a transcript arrive", () => {
  it("takes every message landed after the newest one, sent or received", () => {
    const landed = [said("three", AFTER), said("mine", AFTER, { received: false })];
    expect(arrivedRows(HELD, [...HELD, ...landed])).toEqual(["three", "mine"]);
  });

  it("takes none on the first read, an older page, or a history read again", () => {
    expect(arrivedRows([], [said("one", AFTER)])).toEqual([]);
    expect(arrivedRows(HELD, [said("zero", BEFORE), ...HELD])).toEqual([]);
    expect(arrivedRows(HELD, [...HELD, said("missed", BEFORE)])).toEqual([]);
    expect(arrivedRows(HELD, [said("other chat", AFTER)])).toEqual([]);
  });

  it("takes none while the reader is away from the end or reduces motion", () => {
    const now = [...HELD, said("three", AFTER)];
    expect(arrivedSince(HELD, now, { ...ANIMATED, animates: false }).grew).toBe(false);
    expect(arrivedRows(now, now)).toEqual([]);
  });

  it("does not take the reader's send again once its confirmed row replaces it", () => {
    const sending = said("client-key", AFTER, { received: false });
    const confirmed = said("message-id", AFTER, { received: false });
    const answer = said("answer", AFTER);
    expect(arrivedRows([...HELD, sending], [...HELD, confirmed])).toEqual([]);
    expect(arrivedRows([...HELD, sending], [...HELD, confirmed, answer])).toEqual(["answer"]);

    const next = said("next-client-key", AFTER, { received: false });
    expect(arrivedRows([...HELD, sending], [...HELD, confirmed, next])).toEqual([
      "next-client-key",
    ]);
  });

  it("grows the newest message as its first reply lands, not one read late", () => {
    const newest = said("two", BEFORE);
    const was = [withReplies(newest, 0, undefined)];
    expect(arrivedSince(was, [withReplies(newest, 1, AFTER)], ANIMATED).grew).toBe(true);
    expect(arrivedSince(was, [withReplies(newest, 1, BEFORE)], ANIMATED).grew).toBe(false);
  });
});

describe("whether a thread's reply arrives", () => {
  it("takes a count that rises by a reply made since the row was drawn", () => {
    expect(replyArrived(1, { replies: 2, repliedAt: AFTER }, OPENED_AT)).toBe(true);
    expect(replyArrived(1, { replies: 2, repliedAt: BEFORE }, OPENED_AT)).toBe(false);
    expect(replyArrived(2, { replies: 2, repliedAt: AFTER }, OPENED_AT)).toBe(false);
  });
});
