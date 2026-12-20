import { it } from "@effect/vitest";
import { RETIRED_TOOL } from "@repo/features/agent-tools";
import { MESSAGE_AUTHOR } from "@repo/wire";
import {
  readStoredUIMessages,
  TOOL_PART_STATE,
  UNREGISTERED_TOOL_PART,
} from "@repo/wire/ui-messages";
import { Effect } from "effect";
import { describe, expect } from "vitest";
import { CODER_TOOL_SET } from "./tool-set.js";

describe("the stored tool set", () => {
  it.effect.each([
    [RETIRED_TOOL.ADD_SUGGESTION, { label: "Fix the refresh" }],
    [RETIRED_TOOL.CREATE_AUTOMATION, { name: "Weekly check" }],
    [RETIRED_TOOL.UPDATE_AUTOMATION, { automationId: "automation_1", name: "Monthly check" }],
  ] as const)("keeps a retired %s call in a stored transcript", ([tool, input]) =>
    Effect.gen(function* () {
      const part = {
        type: `tool-${tool}`,
        toolCallId: "call_1",
        state: TOOL_PART_STATE.OUTPUT_AVAILABLE,
        input,
        output: { added: true },
      };

      const stored = {
        id: "message_1",
        role: "assistant",
        metadata: { author: MESSAGE_AUTHOR.MODEL },
        parts: [part],
      };

      const read = yield* readStoredUIMessages(
        [stored],
        CODER_TOOL_SET,
        UNREGISTERED_TOOL_PART.DROP,
      );

      expect(read).toEqual({ ok: true, value: [stored] });
    }),
  );
});
