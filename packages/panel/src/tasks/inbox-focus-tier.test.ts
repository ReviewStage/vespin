import { PRIORITY_GROUP } from "@repo/features/inbox-priority-model";
import { expect, test } from "vitest";
import {
  FOCUS_CHECKPOINT_START,
  type FocusTier,
  focusCheckpointed,
  focusCheckpointPassed,
  focusContinueWords,
  focusTierPlace,
  focusUpNextWords,
} from "./inbox-focus-tier.js";

const { NOW, NEXT, LATER, UNRANKED } = PRIORITY_GROUP;

const QUEUE: readonly FocusTier[] = [NOW, NOW, NOW, NEXT, NEXT, UNRANKED, LATER];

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

test("leaving Now holds the Now is clear checkpoint until the reader continues into Next and Later", () => {
  const inNow = focusCheckpointed(FOCUS_CHECKPOINT_START, NOW);
  expect(inNow.holding).toBe(false);

  const cleared = focusCheckpointed(inNow, NEXT);
  expect(cleared.holding).toBe(true);
  expect(focusContinueWords(NEXT)).toBe("Continue to Next");
  expect(focusUpNextWords([UNRANKED, NEXT, NEXT, LATER])).toBe(
    "Up next: 1 not ranked yet · 2 in Next · 1 in Later",
  );

  const onward = focusCheckpointPassed(cleared);
  expect(onward.holding).toBe(false);
  expect(focusCheckpointed(onward, NEXT).holding).toBe(false);
  expect(focusCheckpointed(onward, LATER).holding).toBe(false);
});

test("a checkpoint still held when Next empties carries on to Later, and a new Now card lifts it", () => {
  const cleared = focusCheckpointed(focusCheckpointed(FOCUS_CHECKPOINT_START, NOW), NEXT);
  const later = focusCheckpointed(cleared, LATER);

  expect(later.holding).toBe(true);
  expect(focusContinueWords(LATER)).toBe("Continue to Later");
  expect(focusCheckpointed(later, NOW).holding).toBe(false);
});

test("a session that opens with no Now card shows no checkpoint", () => {
  const next = focusCheckpointed(FOCUS_CHECKPOINT_START, NEXT);

  expect(next.holding).toBe(false);
  expect(focusCheckpointed(next, LATER).holding).toBe(false);
  expect(focusContinueWords(UNRANKED)).toBe("Continue");
});
