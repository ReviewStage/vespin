import assert from "node:assert/strict";
import { GEMINI_SESSION_UPDATE, RUNNER_END, RUNNER_EVENT } from "@repo/agent-runner/protocol";
import { AGENT_BOUNDS, PART_CUT_FIELD } from "@repo/features/agent-wire";
import { MESSAGE_ROLE, type WireValue } from "@repo/wire";
import { Duration } from "effect";
import { describe, expect, it } from "vitest";
import { cutMessage } from "../coder-host/part-cut.js";
import { geminiMoments } from "./gemini-moments.js";
import { limitResetAt, NATIVE_MOMENT, type NativeHeld, PLAN_STATUS } from "./native-moments.js";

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

describe("a Gemini plan's individual quota refusal", () => {
  it.each([
    ["Individual quota reached. Resets in 2h3m14s.", { hours: 2, minutes: 3, seconds: 14 }],
    ["individual quota reached. resets in 45m.", { minutes: 45 }],
    ["Individual quota reached. Resets in 1d2h30m.", { days: 1, hours: 2, minutes: 30 }],
    ["Individual quota reached. Resets in 12.5s.", { seconds: 12.5 }],
    ["Daily usage limit reached. Resets in 3h.", { hours: 3 }],
    ["Individual quota reached.", { minutes: 10 }],
    ["Individual quota reached. Resets in a while.", { minutes: 10 }],
    ["Individual quota reached. Resets in 5 parsecs.", { minutes: 10 }],
  ] as const)("reads %j as a limit and when it resets", (words, after) => {
    const plans = geminiMoments(
      { type: RUNNER_EVENT.END, reason: RUNNER_END.FAILED, detail: `⚠ ${words}` },
      HELD,
    ).flatMap((moment) =>
      moment.kind === NATIVE_MOMENT.PLAN
        ? [[moment.status, moment.keyResets && limitResetAt(moment.keyResets, 0)]]
        : [],
    );

    assert.deepEqual(plans, [
      [PLAN_STATUS.LIMIT_REACHED, Duration.toMillis(Duration.fromInputUnsafe(after))],
    ]);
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
