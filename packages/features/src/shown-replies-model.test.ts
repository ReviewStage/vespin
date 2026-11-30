/**
 * shown-replies-model.test.ts -- a card holds the replies it drew while its feed stays open: a reply landing adds under them and folds none away, one the read lets go stands where it stood, and the next view weighs the latest afresh.
 */

import { expect, test } from "vitest";
import { shownHolds } from "./shown-replies-model.js";

/** A read of every reply, three drawn. */
const WHOLE = { count: 3, partial: false } as const;

/** A read of the latest replies alone, three drawn. */
const LATEST = { count: 3, partial: true } as const;

/** Replies by their ids, the oldest first. */
function replies(...ids: string[]) {
  return ids.map((id) => ({ id }));
}

/** The ids of what a card draws. */
function ids(drawn: readonly { id: string }[]): string[] {
  return drawn.map(({ id }) => id);
}

test("a reply landing on a card the reader saw adds under its replies and folds none away", () => {
  const holds = shownHolds();

  expect(ids(holds.shown("card", true, replies("a", "b", "c", "d"), WHOLE))).toEqual([
    "b",
    "c",
    "d",
  ]);
  expect(ids(holds.shown("card", true, replies("a", "b", "c", "d", "e"), WHOLE))).toEqual([
    "b",
    "c",
    "d",
    "e",
  ]);
});

test("a card not yet seen draws its latest, and holds them from the draw it is first seen", () => {
  const holds = shownHolds();

  expect(ids(holds.shown("card", false, replies("a", "b", "c"), WHOLE))).toEqual(["a", "b", "c"]);
  expect(ids(holds.shown("card", false, replies("a", "b", "c", "d"), WHOLE))).toEqual([
    "b",
    "c",
    "d",
  ]);
  expect(ids(holds.shown("card", true, replies("a", "b", "c", "d"), WHOLE))).toEqual([
    "b",
    "c",
    "d",
  ]);
  expect(ids(holds.shown("card", false, replies("a", "b", "c", "d", "e"), WHOLE))).toEqual([
    "b",
    "c",
    "d",
    "e",
  ]);
});

test("a card seen with fewer replies than it draws draws every reply that lands after", () => {
  const holds = shownHolds();

  expect(ids(holds.shown("card", true, replies(), WHOLE))).toEqual([]);
  expect(ids(holds.shown("card", true, replies("a", "b", "c", "d"), WHOLE))).toEqual([
    "a",
    "b",
    "c",
    "d",
  ]);
});

test("a held reply a read of the latest alone lets go stands where it stood, under its last copy", () => {
  const holds = shownHolds();
  const held = { id: "b", words: "first" };

  holds.shown("card", true, [held, { id: "c", words: "" }, { id: "d", words: "" }], LATEST);

  expect(
    holds.shown(
      "card",
      true,
      [
        { id: "c", words: "" },
        { id: "d", words: "" },
        { id: "e", words: "" },
      ],
      LATEST,
    ),
  ).toEqual([held, { id: "c", words: "" }, { id: "d", words: "" }, { id: "e", words: "" }]);
});

test("a held reply a read of every reply no longer carries was deleted, and goes", () => {
  const holds = shownHolds();

  holds.shown("card", true, replies("a", "b", "c", "d"), WHOLE);

  expect(ids(holds.shown("card", true, replies("a", "c", "d", "e"), WHOLE))).toEqual([
    "c",
    "d",
    "e",
  ]);
});

test("a held reply that ages out of the latest stands between an older ask's reply the read still carries and the rest", () => {
  const holds = shownHolds();

  holds.shown("card", true, replies("a", "b", "c"), LATEST);

  // The read carries "a", an ask's reply, beside the latest three.
  expect(ids(holds.shown("card", true, replies("a", "c", "d", "e"), LATEST))).toEqual([
    "a",
    "b",
    "c",
    "d",
    "e",
  ]);
});

test("a draw that changes nothing answers the very list the last one did", () => {
  const holds = shownHolds();
  const read = replies("a", "b", "c");
  const first = holds.shown("card", true, read, WHOLE);

  expect(holds.shown("card", true, read, WHOLE)).toBe(first);
});

test("a view opened again draws the latest afresh", () => {
  const first = shownHolds();

  first.shown("card", true, replies("a", "b", "c"), WHOLE);

  expect(ids(shownHolds().shown("card", true, replies("a", "b", "c", "d"), WHOLE))).toEqual([
    "b",
    "c",
    "d",
  ]);
});
