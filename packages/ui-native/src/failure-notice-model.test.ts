// failure-notice-model.test.ts -- the offline notice said once a stretch however many writes fail under it, a refusal always said anew, its Try again said once, a settle said as pressed withdrawn by its own write alone, and nothing left standing for an account that is gone.

import { describe, expect, it } from "vitest";
import {
  NO_NOTICE,
  NOTICE_KIND,
  noticeAsked,
  noticeCleared,
  noticeGone,
  noticeOnline,
  noticeWithdrawn,
} from "./failure-notice-model.js";

const OFFLINE = { kind: NOTICE_KIND.OFFLINE, words: "You're offline." } as const;

const REFUSED = {
  kind: NOTICE_KIND.REFUSED,
  words: "The task could not be pinned. Try again.",
} as const;

describe("the failure notice", () => {
  it("lets a settle said as it was pressed go once its write withdraws it, but never a notice said since in its place", () => {
    const resolved = { kind: NOTICE_KIND.DONE, words: "Resolved", undo: () => undefined } as const;
    const said = noticeAsked(NO_NOTICE, resolved);
    expect(noticeWithdrawn(said, resolved).shown).toBeUndefined();
    const replaced = noticeAsked(said, REFUSED);
    expect(noticeWithdrawn(replaced, resolved).shown?.words).toBe(REFUSED.words);
  });

  it("says the phone is offline once a stretch, even after that notice went, and again once it was back online", () => {
    const said = noticeAsked(NO_NOTICE, OFFLINE);
    const gone = noticeGone(said, said.serial);
    expect(noticeAsked(gone, OFFLINE).shown).toBeUndefined();
    const back = noticeOnline(gone);
    expect(noticeAsked(back, OFFLINE).shown?.words).toBe(OFFLINE.words);
  });

  it("says a refusal anew even in the same words, replacing what stood", () => {
    const first = noticeAsked(noticeAsked(NO_NOTICE, OFFLINE), REFUSED);
    const again = noticeAsked(first, REFUSED);
    expect(again.shown).not.toBe(first.shown);
    expect(again.shown?.words).toBe(REFUSED.words);
  });

  it("says Try again once where the notice offers it as a button, and keeps the words' own where it offers none", () => {
    const pressed = noticeAsked(NO_NOTICE, { ...REFUSED, retry: () => undefined });
    expect(pressed.shown?.words).toBe("The task could not be pinned.");
    expect(noticeAsked(NO_NOTICE, REFUSED).shown?.words).toBe(REFUSED.words);
  });

  it("lets a refusal and its Try again go once the account is gone, and says the next one", () => {
    const said = noticeAsked(NO_NOTICE, { ...REFUSED, retry: () => undefined });
    const cleared = noticeCleared(said);
    expect(cleared.shown).toBeUndefined();
    expect(noticeAsked(cleared, REFUSED).shown?.serial).toBeGreaterThan(said.serial);
  });
});
