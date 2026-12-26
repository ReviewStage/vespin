import { USAGE_LIMIT_AGENT } from "@repo/wire/ui-messages";
import { expect, test } from "vitest";
import { usageLimitLine, usageLimitTitle } from "./usage-limit-words.js";

const NOW = new Date(2026, 11, 23, 13).getTime();
const stopped = { agent: USAGE_LIMIT_AGENT.CLAUDE, resetsAt: null };

test.each([
  ["Ultra", "OpenAI API key", "Ultra", "OpenAI API key", undefined],
  [
    "Ultra (ana@work.test)",
    "API key · sk-…a91F",
    "Ultra",
    "API key",
    "Ultra (ana@work.test) to API key · sk-…a91F",
  ],
  ["ana@work.test", "bo@work.test", "Claude plan", "another plan", "ana@work.test to bo@work.test"],
])(
  "a failover from %s to %s says neither an email nor a key's characters",
  (from, to, left, taken, names) => {
    expect(usageLimitLine({ ...stopped, moved: { from, to } }, NOW)).toEqual({
      said: `${left} hit its limit.`,
      next: `Continued on ${taken}.`,
      names,
    });
  },
);

test("a notice carrying the name Cursor had on the wire is drawn as Grok Build", () => {
  expect(usageLimitTitle({ agent: USAGE_LIMIT_AGENT.CURSOR, resetsAt: null })).toBe(
    "Grok Build usage limit reached",
  );
});

test("a pause says when the plan is back", () => {
  const resetsAt = new Date(2026, 11, 23, 17).getTime();

  expect(usageLimitLine({ ...stopped, resetsAt }, NOW).next).toMatch(/^Back at 5:00\sPM\.$/u);
});
