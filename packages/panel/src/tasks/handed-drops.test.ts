import { DROP_PAYLOAD } from "@repo/ui";
import { expect, test } from "vitest";
import { handedOf } from "./handed-drops.js";

test("a drop from Finder hands its files and no words", () => {
  const picture = new File(["png"], "shot.png", { type: "image/png" });

  expect(handedOf({ kind: DROP_PAYLOAD.FILES, files: [picture] })).toEqual({
    files: [picture],
    words: undefined,
  });
});

test("a dragged link is handed as its address, not its title", () => {
  expect(
    handedOf({ kind: DROP_PAYLOAD.LINK, link: "https://example.com/a", text: "Example page" }),
  ).toEqual({ files: [], words: "https://example.com/a" });
});

test("dragged text is handed trimmed, and blank text hands no words", () => {
  expect(handedOf({ kind: DROP_PAYLOAD.TEXT, text: "  look at this  " })).toEqual({
    files: [],
    words: "look at this",
  });
  expect(handedOf({ kind: DROP_PAYLOAD.TEXT, text: "   " })).toEqual({
    files: [],
    words: undefined,
  });
});
