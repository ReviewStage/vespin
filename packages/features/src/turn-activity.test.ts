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

describe("a running call's label", () => {
  it("is the model's own words, and none where it wrote none", () => {
    expect(toolActivity("read the\n store")).toBe("Read the store");
    expect(toolActivity(" ")).toBeUndefined();
    expect(toolActivity(undefined)).toBeUndefined();
  });
});
