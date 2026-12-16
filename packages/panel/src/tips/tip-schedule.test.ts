import { tipsSeenFrom, tipsSeenWith } from "@repo/settings";
import { describe, expect, test } from "vitest";
import {
  NO_TIP_SCHEDULE,
  standingTip,
  TIP,
  type Tip,
  type TipSchedule,
  type TipWorld,
  tipChosen,
  tipDismissed,
  tipDue,
  tipPassed,
} from "./tip-schedule.js";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const NOON = new Date(2026, 11, 16, 12).getTime();

function worldAt(now: number, change: Partial<TipWorld> = {}): TipWorld {
  return {
    experiment: true,
    showTips: true,
    staged: false,
    firstAgentAt: NOON - 30 * DAY_MS,
    seen: [],
    used: new Set(),
    now,
    ...change,
  };
}

describe("sidebar tips", () => {
  test("chooses at most one new tip a day, even after the day's tip is dismissed", () => {
    const morning = worldAt(NOON - 3 * HOUR_MS);
    const first = tipChosen(morning, NO_TIP_SCHEDULE);

    expect(standingTip(morning, first)).toBe(TIP.COMMAND_PALETTE);

    const afternoon = worldAt(NOON + 3 * HOUR_MS, {
      seen: tipsSeenFrom(tipsSeenWith(undefined, TIP.COMMAND_PALETTE)),
    });

    const dismissed = tipDismissed(first);

    expect(tipDue(afternoon, dismissed)).toBe(false);
    expect(tipChosen(afternoon, dismissed)).toBe(dismissed);
    expect(standingTip(afternoon, dismissed)).toBeUndefined();

    const tomorrow = { ...afternoon, now: NOON + DAY_MS };

    expect(standingTip(tomorrow, tipChosen(tomorrow, dismissed))).toBe(TIP.CHIEF_OF_STAFF);
  });

  test("a tip left standing stands only until the day rolls over", () => {
    const today = worldAt(NOON);
    const chosen = tipChosen(today, NO_TIP_SCHEDULE);
    const tomorrow = worldAt(NOON + DAY_MS);

    expect(standingTip(tomorrow, chosen)).toBeUndefined();
    expect(standingTip(tomorrow, tipChosen(tomorrow, chosen))).toBe(TIP.CHIEF_OF_STAFF);
  });

  test("a dismissed tip never returns", () => {
    let seen: string | undefined;
    let schedule: TipSchedule = NO_TIP_SCHEDULE;
    const shown: Tip[] = [];

    for (let day = 0; day < 40; day += 1) {
      const world = worldAt(NOON + day * DAY_MS, { seen: tipsSeenFrom(seen) });
      schedule = tipChosen(world, schedule);
      const standing = standingTip(world, schedule);

      if (standing === undefined) continue;
      shown.push(standing);

      if (standing === TIP.MENTIONS) {
        seen = tipsSeenWith(seen, standing);
        schedule = tipDismissed(schedule);
      }
    }

    expect(shown.filter((tip) => tip === TIP.MENTIONS)).toEqual([TIP.MENTIONS]);
  });

  test("Next tip moves to the next open tip without waiting a day", () => {
    const world = worldAt(NOON);
    const chosen = tipChosen(world, NO_TIP_SCHEDULE);

    expect(standingTip(world, tipPassed(world, chosen))).toBe(TIP.CHIEF_OF_STAFF);
  });

  test("skips a tip whose used signal fired, and hides it if it stands", () => {
    const before = worldAt(NOON);
    const chosen = tipChosen(before, NO_TIP_SCHEDULE);

    expect(standingTip(before, chosen)).toBe(TIP.COMMAND_PALETTE);

    const used = worldAt(NOON + HOUR_MS, { used: new Set([TIP.COMMAND_PALETTE]) });

    expect(standingTip(used, chosen)).toBeUndefined();
    expect(standingTip(used, tipChosen(used, NO_TIP_SCHEDULE))).toBe(TIP.CHIEF_OF_STAFF);
  });

  test("shows nothing while the Tips experiment or Show tips is off", () => {
    const chosen = tipChosen(worldAt(NOON), NO_TIP_SCHEDULE);

    for (const off of [{ experiment: false }, { showTips: false }]) {
      const world = worldAt(NOON, off);

      expect(standingTip(world, chosen)).toBeUndefined();
      expect(tipDue(world, NO_TIP_SCHEDULE)).toBe(false);
      expect(tipChosen(world, NO_TIP_SCHEDULE)).toBe(NO_TIP_SCHEDULE);
    }
  });

  test("slows to one tip a week after three in a row are dismissed untried", () => {
    let schedule: TipSchedule = NO_TIP_SCHEDULE;
    let seen: string | undefined;

    for (let day = 0; day < 3; day += 1) {
      const world = worldAt(NOON + day * DAY_MS, { seen: tipsSeenFrom(seen) });
      schedule = tipChosen(world, schedule);
      const standing = standingTip(world, schedule);

      expect(standing).toBeDefined();

      if (standing === undefined) return;
      seen = tipsSeenWith(seen, standing);
      schedule = tipDismissed(schedule);
    }

    const lastChosenAt = NOON + 2 * DAY_MS;

    expect(tipDue(worldAt(lastChosenAt + 3 * DAY_MS, { seen: tipsSeenFrom(seen) }), schedule)).toBe(
      false,
    );
    expect(tipDue(worldAt(lastChosenAt + 7 * DAY_MS, { seen: tipsSeenFrom(seen) }), schedule)).toBe(
      true,
    );
  });

  test("waits until the account is a day past its first agent", () => {
    expect(tipDue(worldAt(NOON, { firstAgentAt: undefined }), NO_TIP_SCHEDULE)).toBe(false);
    expect(tipDue(worldAt(NOON, { firstAgentAt: NOON - HOUR_MS }), NO_TIP_SCHEDULE)).toBe(false);
  });

  test("puts new-user tips first while the account is under two weeks old", () => {
    const young = worldAt(NOON, {
      firstAgentAt: NOON - 3 * DAY_MS,
      seen: [TIP.COMMAND_PALETTE, TIP.CHIEF_OF_STAFF],
    });

    expect(standingTip(young, tipChosen(young, NO_TIP_SCHEDULE))).toBe(TIP.MENTIONS);

    const settled = { ...young, firstAgentAt: NOON - 20 * DAY_MS };

    expect(standingTip(settled, tipChosen(settled, NO_TIP_SCHEDULE))).toBe(TIP.INBOX_KEYS);
  });
});
