import { fileMarkers, nextPictureName, writtenMarkers } from "./file-marker.js";

const SPACE = " ";

const LINE_BREAK = "\n";

export interface PendingPicture {
  readonly id: string;
  readonly name: string;
}

export interface ChipPictures {
  readonly attached: readonly PendingPicture[];
  readonly pending?: readonly PendingPicture[] | undefined;
}

export interface ChipsSeen {
  readonly written: ReadonlySet<string>;
  readonly placing: ReadonlySet<string>;
  readonly reading: ReadonlySet<string>;
  readonly letGo: ReadonlySet<string>;
}

export interface ChipMoves {
  readonly seen: ChipsSeen;
  readonly detach: readonly string[];
  readonly place: readonly string[];
  readonly words: string | undefined;
}

export const NO_CHIPS_SEEN: ChipsSeen = {
  written: new Set(),
  placing: new Set(),
  reading: new Set(),
  letGo: new Set(),
};

function opensGap(words: string, at: number): boolean {
  const before = words[at - 1];

  return before === undefined || before === SPACE || before === LINE_BREAK;
}

function withoutMarkers(words: string, names: ReadonlySet<string>): string {
  let kept = "";
  let at = 0;

  for (const marker of fileMarkers(words)) {
    if (!names.has(marker.name)) continue;
    const doubled = opensGap(words, marker.start) && words[marker.end] === SPACE;
    kept += words.slice(at, marker.start);
    at = doubled ? marker.end + 1 : marker.end;
  }

  return kept + words.slice(at);
}

export function reservedPictures(
  taken: Iterable<string>,
  ids: readonly string[],
): readonly PendingPicture[] {
  const names = [...taken];

  return ids.map((id) => {
    const name = nextPictureName(names);
    names.push(name);

    return { id, name };
  });
}

export function chipMoves(words: string, pictures: ChipPictures, seen: ChipsSeen): ChipMoves {
  const pending = pictures.pending ?? [];

  if (
    pictures.attached.length === 0 &&
    pending.length === 0 &&
    seen.written.size === 0 &&
    seen.placing.size === 0 &&
    seen.reading.size === 0 &&
    seen.letGo.size === 0
  ) {
    return { seen, detach: [], place: [], words: undefined };
  }

  const chips = [...pictures.attached, ...pending];
  const held = new Set(chips.map((chip) => chip.name));
  const reading = new Set(pending.map((chip) => chip.name));
  const inWords = new Set(writtenMarkers(words).map((marker) => marker.name));

  const detach = chips.flatMap((chip) =>
    seen.written.has(chip.name) && !inWords.has(chip.name) ? [chip.id] : [],
  );

  const letGo = new Set(
    [...seen.reading, ...seen.letGo].filter((name) => !held.has(name) && inWords.has(name)),
  );

  const stripped = letGo.size === 0 ? words : withoutMarkers(words, letGo);

  const place =
    stripped === words
      ? [...held].filter(
          (name) => !inWords.has(name) && !seen.placing.has(name) && !seen.written.has(name),
        )
      : [];

  const written = new Set([...inWords].filter((name) => held.has(name)));

  const placing = new Set(
    [...seen.placing, ...place].filter((name) => held.has(name) && !written.has(name)),
  );

  return {
    seen: { written, placing, reading, letGo },
    detach,
    place,
    words: stripped === words ? undefined : stripped,
  };
}
