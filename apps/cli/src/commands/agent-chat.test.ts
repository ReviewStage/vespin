import { describe, expect, it } from "vitest";
import { terminalSafe } from "./agent-chat.js";

describe("terminalSafe", () => {
  it("shows a message's terminal controls as visible escapes, keeping its words and tabs", () => {
    expect(terminalSafe("Rebased\u001b[2J\u001b]0;owned\u0007\tdone\r\u009b")).toBe(
      "Rebased\\u{1b}[2J\\u{1b}]0;owned\\u{7}\tdone\\u{d}\\u{9b}",
    );
  });
});
