/**
 * claude-goals.test.ts -- the moves of Claude Code's goal a launch posts, read only from what https://code.claude.com/docs/en/goal documents: the `/goal` lines it hands the CLI, and the warning of an error that cleared the goal.
 */

import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { GOAL_EVENT } from "@repo/wire/ui-messages";
import { describe, expect, it } from "vitest";
import { goalClearedBy, goalLineMove } from "./claude-goals.js";

const CONDITION = "every billing test passes";

describe("goalLineMove", () => {
  it.each([
    { line: `/goal ${CONDITION}`, standing: undefined, move: [GOAL_EVENT.SET, CONDITION] },
    // The documented grammar knows no pause, so the word is the goal's condition.
    { line: "/goal pause", standing: CONDITION, move: [GOAL_EVENT.SET, "pause"] },
    { line: "/goal clear", standing: CONDITION, move: [GOAL_EVENT.CLEARED, CONDITION] },
    // A resumed session's goal, which Claude Code restored, is cleared unnamed.
    { line: "/goal cancel", standing: undefined, move: [GOAL_EVENT.CLEARED, ""] },
    { line: "/goal", standing: CONDITION, move: undefined },
    { line: `/goal ${"x".repeat(4001)}`, standing: undefined, move: undefined },
    { line: "Run the billing tests.", standing: CONDITION, move: undefined },
  ])("reads $line as the move the documented command makes", ({ line, standing, move }) => {
    const said = goalLineMove(line, standing);

    expect(said === undefined ? undefined : [said.event, said.condition]).toEqual(move);
  });
});

describe("goalClearedBy", () => {
  const warning =
    "Goal cleared after an unrecoverable error: credit balance is too low. Run /goal again to continue";

  /** A warning banner as the SDK's reference types it (`SDKInformationalMessage`). */
  const banner = (content: string): SDKMessage => ({
    type: "system",
    subtype: "informational",
    content,
    level: "warning",
    uuid: "00000000-0000-4000-8000-000000000001",
    session_id: "session",
  });

  it("reads the documented warning as the goal cleared, its words the reason, and no other banner", () => {
    expect(goalClearedBy(banner(warning), CONDITION)).toMatchObject({
      event: GOAL_EVENT.CLEARED,
      condition: CONDITION,
      reason: warning,
    });
    expect(goalClearedBy(banner("Context is 80% full"), CONDITION)).toBeUndefined();
  });
});
