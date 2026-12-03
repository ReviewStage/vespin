import assert from "node:assert/strict";
import { GEMINI_SESSION_UPDATE } from "@repo/agent-runner/protocol";
import type { WireValue } from "@repo/wire";
import { describe, it } from "vitest";
import { geminiMoments } from "./gemini-moments.js";
import type { NativeHeld } from "./native-moments.js";

/**
 * agy calls a workspace tool it loaded lazily through `call_mcp_tool`, and
 * one it loaded eagerly as `mcp_team_<tool>` (`@repo/agent-runner`'s
 * `agy-mcp.ts`); the transcript must read the two alike. Synthetic ids.
 */

const SESSION = "agy-session-fixture";

const HELD: NativeHeld = {
  callName: () => undefined,
  session: SESSION,
  sequence: 1,
  planLimited: false,
};

const ARGUMENTS = { text: "The bill dropped 12% this week." };

function toolCall(fields: { readonly name: string; readonly rawInput: WireValue }) {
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
