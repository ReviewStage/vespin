import { describe, expect, it } from "vitest";
import { readOnlyTerminalLook, TERMINAL_STATE, terminalLook } from "./terminal-model.js";

describe("terminalLook", () => {
  it("says it is connecting in the terminal's own bar, with no header to say it", () => {
    expect(terminalLook({ kind: TERMINAL_STATE.CONNECTING }).bar).toEqual({
      words: "Connecting…",
      busy: true,
      late: true,
    });
  });

  it("draws no bar over a connected shell", () => {
    expect(terminalLook({ kind: TERMINAL_STATE.ATTACHED }).bar).toBeUndefined();
  });

  it("tells a run action's ended terminal how to start it again", () => {
    expect(readOnlyTerminalLook({ kind: TERMINAL_STATE.EXITED, code: 0 }).bar?.words).toBe(
      "This run action’s terminal ended. Run the action to start it again.",
    );
  });
});
