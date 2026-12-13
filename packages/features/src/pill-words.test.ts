import { describe, expect, it } from "vitest";
import { filePill, PILL_RUN, typedRunsMarkdown } from "./pill-words.js";

describe("typedRunsMarkdown", () => {
  it("returns plain text unchanged for empty and single-word runs without brackets", () => {
    const longText = "The quick brown fox jumps over the lazy dog. ".repeat(45);

    expect(typedRunsMarkdown([])).toBe("");
    expect(typedRunsMarkdown([{ kind: PILL_RUN.WORDS, text: longText }])).toBe(longText);
  });

  it("escapes literal file markers in typed words while keeping pill markers unescaped", () => {
    expect(typedRunsMarkdown([{ kind: PILL_RUN.WORDS, text: "see [Picture 1]" }])).toBe(
      "see \\[Picture 1]",
    );

    expect(
      typedRunsMarkdown([
        { kind: PILL_RUN.WORDS, text: "see " },
        { kind: PILL_RUN.PILL, pill: filePill("Picture 1") },
      ]),
    ).toBe("see [Picture 1]");
  });
});
