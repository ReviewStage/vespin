import { describe, expect, it } from "vitest";
import { AGENT_CALL_FAILURE } from "./agent-view.js";
import { AGENT_ATTACHMENT_TYPE } from "./agent-wire.js";
import { retryOfLine } from "./refused-line-retry.js";

const REFUSED = { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;

const LINE = {
  clientKey: "key-1",
  text: "Try the other branch",
  attachments: [],
  refused: REFUSED,
} as const;

describe("retryOfLine", () => {
  it("leaves the rewind out once it has landed, and still never steers", () => {
    expect(
      retryOfLine(
        { ...LINE, rewinds: "message-1", refused: { ...REFUSED, rewound: true } },
        { running: true },
      ),
    ).toEqual({ clientKey: "key-1", text: "Try the other branch", steers: false });
  });

  it("asks for the rewind again when it has not landed", () => {
    expect(retryOfLine({ ...LINE, rewinds: "message-1" }, { running: true })).toEqual({
      clientKey: "key-1",
      text: "Try the other branch",
      steers: false,
      rewinds: { messageId: "message-1" },
    });
  });

  it("carries the comment, files, and draft clear, and steers a running turn", () => {
    const carried = {
      comment: { title: "Plan", words: "Split this step" },
      attachments: [{ name: "a.png", mediaType: AGENT_ATTACHMENT_TYPE.PNG, data: "AAAA" }],
      clearsDraft: { placeKey: "agent-1", updatedAt: 1 },
    };

    expect(retryOfLine({ ...LINE, ...carried }, { running: true })).toEqual({
      clientKey: "key-1",
      text: "Try the other branch",
      steers: true,
      ...carried,
    });
  });
});
