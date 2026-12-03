import { GEMINI_UNANSWERED, RUNNER_UNANSWERED } from "@repo/agent-runner/protocol";
import { describe, expect, it } from "vitest";
import { TURN_DEADLINE } from "./turn-deadline.js";

// Note that a throttled renewal can leave a running turn's deadline this close, so a runner's
// own silence watchdog must fire inside it, or the sweep fails the turn `no_progress` first.
const SHORTEST_PROGRESS_WINDOW_MS = TURN_DEADLINE.PROGRESS_MS - TURN_DEADLINE.RENEW_AFTER_MS;

describe("a harness's silence watchdog", () => {
  it.each([
    ["Claude Code and Cursor", RUNNER_UNANSWERED.SILENCE_MS],
    ["Gemini", GEMINI_UNANSWERED.SILENCE_MS],
  ])("ends a silent %s turn before the service's progress deadline can", (_harness, silenceMs) => {
    expect(silenceMs).toBeLessThan(SHORTEST_PROGRESS_WINDOW_MS);
  });
});
