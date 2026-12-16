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
