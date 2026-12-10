import { describe, expect, it } from "vitest";
import { CHAT_PIECE, chatPieces } from "./chat-picture-places.js";
import { trimmedWithoutPictures } from "./inbox-attachment-link.js";

function piecesOf(written: string) {
  const cut = trimmedWithoutPictures(written, (destination) => destination.endsWith(".png"));
  const names = [...cut.places.keys()];

  return chatPieces(cut.text, names, (name) => cut.places.get(name)).map((piece) =>
    piece.kind === CHAT_PIECE.WORDS ? piece.text.trim() : piece.pictures,
  );
}

describe("chatPieces", () => {
  it.each([
    {
      case: "pictures under their labels, side by side where written together",
      written:
        'Intro.\n\nJump to New:\n\n![one](a.png)\n\nBlank sections:\n\n![two](b.png)\n![three](c.png "after")\n',
      pieces: ["Intro.\n\nJump to New:", ["a.png"], "Blank sections:", ["b.png", "c.png"]],
    },
    {
      case: "pictures in paragraphs of their own stand apart",
      written: "First.\n\n![one](a.png)\n\n![two](b.png)\n\nThen words.",
      pieces: ["First.", ["a.png"], ["b.png"], "Then words."],
    },
  ])("places $case", ({ written, pieces }) => {
    expect(piecesOf(written)).toEqual(pieces);
  });

  it("puts pictures with no place after the words", () => {
    expect(chatPieces("Words.", ["old"], () => undefined)).toEqual([
      { kind: CHAT_PIECE.WORDS, text: "Words." },
      { kind: CHAT_PIECE.PICTURES, pictures: ["old"] },
    ]);
  });
});
