import type { ReactNode } from "react";

export interface WordsMark {
  readonly at: number;
  readonly mark: ReactNode;
}

const MARK =
  "ui-words-mark inline-flex empty:hidden h-[1em] items-center align-middle me-icon-gap-compact";

export function MarkedWords({
  words,
  mark,
}: {
  words: string;
  mark?: WordsMark | undefined;
}): ReactNode {
  if (mark === undefined || mark.mark === null || mark.at <= 0 || mark.at >= words.length) {
    return words;
  }

  return (
    <>
      {words.slice(0, mark.at)}
      <span className={MARK} aria-hidden="true">
        {mark.mark}
      </span>
      {words.slice(mark.at)}
    </>
  );
}
