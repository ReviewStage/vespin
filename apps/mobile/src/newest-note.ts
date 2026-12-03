import { useState } from "react";

interface Heard {
  readonly notes: readonly (string | undefined)[];
  readonly newest: number | undefined;
}

export function useNewestNote(notes: readonly (string | undefined)[]): string | undefined {
  const [heard, setHeard] = useState<Heard>({ notes, newest: undefined });
  const moved = notes.some((note, at) => note !== heard.notes[at]);
  let { newest } = heard;

  if (moved) {
    const changed = notes.findLastIndex(
      (note, at) => note !== undefined && note !== heard.notes[at],
    );

    if (changed >= 0) newest = changed;
    setHeard({ notes, newest });
  }

  const standing = newest === undefined ? undefined : notes[newest];

  return standing ?? notes.find((note) => note !== undefined);
}
