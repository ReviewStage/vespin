import { fileMarker, writtenMarkers } from "@repo/features/file-marker";
import { filePill } from "@repo/features/pill-words";
import {
  type AttachedPicture,
  type CaretAtWord,
  type ComposerPills,
  type PillFieldHandle,
  usePicturesView,
} from "@repo/ui-native";
import { randomUUID } from "expo-crypto";
import { File } from "expo-file-system";
import { useEffect, useMemo, useRef, useState } from "react";
import { cachedPicture } from "./cached-media.js";
import type { AttachedPictures } from "./use-attached-pictures.js";
import type { MentionPills } from "./use-mention-offer.js";

const HELD_PICTURE_PREFIX = "held-picture";

const DATA_ADDRESS = /^data:([^;,]+);base64,(.+)$/u;

interface WrittenPicture {
  readonly address: string;
  readonly file: string;
}

function deleteWritten(file: string) {
  try {
    const written = new File(file);

    if (written.exists) written.delete();
  } catch (error: unknown) {
    console.error("A held picture's file was not deleted.", error);
  }
}

function useHeldPictureFiles(attached: readonly AttachedPicture[]): ReadonlyMap<string, string> {
  const [written, setWritten] = useState<ReadonlyMap<string, WrittenPicture>>(new Map());
  const writing = useRef(new Map<string, string>());

  useEffect(() => {
    const held = new Map(attached.map((picture) => [picture.id, picture.address]));

    const stale = [...written].filter(([id, file]) => held.get(id) !== file.address);

    if (stale.length > 0) {
      for (const [, file] of stale) deleteWritten(file.file);
      setWritten(new Map([...written].filter(([id, file]) => held.get(id) === file.address)));

      return;
    }

    for (const { id, address } of attached) {
      const read = address === undefined ? undefined : DATA_ADDRESS.exec(address);

      const settled = writing.current.get(id) === address || written.get(id)?.address === address;

      if (address === undefined || read === null || read === undefined || settled) continue;

      const [, mediaType = "", base64 = ""] = read;
      writing.current.set(id, address);

      void cachedPicture(HELD_PICTURE_PREFIX, randomUUID(), mediaType, base64)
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

  return useMemo(
    () =>
      new Map(
        attached.flatMap(({ id, name, address }) => {
          const file = written.get(id);

          return file === undefined || file.address !== address ? [] : [[name, file.file] as const];
        }),
      ),
    [attached, written],
  );
}

export interface PillFieldHeld {
  readonly pills: ComposerPills;
  readonly mentions: MentionPills;
}

export function usePillField(
  words: string,
  onWords: (words: string) => void,
  pictures: Pick<AttachedPictures, "attached" | "detach">,
): PillFieldHeld {
  const field = useRef<PillFieldHandle>(null);
  const [atWord, setAtWord] = useState<CaretAtWord | undefined>(undefined);
  const [focused, setFocused] = useState(false);

  const held = useMemo(
    () => new Set(pictures.attached.map((each) => each.name)),
    [pictures.attached],
  );

  const placing = useRef(new Set<string>());
  const written = useRef(new Set<string>());
  const { attached, detach } = pictures;
  const thumbnails = useHeldPictureFiles(attached);
  const view = usePicturesView();

  useEffect(() => {
    const inWords = new Set(writtenMarkers(words).map((marker) => marker.name));

    for (const { id, name } of attached) {
      if (written.current.has(name) && !inWords.has(name)) detach(id);
    }

    const unplaced = [...held].filter(
      (name) => !inWords.has(name) && !placing.current.has(name) && !written.current.has(name),
    );

    written.current = new Set([...inWords].filter((name) => held.has(name)));
    placing.current = new Set(
      [...placing.current, ...unplaced].filter(
        (name) => held.has(name) && !written.current.has(name),
      ),
    );

    if (unplaced.length === 0) return;

    if (field.current !== null) return field.current.place(unplaced.map(filePill));
    const markers = unplaced.map(fileMarker).join(" ");
    onWords(words.trim() === "" ? `${markers} ` : `${words.trimEnd()} ${markers} `);
  }, [words, onWords, held, attached, detach]);

  return {
    pills: {
      field,
      onAtWord: setAtWord,
      files: held,
      onFocusChange: setFocused,
      thumbnails,
      onPicturePress: (name) => {
        const source = thumbnails.get(name) ?? attached.find((each) => each.name === name)?.address;

        if (source !== undefined)
          view?.([{ source, title: name, subtitle: undefined, caption: undefined }], 0);
      },
    },
    mentions: {
      word: atWord,
      focused,
      pick: (pill) => field.current?.pick(pill),
      rewrite: (words) => field.current?.rewrite(words),
    },
  };
}
