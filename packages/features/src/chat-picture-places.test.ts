import { describe, expect, it } from "vitest";
import { CHAT_PIECE, chatPieces } from "./chat-picture-places.js";
import { trimmedWithoutPictures } from "./inbox-attachment-link.js";

function piecesOf(written: string) {
  const cut = trimmedWithoutPictures(written, (destination) => destination.endsWith(".png"));
  const names = [...written.matchAll(/\]\(([^ )]+)/gu)].map((match) => match[1] ?? "");

  return chatPieces(cut.text, names, (name) => cut.places.get(name)).map((piece) =>
    piece.kind === CHAT_PIECE.WORDS ? piece.text : piece.pictures,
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
    {
      case: "an indented code block after a picture, keeping its indent",
      written: "First.\n\n![one](a.png)\n\n    git status\n",
      pieces: ["First.", ["a.png"], "    git status"],
    },
    {
      case: "pictures written beside words on their line, in the order written",
      written:
        "iPhone light: ![Before](a.png) ![After](b.png)\niPhone dark: ![Before](c.png) ![After](d.png)\nThat's all.",
      pieces: [
        "iPhone light:",
        ["a.png", "b.png"],
        "iPhone dark:",
        ["c.png", "d.png"],
        "That's all.",
      ],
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
