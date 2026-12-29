import { fileMarkers, nextPictureName, writtenMarkers } from "./file-marker.js";

const SPACE = " ";

const LINE_BREAK = "\n";

const FILE_SCHEME = "file://";

const DEFAULT_CACHE_LIMIT = 256;

export interface PendingPicture {
  readonly id: string;
  readonly name: string;
  readonly address?: string | undefined;
}

export interface ComposerThumbnailItem {
  readonly id: string;
  readonly name: string;
  readonly address?: string | undefined;
  readonly video?: string | undefined;
}

export interface WrittenThumbnail {
  readonly address: string;
  readonly file: string;
}

export interface PicturePathCache {
  readonly get: (uri: string) => string | undefined;
  readonly set: (uri: string, file: string) => void;
  readonly delete: (uri: string) => void;
  readonly clear: () => void;
}

export function localFileAddress(address: string | undefined): string | undefined {
  return address !== undefined && address.startsWith(FILE_SCHEME) ? address : undefined;
}

export function createPicturePathCache(limit = DEFAULT_CACHE_LIMIT): PicturePathCache {
  const entries = new Map<string, string>();

  return {
    get: (uri) => {
      const hit = entries.get(uri);

      if (hit === undefined) return undefined;
      entries.delete(uri);
      entries.set(uri, hit);

      return hit;
    },
    set: (uri, file) => {
      entries.delete(uri);
      entries.set(uri, file);

      if (entries.size > limit) {
        const oldest = entries.keys().next().value;

        if (oldest !== undefined) entries.delete(oldest);
      }
    },
    delete: (uri) => {
      entries.delete(uri);
    },
    clear: () => {
      entries.clear();
    },
  };
}

export function composerThumbnails(input: {
  readonly attached: readonly ComposerThumbnailItem[];
  readonly pending?: readonly PendingPicture[] | undefined;
  readonly written?: ReadonlyMap<string, WrittenThumbnail> | undefined;
  readonly kept?: ReadonlyMap<string, string> | undefined;
}): ReadonlyMap<string, string> {
  const thumbnails = new Map<string, string>(input.kept ?? []);

  for (const item of input.pending ?? []) {
    const file = localFileAddress(item.address);

    if (file !== undefined) thumbnails.set(item.name, file);
  }

  for (const item of input.attached) {
    const direct = localFileAddress(item.address);

    if (direct !== undefined) {
      thumbnails.set(item.name, direct);
      continue;
    }

    const written = input.written?.get(item.id);

    if (written !== undefined && written.address === item.address) {
      thumbnails.set(item.name, written.file);
    }
  }

  return thumbnails;
}

export function composerVideos(
  attached: readonly ComposerThumbnailItem[],
  written: ReadonlyMap<string, WrittenThumbnail>,
): ReadonlyMap<string, string> {
  return new Map(
    attached.flatMap(({ id, name, video }) => {
      const held = written.get(id);

      return video !== undefined && held?.address === video ? [[name, held.file] as const] : [];
    }),
  );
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
  readonly landing: ReadonlySet<string>;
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
  landing: new Set(),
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
  addresses?: readonly (string | undefined)[],
  ownNames?: readonly (string | undefined)[],
): readonly PendingPicture[] {
  const names = [...taken];

  return ids.map((id, index) => {
    const name = ownNames?.[index] ?? nextPictureName(names);
    names.push(name);
    const address = addresses?.[index];

    return address === undefined ? { id, name } : { id, name, address };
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
    seen.letGo.size === 0 &&
    seen.landing.size === 0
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
    [...seen.reading, ...seen.letGo, ...seen.landing].filter(
      (name) => !held.has(name) && inWords.has(name),
    ),
  );

  const landing = new Set(
    [...seen.placing, ...seen.landing].filter((name) => !held.has(name) && !inWords.has(name)),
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
    seen: { written, placing, reading, letGo, landing },
    detach,
    place,
    words: stripped === words ? undefined : stripped,
  };
}
