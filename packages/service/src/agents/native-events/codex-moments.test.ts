import { CODEX_TOOL } from "@repo/features/agent-tools";
import { describe, expect, it } from "vitest";
import { codexMoments } from "./codex-moments.js";
import { NATIVE_MOMENT, type NativeHeld, PLAN_STATUS } from "./native-moments.js";

const THREAD = "00000000-0000-4000-8000-000000000002";

const HELD: NativeHeld = {
  callName: () => undefined,
  session: THREAD,
  sequence: 1,
  planLimited: false,
};

const SLEEP = { type: "sleep", id: "sleep_1", durationMs: 43_200_000 };

function itemNotice(method: string) {
  return { method, params: { item: SLEEP, threadId: THREAD, turnId: "turn_1" } };
}

describe("a Codex clock.sleep item", () => {
  it("reaches the transcript as a sleep call with its duration while it sleeps, and settles once Codex wakes", () => {
    const started = codexMoments(itemNotice("item/started"), HELD);
    const completed = codexMoments(itemNotice("item/completed"), HELD);

    expect(started).toEqual([
      {
        kind: NATIVE_MOMENT.TOOL_STARTED,
        callId: SLEEP.id,
        name: CODEX_TOOL.SLEEP,
        input: { durationMs: SLEEP.durationMs },
      },
    ]);
    expect(completed.map((moment) => moment.kind)).toContain(NATIVE_MOMENT.TOOL_SETTLED);
  });
});

describe("a Codex turn its ChatGPT sign-in was refused", () => {
  it("signs the plan out though Codex tagged the 401 other", () => {
    const failed = codexMoments(
      {
        method: "turn/completed",
        params: {
          threadId: THREAD,
          turn: {
            id: "turn_1",
            status: "failed",
            error: {
              message: "failed workspace routing discovery unauthorized (401)",
              codexErrorInfo: "other",
              additionalDetails: null,
            },
          },
        },
      },
      HELD,
    );

    expect(failed).toContainEqual({ kind: NATIVE_MOMENT.PLAN, status: PLAN_STATUS.INVALID });
  });
});
