import { describe, expect, it } from "vitest";
import { chipMoves, NO_CHIPS_SEEN, reservedPictures } from "./picture-chips.js";

const BEFORE = "It goes against desktop ";

const TYPED = "It goes against desktop [Picture 1] when";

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

  it("takes a refused picture's chip back out of the words", () => {
    const pending = reservedPictures([], ["pasted"]);
    const pasted = chipMoves(BEFORE, { attached: [], pending }, NO_CHIPS_SEEN);
    const typing = chipMoves(TYPED, { attached: [], pending }, pasted.seen);

    expect(chipMoves(TYPED, { attached: [], pending: [] }, typing.seen).words).toBe(
      "It goes against desktop when",
    );
  });
});
