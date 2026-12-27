import { describe, expect, it } from "vitest";
import { NOTHING_HEARD, thinkingActivity, thinkingHeard, toolActivity } from "./turn-activity.js";

function shownAfterEach(deltas: readonly string[]): readonly (string | undefined)[] {
  let heard = NOTHING_HEARD;

  return deltas.map((delta) => {
    heard = thinkingHeard(heard, delta);

    return thinkingActivity(heard);
  });
}

describe("a thinking heading", () => {
  it("shows once its bold line closes, however its deltas are cut, and stands until the next", () => {
    expect(
      shownAfterEach(["**Reviewing", " the `sync`*", "*", "\n\nI read it.\n\n", "**Fixing it**"]),
    ).toEqual([undefined, undefined, "Reviewing the sync", "Reviewing the sync", "Fixing it"]);
  });

  it("is never bold words inside a sentence", () => {
    expect(shownAfterEach(["This is **important**", " here.\n", "**Note**", " that"])).toEqual([
      undefined,
      undefined,
      "Note",
      undefined,
    ]);
  });
});

describe("a line still being written", () => {
  it("is held only while it can still be a heading, and none of its words are once it cannot", () => {
    const prose = thinkingHeard(NOTHING_HEARD, "The token is hunter2");

    expect(JSON.stringify(prose)).not.toContain("hunter2");
    expect(thinkingActivity(thinkingHeard(prose, " **Reading the store**\n"))).toBeUndefined();
  });

  it("reads the same whether or not its newline comes with it", () => {
    const long = `**Trying sk-${"a1B2".repeat(60)}**`;

    expect(shownAfterEach([long, "\n"]).at(-1)).toBe(shownAfterEach([`${long}\n`]).at(-1));
  });
});

describe("a credential in a label", () => {
  const key = `sk-${"a1B2".repeat(12)}`;

  it("is redacted from a heading and from a call's words, however long, and a path is kept", () => {
    expect(shownAfterEach([`**Trying ${key}**`])).toEqual(["Trying [redacted]"]);
    expect(toolActivity(`${"Try the key ".repeat(9)}${key}`)).not.toContain("sk-");
    expect(toolActivity("Read packages/features/src/credential-redaction")).toBe(
      "Read packages/features/src/credential-redaction",
    );
  });
});

describe("a running call's label", () => {
  it("is the model's own words, and none where it wrote none", () => {
    expect(toolActivity("read the\n store")).toBe("Read the store");
    expect(toolActivity(" ")).toBeUndefined();
    expect(toolActivity(undefined)).toBeUndefined();
  });
});
