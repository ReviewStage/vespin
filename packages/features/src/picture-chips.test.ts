import { describe, expect, it } from "vitest";
import { chipMoves, NO_CHIPS_SEEN, reservedPictures } from "./picture-chips.js";

const BEFORE = "It goes against desktop ";

const TYPED = "It goes against desktop [Picture 1] when";

function readingFirst(words: string) {
  const pending = reservedPictures([], ["pasted"]);

  return chipMoves(words, { attached: [], pending }, NO_CHIPS_SEEN).seen;
}

describe("chipMoves", () => {
  it("places a pasted picture's chip at the paste, so words typed while it reads go after it", () => {
    const pending = reservedPictures([], ["pasted"]);
    const pasted = chipMoves(BEFORE, { attached: [], pending }, NO_CHIPS_SEEN);
    const typing = chipMoves(TYPED, { attached: [], pending }, pasted.seen);

    const read = chipMoves(
      TYPED,
      { attached: [{ id: "pasted", name: "Picture 1" }], pending: [] },
      typing.seen,
    );

    expect(pasted.place).toEqual(["Picture 1"]);
    expect(read).toMatchObject({ place: [], detach: [], words: undefined });
  });

  it.each([
    [TYPED, "It goes against desktop when"],
    ["hello[Picture 1] world", "hello world"],
    ["`[Picture 1]` see [Picture 1] here", "`[Picture 1]` see here"],
  ])("takes a refused picture's chip out of %j and leaves the words around it", (words, kept) => {
    expect(chipMoves(words, { attached: [], pending: [] }, readingFirst(words)).words).toBe(kept);
  });

  it("places a new picture's chip once a refused one is taken out", () => {
    const next = [{ id: "next", name: "Picture 2" }];
    const refused = chipMoves(TYPED, { attached: [], pending: next }, readingFirst(TYPED));
    const after = chipMoves(refused.words ?? "", { attached: [], pending: next }, refused.seen);

    expect(after.place).toEqual(["Picture 2"]);
  });

  it("keeps the same seen state with no moves when no pictures are held or pending", () => {
    const longText = "Typing a long message without any attached pictures. ".repeat(50);
    const result = chipMoves(longText, { attached: [] }, NO_CHIPS_SEEN);

    expect(result.seen).toBe(NO_CHIPS_SEEN);
    expect(result).toMatchObject({ detach: [], place: [], words: undefined });
  });
});
