import { describe, expect, test } from "vitest";
import {
  NO_NOTICE,
  NOTICE_KIND,
  noticeAsked,
  noticeBottom,
  noticeCleared,
  noticeGone,
  noticeOnline,
  noticeWithdrawn,
} from "./failure-notice-model.js";

describe("noticeBottom", () => {
  test("places the pill above an active dock", () => {
    expect(noticeBottom({ windowBottom: 34, keyboard: 0, tabs: 56, dock: 92, gap: 8 })).toBe(100);
  });

  test("places the pill above the tab bar when no dock stands", () => {
    expect(noticeBottom({ windowBottom: 34, keyboard: 0, tabs: 56, dock: 0, gap: 12 })).toBe(102);
  });

  test("lifts the pill above the keyboard when taller than the tab bar", () => {
    expect(noticeBottom({ windowBottom: 34, keyboard: 336, tabs: 56, dock: 0, gap: 12 })).toBe(348);
  });

  test("rests above the bottom safe area when no dock, tabs, or keyboard stand", () => {
    expect(noticeBottom({ windowBottom: 34, keyboard: 0, tabs: 0, dock: 0, gap: 12 })).toBe(46);
  });
});

describe("notice state", () => {
  test("strips the trailing Try again sentence when retry is attached", () => {
    const state = noticeAsked(NO_NOTICE, {
      kind: NOTICE_KIND.REFUSED,
      words: "The task could not be unpinned. Try again.",
      retry: () => undefined,
    });

    expect(state.shown?.words).toBe("The task could not be unpinned.");
  });

  test("suppresses repeat offline notices until online clears them", () => {
    const first = noticeAsked(NO_NOTICE, {
      kind: NOTICE_KIND.OFFLINE,
      words: "You are offline.",
    });

    const repeat = noticeAsked(first, {
      kind: NOTICE_KIND.OFFLINE,
      words: "Still offline.",
    });

    expect(repeat).toBe(first);

    const back = noticeOnline(repeat);

    expect(back.shown).toBeUndefined();
    expect(back.offlineSaid).toBe(false);
  });

  test("withdraws only the matching notice ask", () => {
    const ask = { kind: NOTICE_KIND.DONE, words: "Section deleted", undo: () => undefined };
    const shown = noticeAsked(NO_NOTICE, ask);

    expect(noticeWithdrawn(shown, { ...ask }).shown).toBeDefined();
    expect(noticeWithdrawn(shown, ask).shown).toBeUndefined();
  });

  test("clears only the matching serial on noticeGone", () => {
    const first = noticeAsked(NO_NOTICE, { kind: NOTICE_KIND.DONE, words: "Resolved" });
    const second = noticeAsked(first, { kind: NOTICE_KIND.DONE, words: "Version restored" });

    expect(noticeGone(second, first.serial).shown?.words).toBe("Version restored");
    expect(noticeGone(second, second.serial).shown).toBeUndefined();
    expect(noticeCleared(second).shown).toBeUndefined();
  });
});
