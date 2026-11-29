// agent-approval-model.test.ts -- an answer pressed says how the call came out at once, while the agent's row still lists it waiting.

import { describe, expect, it } from "vitest";
import { HELD_WORDS, type HeldAsk, heldWith, pressedAsk } from "./agent-approval-model.js";
import {
  type AgentPendingApproval,
  APPROVAL_ANSWER,
  type ApprovalAnswer,
} from "./agent-approval-wire.js";

/** A call the agent holds for the member's answer. */
const WAITING: AgentPendingApproval = {
  id: "3e1b0f6d-4a5c-4d8e-9f0a-1b2c3d4e5f60",
  toolUseId: "toolu_01",
  toolName: "Bash",
  title: "Run pnpm test",
  input: { command: "pnpm test" },
  askedAt: 1_764_000_000_000,
};

describe("an answer pressed on a held call", () => {
  it("settles its line as the answer says before the service takes the call off the row", () => {
    const asked: ReadonlyMap<string, HeldAsk<ApprovalAnswer, string>> = new Map([
      [WAITING.id, { approval: WAITING }],
    ]);

    const pressed = new Map(asked).set(
      WAITING.id,
      pressedAsk({ approval: WAITING }, APPROVAL_ANSWER.ALLOW),
    );

    // Note that the agent's row still lists the call waiting, as it does until the service settles it.
    expect(heldWith(pressed, [WAITING], true).get(WAITING.id)?.settled).toBe(HELD_WORDS.ALLOWED);
  });
});
