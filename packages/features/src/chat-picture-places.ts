import type { ManagerChatAttachment } from "./manager-chat-live.js";

export const CHAT_PIECE = { WORDS: "words", PICTURES: "pictures" } as const;

export type ChatPiece<T> =
  | { readonly kind: typeof CHAT_PIECE.WORDS; readonly text: string }
  | { readonly kind: typeof CHAT_PIECE.PICTURES; readonly pictures: readonly T[] };

interface Placed<T> {
  readonly picture: T;
  readonly at: number;
}

const BLANK_LINE = /\n[ \t]*\n/u;

const LEADING_BLANK_LINES = /^(?:[ \t]*\n)+/u;

function placedIn<T>(text: string, pictures: readonly T[], at: (picture: T) => number | undefined) {
  return pictures
    .map((picture): Placed<T> => {
      const written = at(picture);

      return {
        picture,
        at:
          written === undefined || !Number.isFinite(written)
            ? text.length
            : Math.min(Math.max(Math.trunc(written), 0), text.length),
      };
    })
    .sort((one, other) => one.at - other.at);
}

function joinsRun(between: string): boolean {
  return between.trim() === "" && !BLANK_LINE.test(between);
}

export function chatPieces<T>(
  text: string,
  pictures: readonly T[],
  at: (picture: T) => number | undefined,
): readonly ChatPiece<T>[] {
  const pieces: ChatPiece<T>[] = [];
  let from = 0;
  let run: T[] = [];

  const words = (until: number) => {
    const said = text.slice(from, until).replace(LEADING_BLANK_LINES, "").trimEnd();

    if (said.trim() !== "") pieces.push({ kind: CHAT_PIECE.WORDS, text: said });
    from = until;
  };

  const closeRun = () => {
    if (run.length > 0) pieces.push({ kind: CHAT_PIECE.PICTURES, pictures: run });
    run = [];
  };

  for (const { picture, at: place } of placedIn(text, pictures, at)) {
    if (run.length > 0 && !joinsRun(text.slice(from, place))) closeRun();

    if (run.length === 0) words(place);
    run.push(picture);
    from = place;
  }

  closeRun();
  words(text.length);

  return pieces;
}

export interface MarkedPicture {
  readonly key: string;
  readonly name: string;
  readonly caption: string;
  readonly at: number | undefined;
}

export function markedPictures(
  pictures: readonly ManagerChatAttachment[],
): readonly MarkedPicture[] {
  return pictures.flatMap((picture) => {
    if (!("id" in picture)) return [];
    const caption = picture.caption ?? "";

    return [{ key: picture.id, name: picture.name ?? caption, caption, at: picture.at }];
  });
}

function pictureMarker(picture: MarkedPicture): string {
  const shown = picture.caption === "" ? picture.name : picture.caption;
  const alt = shown.replaceAll(/[\\[\]]/gu, "\\$&");
  const title = picture.caption.replaceAll(/["\\]/gu, "\\$&");

  return title === "" ? `![${alt}](<${picture.key}>)` : `![${alt}](<${picture.key}> "${title}")`;
}

export interface PlacedWords<T> {
  readonly markdown: string;
  readonly ordered: readonly T[];
}

export function wordsWithPictures<T extends MarkedPicture>(
  text: string,
  pictures: readonly T[],
): PlacedWords<T> {
  const pieces = chatPieces(text, pictures, (each) => each.at);

  return {
    markdown: pieces
      .map((piece) =>
        piece.kind === CHAT_PIECE.WORDS ? piece.text : piece.pictures.map(pictureMarker).join("\n"),
      )
      .join("\n\n"),
    ordered: pieces.flatMap((piece) => (piece.kind === CHAT_PIECE.PICTURES ? piece.pictures : [])),
  };
}
