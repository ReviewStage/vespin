import { describe, expect, it } from "vitest";
import { type DrawnRead, type KeptSends, sendingUntilDrawn } from "./manager-chat-thread-read.js";

interface Send {
  readonly clientKey: string;
  readonly sentAt: number;
  readonly refused?: { readonly failure: string };
}

const NOTHING_KEPT: KeptSends<Send> = new Map();

const OLDER: Send = { clientKey: "older", sentAt: 1_000, refused: { failure: "unanswered" } };

const REPLY: Send = { clientKey: "reply", sentAt: 2_000 };

const REPLY_STORED_AT = new Map([[REPLY.clientKey, 7]]);

const CARD_BEHIND: DrawnRead = { keys: new Set(["root"]), newest: 4 };

function settledWhileCardLags() {
  const sent = sendingUntilDrawn(NOTHING_KEPT, [OLDER, REPLY], CARD_BEHIND, new Map());

  return sendingUntilDrawn(sent.kept, [OLDER], CARD_BEHIND, REPLY_STORED_AT);
}

describe("sendingUntilDrawn", () => {
  it("keeps a settled reply in send order while the card's read lags behind it", () => {
    expect(settledWhileCardLags().sending).toEqual([OLDER, REPLY]);
  });

  it("lets a settled reply go once the card's read moved past it without it", () => {
    const lagging = settledWhileCardLags();
    const movedPast: DrawnRead = { keys: new Set(["root", "a", "b", "c"]), newest: 10 };

    expect(sendingUntilDrawn(lagging.kept, [OLDER], movedPast, REPLY_STORED_AT).sending).toEqual([
      OLDER,
    ]);
  });
});
