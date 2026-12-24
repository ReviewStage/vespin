import assert from "node:assert/strict";
import { GEMINI_SESSION_UPDATE } from "@repo/agent-runner/protocol";
import type { WireValue } from "@repo/wire";
import { describe, it } from "vitest";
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
  readonly rawInput: WireValue;
  readonly status?: string;
  readonly content?: WireValue;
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

  it("keeps the window picture of an answer agy ends with its offloaded picture's note", () => {
    const answer = {
      status: "ran",
      app: { name: "Mail" },
      kept: {
        picture: { id: "window", mediaType: "image/jpeg", width: 8, height: 6, byteCount: 9 },
      },
    };

    const text = `${JSON.stringify(answer)}\n[Resource offloaded to file:///home/agent/.gemini/antigravity-cli/brain/s/.system_generated/steps/4/media_0.jpg]`;

    const moments = geminiMoments(
      toolCall({
        name: "call_mcp_tool",
        status: "completed",
        rawInput: { ServerName: "team", ToolName: "computer", Arguments: {} },
        content: [{ type: "content", content: { type: "text", text } }],
      }),
      HELD,
    );

    const settled = moments.find((moment) => moment.kind === NATIVE_MOMENT.TOOL_SETTLED);

    assert.deepEqual(settled?.settlement.output, answer);
  });
});
