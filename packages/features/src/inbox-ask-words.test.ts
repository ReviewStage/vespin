import { describe, expect, it } from "vitest";
import { askSummaryWords } from "./inbox-ask-words.js";
import { INBOX_ASK, INBOX_FIELD } from "./inbox-wire.js";

describe("askSummaryWords", () => {
  it("names a long form's first fields and counts the rest", () => {
    const labels = ["Name", "Email", "Team", "Role", "Start date", "Laptop", "Notes"];
    const fields = labels.map((label) => ({ type: INBOX_FIELD.TEXT, label }));

    expect(askSummaryWords({ type: INBOX_ASK.ANSWER, fields })).toBe(
      "Fill in · Name, Email, Team, Role, 3 more",
    );
  });
});
