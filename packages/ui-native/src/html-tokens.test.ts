import { describe, expect, it } from "vitest";
import { HTML_TOKEN, htmlTokens } from "./html-tokens.js";

describe("htmlTokens", () => {
  // A tag that never closes, or one tag after another with no `>` between, sent a pattern back over the words after each `<`.
  it.each([
    ["a tag that never closes", `<a ${"b ".repeat(50_000)}`],
    ["`<` after `<` with no `>`", "<a".repeat(50_000)],
    ["a tag past its bound", `<a ${"b ".repeat(50_000)}>after`],
  ])("reads %s in one pass, drawing no tag of it", (_, html) => {
    expect(htmlTokens(html).filter((token) => token.kind !== HTML_TOKEN.TEXT)).toEqual([]);
  });

  // An image whose alt words held a double quote inside single quotes was read as a tag left open, dropping it and the words after it.
  it("reads a quoted value of either kind as one, the other quote and a `>` inside it as its words", () => {
    expect(
      htmlTokens(`<img alt='13" display' title="a > b" src="https://example.com/shot.png">after`),
    ).toEqual([
      {
        kind: HTML_TOKEN.OPEN,
        name: "img",
        attributes: new Map([
          ["alt", '13" display'],
          ["title", "a > b"],
          ["src", "https://example.com/shot.png"],
        ]),
        alone: true,
      },
      { kind: HTML_TOKEN.TEXT, text: "after" },
    ]);
  });
});
