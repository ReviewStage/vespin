import { PRIORITY_GROUP } from "@repo/features/inbox-priority-model";
import { expect, test } from "vitest";
import {
  FOCUS_CHECKPOINT_START,
  type FocusQueued,
  type FocusTier,
  focusCheckpointed,
  focusCheckpointPassed,
  focusContinueWords,
  focusTierPlace,
  focusUpNextWords,
} from "./inbox-focus-tier.js";

const { NOW, NEXT, LATER, UNRANKED } = PRIORITY_GROUP;

const QUEUE: readonly FocusTier[] = [NOW, NOW, NOW, NEXT, NEXT, UNRANKED, LATER];

function queued(...cards: (readonly [string, FocusTier])[]): readonly FocusQueued[] {
  return cards.map(([key, tier]) => ({ key, tier }));
}

test("the Focus counter counts only the live card's tier, so Now reads as a reachable goal", () => {
  expect(focusTierPlace(QUEUE, 0)).toEqual({ at: 1, total: 3, within: "Now" });
  expect(focusTierPlace(QUEUE, 2)).toEqual({ at: 3, total: 3, within: "Now" });
  expect(focusTierPlace(QUEUE, 4)).toEqual({ at: 2, total: 2, within: "Next" });
  expect(focusTierPlace(QUEUE, 6)).toEqual({ at: 1, total: 1, within: "Later" });
});

test("an unranked card or the Recent order counts the whole queue with no tier", () => {
  expect(focusTierPlace(QUEUE, 5)).toEqual({ at: 6, total: 7, within: undefined });
  expect(focusTierPlace([undefined, undefined, undefined], 1)).toEqual({
    at: 2,
    total: 3,
    within: undefined,
  });
});

test("a card no longer in the queue, such as a handled one reached through history, has no place", () => {
  expect(focusTierPlace(QUEUE, -1)).toBeUndefined();
});

test("leaving Now holds the Now is clear checkpoint until the reader continues into Next and Later", () => {
  const queue = queued(["now", NOW], ["next", NEXT], ["later", LATER]);
  const inNow = focusCheckpointed(FOCUS_CHECKPOINT_START, queue, 0);
  expect(inNow.holding).toBe(false);

  const cleared = focusCheckpointed(inNow, queued(["next", NEXT], ["later", LATER]), 0);
  expect(cleared.holding).toBe(true);
  expect(focusContinueWords(NEXT)).toBe("Continue to Next");
  expect(focusUpNextWords([UNRANKED, NEXT, NEXT, LATER])).toBe(
    "Up next: 1 not ranked yet · 2 in Next · 1 in Later",
  );

  const onward = focusCheckpointPassed(cleared);
  expect(onward.holding).toBe(false);
  expect(focusCheckpointed(onward, queued(["next", NEXT], ["later", LATER]), 0).holding).toBe(
    false,
  );
  expect(focusCheckpointed(onward, queued(["later", LATER]), 0).holding).toBe(false);
});

test("leaving Now for an unranked card still holds the checkpoint", () => {
  const inNow = focusCheckpointed(FOCUS_CHECKPOINT_START, queued(["now", NOW]), 0);

  expect(focusCheckpointed(inNow, queued(["fresh", UNRANKED]), 0).holding).toBe(true);
  expect(focusContinueWords(UNRANKED)).toBe("Continue");
});

test("a Now card that comes back behind the held card lifts the checkpoint, but one skipped before it does not", () => {
  const inNow = focusCheckpointed(FOCUS_CHECKPOINT_START, queued(["skipped", NOW], ["a", NOW]), 1);
  const cleared = focusCheckpointed(inNow, queued(["skipped", NOW], ["next", NEXT]), 1);
  expect(cleared.holding).toBe(true);

  const steady = focusCheckpointed(cleared, queued(["skipped", NOW], ["next", NEXT]), 1);
  expect(steady.holding).toBe(true);

  const reopened = queued(["skipped", NOW], ["next", NEXT], ["a", NOW]);
  expect(focusCheckpointed(steady, reopened, 1).holding).toBe(false);
});

test("a held checkpoint carries on when Next empties into Later, and a Now card going live lifts it", () => {
  const inNow = focusCheckpointed(FOCUS_CHECKPOINT_START, queued(["now", NOW]), 0);
  const cleared = focusCheckpointed(inNow, queued(["next", NEXT]), 0);
  const later = focusCheckpointed(cleared, queued(["later", LATER]), 0);

  expect(later.holding).toBe(true);
  expect(focusContinueWords(LATER)).toBe("Continue to Later");
  expect(focusCheckpointed(later, queued(["new", NOW]), 0).holding).toBe(false);
});

test("a session that opens with no Now card shows no checkpoint", () => {
  const next = focusCheckpointed(FOCUS_CHECKPOINT_START, queued(["next", NEXT]), 0);

  expect(next.holding).toBe(false);
  expect(focusCheckpointed(next, queued(["later", LATER]), 0).holding).toBe(false);
});
