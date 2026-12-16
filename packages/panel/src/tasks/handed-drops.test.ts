import { expect, test } from "vitest";
import { droppedOf } from "./handed-drops.js";

function dropped(files: readonly File[], data: Readonly<Record<string, string>>) {
  return droppedOf({ files, getData: (format) => data[format] ?? "" });
}

test("a drop from Finder hands its files and leaves its file names out of the words", () => {
  const picture = new File(["png"], "shot.png", { type: "image/png" });

  expect(dropped([picture], { "text/plain": "shot.png" })).toEqual({
    files: [picture],
    words: undefined,
  });
});

test("dragged text is handed as words", () => {
  expect(dropped([], { "text/plain": "  look at this  " })).toEqual({
    files: [],
    words: "look at this",
  });
});

test("a link dragged with no text is handed as its first address", () => {
  expect(
    dropped([], {
      "text/uri-list": "# from a page\r\nhttps://example.com/a\r\nhttps://example.com/b",
    }),
  ).toEqual({ files: [], words: "https://example.com/a" });
});

test("a drag that carries nothing readable hands nothing", () => {
  expect(dropped([], {})).toBeUndefined();
});
