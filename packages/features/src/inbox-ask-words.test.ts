import { describe, expect, it } from "vitest";
import {
  askHeadWords,
  askSummaryWords,
  stepsDoneWords,
  stepsTallyWords,
} from "./inbox-ask-words.js";
import { INBOX_ASK, INBOX_ASK_STATUS, INBOX_FIELD } from "./inbox-wire.js";

describe("askSummaryWords", () => {
  it("names a long form's first fields and counts the rest", () => {
    const labels = ["Name", "Email", "Team", "Role", "Start date", "Laptop", "Notes"];
    const fields = labels.map((label) => ({ type: INBOX_FIELD.TEXT, label }));

    expect(askSummaryWords({ type: INBOX_ASK.ANSWER, fields })).toBe(
      "Fill in · Name, Email, Team, Role, 3 more",
    );
  });
});

describe("stepsDoneWords", () => {
  it("counts each ticked step once, and no tick past the last step", () => {
    expect(stepsDoneWords([], 3)).toBe("0 of 3 done");
    expect(stepsDoneWords([2, 0, 2], 3)).toBe("2 of 3 done");
    expect(stepsDoneWords([0, 1, 2, 3], 3)).toBe("3 of 3 done");
    expect(stepsDoneWords(new Set([1]), 3)).toBe("1 of 3 done");
  });
});

describe("stepsTallyWords", () => {
  it("tallies an answered to-do as ticked over total, never None or All", () => {
    expect(stepsTallyWords([], 3)).toBe("0/3 done");
    expect(stepsTallyWords([2, 0, 2], 3)).toBe("2/3 done");
    expect(stepsTallyWords([0, 1, 2, 3], 3)).toBe("3/3 done");
  });
});

describe("askHeadWords", () => {
  it("heads a to-do as Steps alone, leaving the count to its Select all row", () => {
    const ask = {
      type: INBOX_ASK.DO,
      steps: ["Rotate the key", "Restart the worker", "Watch the logs"],
      status: INBOX_ASK_STATUS.OPEN,
    };

    expect(askHeadWords(ask)).toBe("Steps");
  });
});
