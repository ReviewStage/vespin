import {
  AGENT_ATTACHMENT_TYPE,
  AGENT_BOUNDS,
  type AgentAttachment,
} from "@repo/features/agent-wire";
import {
  ATTACHMENT_REFUSAL,
  type AttachmentBounds,
  takeWithinBounds,
} from "@repo/features/attachment-bounds";
import { chipSize } from "@repo/features/attachment-model";
import { nextPictureName, pictureName } from "@repo/features/file-marker";
import { PASTED_TEXT_BYTES, pastedFile } from "@repo/features/long-paste";
import { encodeWithin, PICTURE_LONG_EDGE } from "@repo/features/picture-fit";
import type { AttachedPicture } from "@repo/ui-native";
import { Predicate } from "effect";
import { randomUUID } from "expo-crypto";
import { File } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { type ImagePickerAsset, launchImageLibraryAsync } from "expo-image-picker";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";

const PICTURE_QUALITY = 0.8;

export const PICKER_FAILED = "Photos couldn't be opened. Try again.";

export interface PictureBounds {
  readonly most: number;
  readonly pictureBytes: number;
  readonly totalBytes: number;
  readonly quality: number;
  readonly full: string;
}

const MESSAGE_PICTURES: PictureBounds = {
  most: AGENT_BOUNDS.MAX_ATTACHMENTS,
  pictureBytes: AGENT_BOUNDS.MAX_IMAGE_BYTES,
  totalBytes: AGENT_BOUNDS.MAX_ATTACHMENTS_BYTES,
  quality: PICTURE_QUALITY,
  full: ATTACHMENT_REFUSAL.FULL(AGENT_BOUNDS.MAX_ATTACHMENTS),
};

export interface HeldPicture {
  readonly id: string;
  readonly file: AgentAttachment;
  readonly address?: string | undefined;
}

interface ReadPicture {
  readonly data: string;
  readonly mediaType: typeof AGENT_ATTACHMENT_TYPE.JPEG | typeof AGENT_ATTACHMENT_TYPE.PNG;
}

function jpegOf(base64: string | null | undefined): ReadPicture | undefined {
  return base64 === null || base64 === undefined
    ? undefined
    : { data: base64, mediaType: AGENT_ATTACHMENT_TYPE.JPEG };
}

function isText(file: AgentAttachment): boolean {
  return file.mediaType === AGENT_ATTACHMENT_TYPE.TEXT;
}

export function attachedFiles(files: readonly AgentAttachment[]): readonly AttachedPicture[] {
  return files.map((file) =>
    isText(file)
      ? { id: file.name, name: file.name, detail: fileDetail(file) }
      : { id: file.name, name: file.name, address: `data:${file.mediaType};base64,${file.data}` },
  );
}

function fileDetail(file: AgentAttachment): string {
  return chipSize({ name: file.name, mediaType: file.mediaType, url: "" }, file.data);
}

function nextName(pictures: readonly HeldPicture[], offset: number): string {
  const names = pictures.flatMap(({ file }) => (isText(file) ? [] : [file.name]));

  for (let more = 0; more < offset; more += 1) names.push(nextPictureName(names));

  return nextPictureName(names);
}

export function deleteSaved(uri: string) {
  try {
    const file = new File(uri);

    if (file.exists) file.delete();
  } catch (error: unknown) {
    console.error("A resized picture's file was not deleted.", error);
  }
}

async function readPicture(uri: string, bounds: PictureBounds): Promise<string> {
  const context = ImageManipulator.manipulate(uri, {
    maxWidth: PICTURE_LONG_EDGE,
    maxHeight: PICTURE_LONG_EDGE,
  });

  try {
    const image = await context.renderAsync();

    return await encodeWithin(
      async (quality) => {
        const saved = await image.saveAsync({
          compress: quality,
          format: SaveFormat.JPEG,
          base64: true,
        });

        deleteSaved(saved.uri);

        if (saved.base64 === undefined) throw new Error("The picture was saved without its bytes.");

        return saved.base64;
      },
      bounds.pictureBytes,
      bounds.quality,
    );
  } finally {
    context.release();
  }
}

async function pickedPicture(
  asset: ImagePickerAsset,
  bounds: PictureBounds,
): Promise<ReadPicture | undefined> {
  const keepsPng =
    asset.mimeType === AGENT_ATTACHMENT_TYPE.PNG &&
    asset.fileSize !== undefined &&
    asset.fileSize <= bounds.pictureBytes;

  const png = keepsPng ? await new File(asset.uri).base64().catch(() => undefined) : undefined;

  if (png !== undefined) return { data: png, mediaType: AGENT_ATTACHMENT_TYPE.PNG };

  return readPicture(asset.uri, bounds)
    .then(jpegOf)
    .catch(() => undefined);
}

function attachmentBounds(bounds: PictureBounds): AttachmentBounds {
  return {
    most: bounds.most,
    totalBytes: bounds.totalBytes,
    full: bounds.full,
    fileBytes: (file) => (isText(file) ? PASTED_TEXT_BYTES : bounds.pictureBytes),
  };
}

function takeWithin(
  held: readonly AgentAttachment[],
  adding: readonly AgentAttachment[],
  bounds: PictureBounds,
) {
  return takeWithinBounds(held, adding, attachmentBounds(bounds));
}

function pictureRefusal(
  pictures: readonly HeldPicture[],
  bounds: PictureBounds,
): string | undefined {
  return takeWithin(
    [],
    pictures.map(({ file }) => file),
    bounds,
  ).refusal;
}

function readDropped(
  uris: readonly string[],
  bounds: PictureBounds,
): Promise<readonly (ReadPicture | undefined)[]> {
  return Promise.all(
    uris.map((uri) => {
      const file = new File(uri);

      return readPicture(uri, bounds)
        .then(jpegOf)
        .catch(() => undefined)
        .finally(() => {
          try {
            if (file.exists) file.delete();
          } catch (error: unknown) {
            console.error("A dropped picture's file was not deleted.", error);
          }
        });
    }),
  );
}

export interface AttachedPictures {
  readonly attached: readonly AttachedPicture[];
  readonly files: readonly AgentAttachment[] | undefined;
  readonly refusal: string | undefined;
  readonly attach: () => void;
  readonly drop: (uris: readonly string[], unreadable: number) => void;
  readonly opening: boolean;
  readonly reading: boolean;
  readonly detach: (id: string) => void;
  readonly take: () => readonly HeldPicture[];
  readonly putBack: (pictures: readonly HeldPicture[]) => void;
  readonly pasteText: (words: string) => boolean;
}

export type PickedPictures = readonly (string | null | undefined)[];

export interface PicturesTaken {
  readonly files: readonly AgentAttachment[];
  readonly note: string | undefined;
}

export async function pickPictures(
  held: number,
  bounds: PictureBounds = MESSAGE_PICTURES,
): Promise<PickedPictures> {
  const picked = await launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsMultipleSelection: true,
    selectionLimit: Math.max(1, bounds.most - held),
  });

  if (picked.canceled) return [];

  return Promise.all(
    picked.assets.map((asset) => readPicture(asset.uri, bounds).catch(() => undefined)),
  );
}

export function takePictures(
  held: readonly AgentAttachment[],
  picked: PickedPictures,
  bounds: PictureBounds = MESSAGE_PICTURES,
): PicturesTaken {
  const names = held.map((file) => file.name);
  const files: AgentAttachment[] = [];
  let note: string | undefined;

  for (const base64 of picked) {
    const name = nextPictureName(names);
    names.push(name);

    if (base64 === null || base64 === undefined) {
      note ??= ATTACHMENT_REFUSAL.UNREADABLE(name);
      continue;
    }

    const file = { name, mediaType: AGENT_ATTACHMENT_TYPE.JPEG, data: base64 };

    const refused = takeWithin([...held, ...files], [file], bounds).refusal;

    if (refused === undefined) files.push(file);
    else note ??= refused;
  }

  return { files, note };
}

export function heldPictureOf(file: AgentAttachment): HeldPicture {
  return isText(file)
    ? { id: randomUUID(), file }
    : { id: randomUUID(), file, address: `data:${file.mediaType};base64,${file.data}` };
}

export async function dropPictures(
  uris: readonly string[],
  unreadable: number,
  bounds: PictureBounds = MESSAGE_PICTURES,
): Promise<PickedPictures> {
  const read = await readDropped(uris, bounds);

  return [
    ...read.map((picture) => picture?.data),
    ...Array.from({ length: unreadable }, () => null),
  ];
}

export function takePastedText(
  held: readonly AgentAttachment[],
  words: string,
  bounds: PictureBounds = MESSAGE_PICTURES,
  used: Iterable<string> = [],
): AgentAttachment | undefined {
  const file = pastedFile(words, [...held.map((each) => each.name), ...used]);

  if (file === undefined) return undefined;

  return takeWithin(held, [file], bounds).refusal === undefined ? file : undefined;
}

export interface KeptPictures {
  readonly held: readonly HeldPicture[];
  readonly keep: (pictures: readonly HeldPicture[]) => void;
}

export function useAttachedPictures(
  onNote: (note: string | undefined) => void,
  opensWith?: readonly string[],
  bounds: PictureBounds = MESSAGE_PICTURES,
  kept?: KeptPictures,
): AttachedPictures {
  const [pictures, setPictures] = useState<readonly HeldPicture[]>(() => kept?.held ?? []);
  const held = useRef(pictures);
  useEffect(() => {
    held.current = pictures;
  }, [pictures]);

  const keep = useEffectEvent((now: readonly HeldPicture[]) => kept?.keep(now));
  useEffect(() => keep(pictures), [pictures]);

  const add = (contents: readonly (ReadPicture | undefined)[], unreadable = 0) => {
    const now = held.current;

    const read = contents.map((picture, index): HeldPicture | string => {
      const name = nextName(now, index);

      if (picture === undefined) return ATTACHMENT_REFUSAL.UNREADABLE(name);

      return {
        id: randomUUID(),
        file: { name, mediaType: picture.mediaType, data: picture.data },
        address: `data:${picture.mediaType};base64,${picture.data}`,
      };
    });

    const unread =
      read.find((each): each is string => Predicate.isString(each)) ??
      (unreadable > 0 ? ATTACHMENT_REFUSAL.UNREADABLE(nextName(now, read.length)) : undefined);

    const readable = read.filter((each): each is HeldPicture => !Predicate.isString(each));

    const taken = takeWithin(
      now.map(({ file }) => file),
      readable.map(({ file }) => file),
      bounds,
    );

    const kept = new Set(taken.attachments);
    const next = [...now, ...readable.filter(({ file }) => kept.has(file))];
    held.current = next;
    setPictures(next);
    onNote(unread ?? taken.refusal);
  };

  const [reads, setReads] = useState(0);

  const attach = () => {
    const room = bounds.most - held.current.length;

    if (room <= 0) {
      onNote(bounds.full);

      return;
    }

    launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsMultipleSelection: true,
      selectionLimit: room,
    })
      .then(async (picked) => {
        if (picked.canceled) return;
        setReads((count) => count + 1);

        try {
          add(await Promise.all(picked.assets.map((asset) => pickedPicture(asset, bounds))));
        } finally {
          setReads((count) => count - 1);
        }
      })
      .catch((cause: unknown) => {
        console.error("The photo picker did not open.", cause);
        onNote(PICKER_FAILED);
      });
  };

  const pastedNames = useRef(new Set<string>());

  const pasteText = (words: string): boolean => {
    const now = held.current;

    const file = takePastedText(
      now.map((each) => each.file),
      words,
      bounds,
      pastedNames.current,
    );

    if (file === undefined) return false;
    const next = [...now, { id: randomUUID(), file }];
    pastedNames.current.add(file.name);
    held.current = next;
    setPictures(next);
    onNote(undefined);

    return true;
  };

  const dropped = (uris: readonly string[], unreadable: number) =>
    readDropped(uris, bounds)
      .then((contents) => add(contents, unreadable))
      .catch((cause: unknown) => console.error("The dropped pictures were not read.", cause));

  const drop = (uris: readonly string[], unreadable: number) => {
    setReads((count) => count + 1);
    void dropped(uris, unreadable).finally(() => setReads((count) => count - 1));
  };

  const [opening, setOpening] = useState(opensWith !== undefined && opensWith.length > 0);

  const open = useEffectEvent(() => {
    if (opensWith === undefined || opensWith.length === 0) return;
    void dropped(opensWith, 0).finally(() => setOpening(false));
  });

  useEffect(() => open(), []);

  const attached = useMemo(
    () =>
      pictures.map(({ id, file, address }) =>
        isText(file)
          ? { id, name: file.name, detail: fileDetail(file) }
          : { id, name: file.name, address },
      ),
    [pictures],
  );

  return {
    attached,
    files: pictures.length === 0 ? undefined : pictures.map(({ file }) => file),
    refusal: pictureRefusal(pictures, bounds),
    attach,
    drop,
    opening,
    reading: reads > 0,
    detach: (id) => {
      const next = held.current.filter((picture) => picture.id !== id);
      held.current = next;
      setPictures(next);
      onNote(undefined);
    },
    take: () => {
      const taken = held.current;
      held.current = [];
      setPictures([]);

      return taken;
    },
    putBack: (carried) => {
      let number = 0;

      const next = [...carried, ...held.current].map((picture) => {
        if (isText(picture.file)) return picture;
        number += 1;

        return { ...picture, file: { ...picture.file, name: pictureName(number) } };
      });

      held.current = next;
      setPictures(next);
    },
    pasteText,
  };
}
