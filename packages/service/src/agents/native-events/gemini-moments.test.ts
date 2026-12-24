import assert from "node:assert/strict";
import { GEMINI_SESSION_UPDATE } from "@repo/agent-runner/protocol";
import { AGENT_BOUNDS, PART_CUT_FIELD } from "@repo/features/agent-wire";
import { MESSAGE_ROLE, type WireValue } from "@repo/wire";
import { describe, expect, it } from "vitest";
import { cutMessage } from "../coder-host/part-cut.js";
import { geminiMoments } from "./gemini-moments.js";
import { NATIVE_MOMENT, type NativeHeld } from "./native-moments.js";

const SESSION = "agy-session-fixture";

const HELD: NativeHeld = {
  callName: () => undefined,
  session: SESSION,
  sequence: 1,
  planLimited: false,
};

const ARGUMENTS = { text: "The bill dropped 12% this week." };

function toolCall(fields: {
  readonly name: string;
  readonly kind?: string;
  readonly rawInput: WireValue;
}) {
  return {
    jsonrpc: "2.0",
    method: GEMINI_SESSION_UPDATE,
    params: {
      sessionId: SESSION,
      update: {
        sessionUpdate: "tool_call",
        toolCallId: "call-fixture-1",
        kind: "other",
        status: "pending",
        ...fields,
      },
    },
  };
}

describe("a Gemini agent's call of a workspace tool", () => {
  it("reads a lazily loaded tool's call as its eager call reads", () => {
    const lazy = geminiMoments(
      toolCall({
        name: "call_mcp_tool",
        rawInput: { ServerName: "team", ToolName: "send_to_user", Arguments: ARGUMENTS },
      }),
      HELD,
    );

    const eager = geminiMoments(
      toolCall({ name: "mcp_team_send_to_user", rawInput: ARGUMENTS }),
      HELD,
    );

    assert.ok(eager.length > 0);
    assert.deepEqual(lazy, eager);
  });
});

describe("a Gemini agent's fetch of a web page", () => {
  it("is cut in a transcript once the page is long", () => {
    const parts = geminiMoments(
      toolCall({
        name: "read_url_content",
        kind: "read",
        rawInput: { Url: "https://example.com/" },
      }),
      HELD,
    ).flatMap((moment) =>
      moment.kind === NATIVE_MOMENT.TOOL_STARTED
        ? [{ type: `tool-${moment.name}`, output: "a".repeat(AGENT_BOUNDS.MAX_PART_CHARS + 1) }]
        : [],
    );

    const cut = cutMessage({ id: "message-1", role: MESSAGE_ROLE.ASSISTANT, parts });

    expect(cut.cutParts).toMatchObject([{ index: 0, field: PART_CUT_FIELD.OUTPUT }]);
  });
});
