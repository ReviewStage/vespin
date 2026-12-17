import { describe, expect, it } from "vitest";
import { agentCallLine, CALL_KIND } from "./turn-rows.js";

describe("an agent call row's one-line preview", () => {
  it("shows a message's words without their Markdown, as the other call rows do", () => {
    const sent = "**Review** the `turn-rows.ts` change\n\nThen open the PR.";

    expect(agentCallLine(CALL_KIND.MESSAGE_AGENT, sent).subject).toBe(
      "Review the turn-rows.ts change",
    );
    expect(agentCallLine(CALL_KIND.START_AGENT, `# ${sent}`).subject).toBe(
      "Review the turn-rows.ts change",
    );
  });
});
