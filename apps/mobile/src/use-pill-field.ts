import { fileMarker } from "@repo/features/file-marker";
import {
  chipMoves,
  composerThumbnails,
  composerVideos,
  localFileAddress,
  NO_CHIPS_SEEN,
  type PendingPicture,
  type WrittenThumbnail,
} from "@repo/features/picture-chips";
import { filePill } from "@repo/features/pill-words";
import {
  type AttachedPicture,
  type CaretAtWord,
  type CaretBareContext,
  type ComposerPills,
  type PillFieldHandle,
  usePicturesView,
  VIEWED_KIND,
} from "@repo/ui-native";
import { randomUUID } from "expo-crypto";
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { cachedPicture, cachedPlayed } from "./cached-media.js";
import { type AttachedPictures, deleteSaved } from "./use-attached-pictures.js";
import type { MentionPills } from "./use-mention-offer.js";

const HELD_PICTURE_PREFIX = "held-picture";

const DATA_ADDRESS = /^data:([^;,]+);base64,(.+)$/u;

function useHeldPictureFiles(
  attached: readonly AttachedPicture[],
  pending: readonly PendingPicture[] | undefined,
  keptThumbnails: ReadonlyMap<string, string> | undefined,
): Pick<ComposerPills, "thumbnails" | "videos"> {
  const [written, setWritten] = useState<ReadonlyMap<string, WrittenThumbnail>>(new Map());
  const writing = useRef(new Map<string, string>());

  useEffect(() => {
    const held = new Map(attached.map((picture) => [picture.id, picture.address ?? picture.video]));

    const stale = [...written].filter(([id, file]) => held.get(id) !== file.address);

    if (stale.length > 0) {
      for (const [, file] of stale) deleteSaved(file.file);
      setWritten(new Map([...written].filter(([id, file]) => held.get(id) === file.address)));

      return;
    }

    for (const { id, address: picture, video } of attached) {
      const address = picture ?? video;

      if (address === undefined || localFileAddress(address) !== undefined) continue;
      const read = DATA_ADDRESS.exec(address);

      const settled = writing.current.get(id) === address || written.get(id)?.address === address;

      if (read === null || settled) continue;

      const [, mediaType = "", base64 = ""] = read;
      writing.current.set(id, address);

      const cached = picture === undefined ? cachedPlayed : cachedPicture;

      void cached(HELD_PICTURE_PREFIX, randomUUID(), mediaType, base64)
        .then((file) => {
          if (file === undefined || writing.current.get(id) !== address) return;
          setWritten((now) => new Map(now).set(id, { address, file }));
        })
        .catch((cause: unknown) => console.error("A held picture's file was not written.", cause))
        .finally(() => {
          if (writing.current.get(id) === address) writing.current.delete(id);
        });
    }
  }, [attached, written]);

  const thumbnails = useMemo(
    () => composerThumbnails({ attached, pending, written, kept: keptThumbnails }),
    [attached, pending, written, keptThumbnails],
  );

  const videos = useMemo(() => composerVideos(attached, written), [attached, written]);

  return { thumbnails, videos };
}

export interface PillFieldHeld {
  readonly pills: ComposerPills;
  readonly mentions: MentionPills;
}

export function useFieldLetGo(field: RefObject<PillFieldHandle | null>, covered: boolean): void {
  useEffect(() => {
    if (covered) field.current?.blur();
  }, [field, covered]);
}

export function usePillField(
  words: string,
  onWords: (words: string) => void,
  pictures: Pick<AttachedPictures, "attached" | "detach"> &
    Partial<Pick<AttachedPictures, "pending">>,
  keptFiles?: ReadonlySet<string> | undefined,
  keptThumbnails?: ReadonlyMap<string, string> | undefined,
): PillFieldHeld {
  const field = useRef<PillFieldHandle>(null);
  const [atWord, setAtWord] = useState<CaretAtWord | undefined>(undefined);
  const [bareWord, setBareWord] = useState<CaretBareContext | undefined>(undefined);
  const [focused, setFocused] = useState(false);
  const { attached, pending, detach } = pictures;

  const held = useMemo(
    () =>
      new Set([
        ...attached.map((each) => each.name),
        ...(pending ?? []).map((each) => each.name),
        ...(keptFiles ?? []),
      ]),
    [attached, pending, keptFiles],
  );

  const seen = useRef(NO_CHIPS_SEEN);
  const { thumbnails, videos } = useHeldPictureFiles(attached, pending, keptThumbnails);
  const view = usePicturesView();

  useEffect(() => {
    const moves = chipMoves(words, { attached, pending }, seen.current);
    seen.current = moves.seen;

    for (const id of moves.detach) detach(id);

    if (moves.words !== undefined) return onWords(moves.words);

    if (moves.place.length === 0) return;

    if (field.current !== null) return field.current.place(moves.place.map(filePill));
    const markers = moves.place.map(fileMarker).join(" ");
    onWords(words.trim() === "" ? `${markers} ` : `${words.trimEnd()} ${markers} `);
  }, [words, onWords, attached, pending, detach]);

  return {
    pills: {
      field,
      onAtWord: setAtWord,
      onBareWord: setBareWord,
      files: held,
      onFocusChange: setFocused,
      thumbnails,
      videos,
      onPicturePress: (name) => {
        const video = videos?.get(name);
        const kind = video === undefined ? VIEWED_KIND.PICTURE : VIEWED_KIND.VIDEO;

        const source =
          video ?? thumbnails?.get(name) ?? attached.find((each) => each.name === name)?.address;

        if (source !== undefined)
          view?.([{ kind, source, title: name, subtitle: undefined, caption: undefined }], 0);
      },
    },
    mentions: {
      word: atWord,
      bareWord,
      focused,
      pick: (pill, word) => field.current?.pick(pill, word),
      rewrite: (words) => field.current?.rewrite(words),
    },
  };
}
