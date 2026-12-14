import { describe, expect, it } from "vitest";
import {
  CATCH_UP_LEFT,
  CATCH_UP_SEND,
  catchUpDeck,
  catchUpDraft,
  catchUpLeave,
  catchUpNewFrom,
  catchUpOnWords,
  catchUpRun,
  catchUpSend,
  catchUpTally,
  catchUpUndo,
  catchUpUndoable,
  catchUpUndoNext,
} from "./catch-up-model.js";
import { EMPTY_INBOX_DRAFT } from "./inbox-draft.js";
import type { InboxKnownAsk } from "./inbox-list-model.js";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_BOUNDS,
  INBOX_FIELD,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  type InboxMessage,
} from "./inbox-wire.js";

const READER = "reader-1";

const said = (id: string, createdAt: number, userId?: string): InboxMessage =>
  userId === undefined
    ? { id, author: INBOX_MESSAGE_AUTHOR.AGENT, text: id, createdAt }
    : {
        id,
        author: INBOX_MESSAGE_AUTHOR.MEMBER,
        member: { userId, name: userId },
        text: id,
        createdAt,
      };

describe("catchUpNewFrom", () => {
  const thread = [said("asked", 10), said("mine", 30, READER), said("answered", 40)];

  it("marks the first message after the read mark that the reader did not write", () => {
    expect(catchUpNewFrom({ thread, unread: true, readThrough: 20 }, READER)).toBe("answered");
  });

  it("marks nothing on a thread already read", () => {
    expect(catchUpNewFrom({ thread, unread: false, readThrough: 20 }, READER)).toBeUndefined();
  });

  it("marks nothing where the first unread may lie in the messages left out before the newest", () => {
    const newest = Array.from({ length: INBOX_BOUNDS.MAX_MESSAGES_READ }, (_, at) =>
      said(`newest-${at}`, 100 + at),
    );

    const long = [said("opened", 0), ...newest];

    expect(catchUpNewFrom({ thread: long, unread: true, readThrough: 50 }, READER)).toBeUndefined();
  });
});

describe("catchUpDraft", () => {
  const decide = (multiple: boolean): InboxKnownAsk => ({
    type: INBOX_ASK.DECIDE,
    options: [{ label: "Cut it now" }, { label: "Wait" }, { label: "Ask Ada" }],
    multiple,
    recommended: "Cut it now",
    recommendations: ["Cut it now", "Ask Ada"],
    status: INBOX_ASK_STATUS.OPEN,
  });

  it.each([
    { multiple: false, picked: ["Cut it now"] },
    { multiple: true, picked: ["Cut it now", "Ask Ada"] },
  ])("picks the recommended options of a decide (multiple: $multiple)", ({ multiple, picked }) => {
    expect(catchUpDraft(decide(multiple), EMPTY_INBOX_DRAFT).choices).toEqual(picked);
  });

  it.each([
    { held: "a pick", draft: { ...EMPTY_INBOX_DRAFT, choices: ["Wait"] } },
    { held: "words", draft: { ...EMPTY_INBOX_DRAFT, note: "Hold off until Friday" } },
  ])("leaves a draft that already holds $held", ({ draft }) => {
    expect(catchUpDraft(decide(false), draft)).toBe(draft);
  });

  it("fills a field with its recommended value", () => {
    const ask: InboxKnownAsk = {
      type: INBOX_ASK.ANSWER,
      fields: [
        { type: INBOX_FIELD.SELECT, label: "Region", options: ["us", "eu"], recommended: "eu" },
        { type: INBOX_FIELD.TEXT, label: "Why" },
      ],
      status: INBOX_ASK_STATUS.OPEN,
    };

    expect(catchUpDraft(ask, EMPTY_INBOX_DRAFT).values).toEqual([{ label: "Region", value: "eu" }]);
  });
});

describe("catchUpDeck", () => {
  const run = catchUpRun(["first", "second", "third"]);

  it("brings back the skipped ask in front with Undo, and offers no Undo after a Send", () => {
    const skipped = catchUpLeave(run, "first", CATCH_UP_LEFT.SKIPPED);
    const undone = catchUpUndo(skipped);
    const sent = catchUpLeave(undone, "first", CATCH_UP_LEFT.SENT);

    expect(catchUpDeck(skipped, undefined)).toMatchObject({ front: "second", skipped: 1 });
    expect(catchUpDeck(undone, undefined)).toMatchObject({ front: "first", remaining: 3 });
    expect(catchUpDeck(catchUpUndo(sent), undefined)).toMatchObject({ front: "second", sent: 1 });
  });

  it("passes over an ask answered elsewhere during the run", () => {
    expect(catchUpDeck(run, new Set(["first", "third"]))).toMatchObject({
      front: "first",
      behind: "third",
      remaining: 2,
    });
  });

  it("places a requested ask at the front of the run", () => {
    expect(catchUpRun(["first", "second", "third"], "third").order).toEqual([
      "third",
      "first",
      "second",
    ]);
    expect(catchUpRun(["first", "second"], "missing").order).toEqual(["first", "second"]);
    expect(catchUpOnWords(6)).toBe("Catch up on 6");
  });

  it("offers Undo after Later even once the reminder hides the ask from Needs you, and keeps it in front while restoring", () => {
    const putOff = catchUpLeave(run, "first", CATCH_UP_LEFT.LATER);
    const remaining = new Set(["second", "third"]);

    expect(catchUpUndoable(putOff, remaining)).toBe(true);
    expect(catchUpDeck(putOff, remaining)).toMatchObject({ front: "second", later: 1 });
    expect(catchUpTally(catchUpDeck(putOff, remaining))).toBe("1 in Later.");

    const undone = catchUpUndo(putOff);

    expect(catchUpDeck(undone, remaining, new Set(["first"]))).toMatchObject({
      front: "first",
      behind: "second",
      remaining: 3,
      later: 0,
    });
  });

  it("undoes multiple consecutive skips in reverse order until the stack is empty", () => {
    const skippedAll = ["first", "second", "third"].reduce(
      (held, id) => catchUpLeave(held, id, CATCH_UP_LEFT.SKIPPED),
      run,
    );

    expect(catchUpDeck(skippedAll, undefined)).toMatchObject({
      front: undefined,
      remaining: 0,
      skipped: 3,
    });
    expect(catchUpUndoNext(skippedAll, undefined)).toBe("third");

    const backThird = catchUpUndo(skippedAll);
    expect(catchUpDeck(backThird, undefined)).toMatchObject({
      front: "third",
      behind: undefined,
      remaining: 1,
      skipped: 2,
    });
    expect(catchUpUndoable(backThird, undefined)).toBe(true);
    expect(catchUpUndoNext(backThird, undefined)).toBe("second");

    const backSecond = catchUpUndo(backThird);
    expect(catchUpDeck(backSecond, undefined)).toMatchObject({
      front: "second",
      behind: "third",
      remaining: 2,
      skipped: 1,
    });
    expect(catchUpUndoNext(backSecond, undefined)).toBe("first");

    const backFirst = catchUpUndo(backSecond);
    expect(catchUpDeck(backFirst, undefined)).toMatchObject({
      front: "first",
      behind: "second",
      remaining: 3,
      skipped: 0,
    });
    expect(catchUpUndoable(backFirst, undefined)).toBe(false);
    expect(catchUpUndoNext(backFirst, undefined)).toBeUndefined();
    expect(catchUpUndo(backFirst)).toBe(backFirst);
  });

  it("re-pushes an ask skipped again after undoing, and clears the stack on Send", () => {
    const skippedTwo = catchUpLeave(
      catchUpLeave(run, "first", CATCH_UP_LEFT.SKIPPED),
      "second",
      CATCH_UP_LEFT.SKIPPED,
    );

    const undoneSecond = catchUpUndo(skippedTwo);
    const skippedSecondAgain = catchUpLeave(undoneSecond, "second", CATCH_UP_LEFT.SKIPPED);

    expect(catchUpUndoNext(skippedSecondAgain, undefined)).toBe("second");
    expect(catchUpDeck(catchUpUndo(catchUpUndo(skippedSecondAgain)), undefined)).toMatchObject({
      front: "first",
      remaining: 3,
      skipped: 0,
    });

    const sentThird = catchUpLeave(skippedSecondAgain, "third", CATCH_UP_LEFT.SENT);
    expect(catchUpUndoable(sentThird, undefined)).toBe(false);
    expect(catchUpUndo(sentThird)).toBe(sentThird);
  });

  it("skips over a stacked ask answered elsewhere and restores an earlier Later ask", () => {
    const putOffFirst = catchUpLeave(run, "first", CATCH_UP_LEFT.LATER);
    const skippedSecond = catchUpLeave(putOffFirst, "second", CATCH_UP_LEFT.SKIPPED);
    const skippedThird = catchUpLeave(skippedSecond, "third", CATCH_UP_LEFT.SKIPPED);

    const stillAsks = new Set(["second"]);
    const stillOpen = new Set(["first", "second"]);

    expect(catchUpUndoNext(skippedThird, stillAsks, stillOpen)).toBe("second");

    const backSecond = catchUpUndo(skippedThird, stillAsks, stillOpen);
    expect(catchUpDeck(backSecond, stillAsks)).toMatchObject({
      front: "second",
      remaining: 1,
      later: 1,
      skipped: 1,
    });
    expect(catchUpUndoNext(backSecond, stillAsks, stillOpen)).toBe("first");

    const backFirst = catchUpUndo(backSecond, stillAsks, stillOpen);
    expect(catchUpDeck(backFirst, stillAsks, new Set(["first"]))).toMatchObject({
      front: "first",
      behind: "second",
      remaining: 2,
      later: 0,
    });
    expect(catchUpUndoable(backFirst, stillAsks, stillOpen)).toBe(false);

    const answeredLater = catchUpLeave(
      catchUpLeave(run, "first", CATCH_UP_LEFT.SKIPPED),
      "second",
      CATCH_UP_LEFT.LATER,
    );

    expect(catchUpUndoNext(answeredLater, new Set(["first"]), new Set(["first"]))).toBe("first");
    expect(
      catchUpDeck(
        catchUpUndo(answeredLater, new Set(["first"]), new Set(["first"])),
        new Set(["first"]),
      ),
    ).toMatchObject({
      front: "first",
      remaining: 1,
      skipped: 0,
      later: 1,
    });
  });
});

describe("catchUpSend", () => {
  const asked = (ask: InboxKnownAsk): readonly InboxMessage[] => [
    { id: "asked", author: INBOX_MESSAGE_AUTHOR.AGENT, text: "asked", createdAt: 10, ask },
  ];

  it("blocks a decide with nothing picked", () => {
    const thread = asked({
      type: INBOX_ASK.DECIDE,
      options: [{ label: "Cut it now" }, { label: "Wait" }],
      status: INBOX_ASK_STATUS.OPEN,
    });

    expect(catchUpSend(thread, EMPTY_INBOX_DRAFT).kind).toBe(CATCH_UP_SEND.BLOCKED);
  });

  it("sends a decide with typed words and no pick as an answer in words", () => {
    const thread = asked({
      type: INBOX_ASK.DECIDE,
      options: [{ label: "Cut it now" }, { label: "Wait" }],
      status: INBOX_ASK_STATUS.OPEN,
    });

    expect(catchUpSend(thread, { ...EMPTY_INBOX_DRAFT, note: "Wait until Monday" })).toMatchObject({
      kind: CATCH_UP_SEND.SENDS,
      detail: "Answer in words",
      draft: { note: "Wait until Monday" },
    });
  });

  it.each([
    { pressed: undefined, sent: INBOX_REPLY.DONE },
    { pressed: INBOX_REPLY.NOT_DONE, sent: INBOX_REPLY.NOT_DONE },
  ])("sends a do ask pressed $pressed as $sent", ({ pressed, sent }) => {
    const thread = asked({
      type: INBOX_ASK.DO,
      steps: ["Rotate the key", "Restart the worker"],
      status: INBOX_ASK_STATUS.OPEN,
    });

    expect(catchUpSend(thread, { ...EMPTY_INBOX_DRAFT, press: pressed })).toMatchObject({
      kind: CATCH_UP_SEND.SENDS,
      draft: { press: sent },
    });
  });
});
