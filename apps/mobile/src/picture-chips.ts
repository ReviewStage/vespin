import { nextPictureName, writtenMarkers } from "@repo/features/file-marker";

const SPACE = " ";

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

function withoutMarkers(words: string, names: ReadonlySet<string>): string {
  let kept = "";
  let at = 0;

  for (const marker of writtenMarkers(words)) {
    if (!names.has(marker.name) || marker.start < at) continue;
    const spacedAfter = words[marker.end] === SPACE;
    const spacedBefore = !spacedAfter && marker.start > at && words[marker.start - 1] === SPACE;
    kept += words.slice(at, spacedBefore ? marker.start - 1 : marker.start);
    at = spacedAfter ? marker.end + 1 : marker.end;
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

  const place = [...held].filter(
    (name) => !inWords.has(name) && !seen.placing.has(name) && !seen.written.has(name),
  );

  const written = new Set([...inWords].filter((name) => held.has(name)));

  const placing = new Set(
    [...seen.placing, ...place].filter((name) => held.has(name) && !written.has(name)),
  );

  return {
    seen: { written, placing, reading, letGo },
    detach,
    place,
    words: letGo.size === 0 ? undefined : withoutMarkers(words, letGo),
  };
}
