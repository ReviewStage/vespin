import {
  AGENT_ATTACHMENT_TYPE,
  AGENT_BOUNDS,
  type AgentAttachment,
  type AgentAttachmentType,
  agentAttachmentTypeOf,
  spellsText,
} from "@repo/features/agent-wire";
import {
  ATTACHMENT_REFUSAL,
  type AttachmentBounds,
  takeWithinBounds,
} from "@repo/features/attachment-bounds";
import { chipSize } from "@repo/features/attachment-model";
import { nextPictureName, pictureName, unusedName, writableName } from "@repo/features/file-marker";
import { PASTED_TEXT_BYTES, pastedFile } from "@repo/features/long-paste";
import { type PendingPicture, reservedPictures } from "@repo/features/picture-chips";
import { encodeWithin, PICTURE_LONG_EDGE } from "@repo/features/picture-fit";
import type { AttachedPicture } from "@repo/ui-native";
import { Predicate } from "effect";
import { randomUUID } from "expo-crypto";
import { File } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import {
  type ImagePickerAsset,
  launchCameraAsync,
  launchImageLibraryAsync,
  requestCameraPermissionsAsync,
} from "expo-image-picker";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { type PickedNativeFile, pickFiles } from "./native-interactions-module.js";

const PICTURE_QUALITY = 0.8;

export const PICKER_FAILED = "Photos couldn't be opened. Try again.";
const CAMERA_FAILED = "The camera couldn't be opened. Try again.";
const CAMERA_DENIED = "Allow Camera access in Settings to take a photo or video.";
const FILES_FAILED = "Files couldn't be opened. Try again.";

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
  readonly mediaType: AgentAttachmentType;
  readonly name?: string | undefined;
}

function isImageType(mediaType: AgentAttachmentType): boolean {
  return (
    mediaType === AGENT_ATTACHMENT_TYPE.JPEG ||
    mediaType === AGENT_ATTACHMENT_TYPE.PNG ||
    mediaType === AGENT_ATTACHMENT_TYPE.WEBP ||
    mediaType === AGENT_ATTACHMENT_TYPE.GIF
  );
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
    isImageType(file.mediaType)
      ? { id: file.name, name: file.name, address: `data:${file.mediaType};base64,${file.data}` }
      : { id: file.name, name: file.name, detail: fileDetail(file) },
  );
}

function fileDetail(file: AgentAttachment): string {
  return chipSize({ name: file.name, mediaType: file.mediaType, url: "" }, file.data);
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

function maxBytesFor(mediaType: AgentAttachmentType, bounds: PictureBounds): number {
  if (mediaType === AGENT_ATTACHMENT_TYPE.TEXT) return PASTED_TEXT_BYTES;

  if (mediaType === AGENT_ATTACHMENT_TYPE.PDF) return AGENT_BOUNDS.MAX_PDF_BYTES;

  if (isImageType(mediaType)) return bounds.pictureBytes;

  return AGENT_BOUNDS.MAX_FILE_BYTES;
}

function clampAttachmentName(name: string): string {
  const max = AGENT_BOUNDS.MAX_ATTACHMENT_NAME_CHARS;

  if (name.length <= max) return name;
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 && name.length - dot <= 16 ? name.slice(dot) : "";
  const stem = name.slice(0, Math.max(1, max - ext.length));

  return `${stem}${ext}`;
}

function jpgNameOf(name: string): string {
  const dot = name.lastIndexOf(".");

  return dot > 0 ? `${name.slice(0, dot)}.jpg` : `${name}.jpg`;
}

async function pickedAsset(
  asset: ImagePickerAsset,
  bounds: PictureBounds,
): Promise<ReadPicture | undefined> {
  if (asset.type === "video") {
    const mediaType = agentAttachmentTypeOf(asset.mimeType ?? AGENT_ATTACHMENT_TYPE.MP4);
    const file = new File(asset.uri);
    const size = asset.fileSize ?? file.size;

    if (size <= 0 || size > maxBytesFor(mediaType, bounds)) return undefined;
    const data = await file.base64().catch(() => undefined);

    if (data === undefined || data.length === 0) return undefined;

    return {
      data,
      mediaType,
      name: asset.fileName ?? undefined,
    };
  }

  return pickedPicture(asset, bounds);
}

async function readPickedFile(
  picked: PickedNativeFile,
  bounds: PictureBounds,
): Promise<ReadPicture | undefined> {
  try {
    const mediaType = agentAttachmentTypeOf(picked.mimeType);
    const file = new File(picked.uri);
    const size = file.size;

    if (size <= 0) return undefined;

    if (isImageType(mediaType)) {
      if (mediaType === AGENT_ATTACHMENT_TYPE.PNG && size <= bounds.pictureBytes) {
        const png = await file.base64().catch(() => undefined);

        if (png !== undefined && png.length > 0) return { data: png, mediaType, name: picked.name };
      }

      const converted = await readPicture(picked.uri, bounds)
        .then(jpegOf)
        .catch(() => undefined);

      return converted === undefined ? undefined : { ...converted, name: jpgNameOf(picked.name) };
    }

    if (size > maxBytesFor(mediaType, bounds)) return undefined;

    const data = await file.base64().catch(() => undefined);

    if (data === undefined || data.length === 0) return undefined;

    const resolvedType =
      mediaType === AGENT_ATTACHMENT_TYPE.TEXT && !spellsText(await file.bytes())
        ? AGENT_ATTACHMENT_TYPE.OTHER
        : mediaType;

    return { data, mediaType: resolvedType, name: picked.name };
  } finally {
    deleteSaved(picked.uri);
  }
}

function attachmentBounds(bounds: PictureBounds): AttachmentBounds {
  return {
    most: bounds.most,
    totalBytes: bounds.totalBytes,
    full: bounds.full,
    fileBytes: (file) => maxBytesFor(file.mediaType, bounds),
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
  readonly pending: readonly PendingPicture[];
  readonly files: readonly AgentAttachment[] | undefined;
  readonly refusal: string | undefined;
  readonly attach: () => void;
  readonly attachCamera: () => void;
  readonly attachFiles: () => void;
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
  chosen: (count: number) => void,
  bounds: PictureBounds = MESSAGE_PICTURES,
): Promise<PickedPictures> {
  const picked = await launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsMultipleSelection: true,
    selectionLimit: Math.max(1, bounds.most - held),
  });

  if (picked.canceled) return [];
  chosen(picked.assets.length);

  return Promise.all(
    picked.assets.map((asset) => readPicture(asset.uri, bounds).catch(() => undefined)),
  );
}

export function takePictures(
  held: readonly AgentAttachment[],
  picked: readonly { readonly name: string; readonly base64: string | null | undefined }[],
  bounds: PictureBounds = MESSAGE_PICTURES,
): PicturesTaken {
  const files: AgentAttachment[] = [];
  let note: string | undefined;

  for (const { name, base64 } of picked) {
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
  return isImageType(file.mediaType)
    ? { id: randomUUID(), file, address: `data:${file.mediaType};base64,${file.data}` }
    : { id: randomUUID(), file };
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

export interface PendingPictures {
  readonly pending: readonly PendingPicture[];
  readonly waiting: () => readonly PendingPicture[];
  readonly reserve: (taken: readonly string[], count: number) => readonly PendingPicture[];
  readonly settle: (ids: readonly string[]) => void;
}

interface ScopedPicture extends PendingPicture {
  readonly scope: string | undefined;
}

export function usePendingPictures(scope?: string): PendingPictures {
  const [held, setHeld] = useState<readonly ScopedPicture[]>([]);
  const waiting = useRef(held);

  const hold = (next: readonly ScopedPicture[]) => {
    waiting.current = next;
    setHeld(next);
  };

  const pending = useMemo(
    () => held.flatMap((each) => (each.scope === scope ? [{ id: each.id, name: each.name }] : [])),
    [held, scope],
  );

  return {
    pending,
    waiting: () => waiting.current,
    reserve: (taken, count) => {
      const ids = Array.from({ length: count }, () => randomUUID());

      const reserved = reservedPictures(
        [...taken, ...waiting.current.map(({ name }) => name)],
        ids,
      );

      hold([...waiting.current, ...reserved.map((each) => ({ ...each, scope }))]);

      return reserved;
    },
    settle: (ids) => {
      const next = waiting.current.filter(({ id }) => !ids.includes(id));

      if (next.length !== waiting.current.length) hold(next);
    },
  };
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

  const reservations = usePendingPictures();

  const takenNames = () => [
    ...held.current.map(({ file }) => file.name),
    ...reservations.waiting().map(({ name }) => name),
  ];

  const reserve = (count: number) =>
    reservations.reserve(
      held.current.map(({ file }) => file.name),
      count,
    );

  const add = (
    contents: readonly (ReadPicture | undefined)[],
    reserved: readonly PendingPicture[],
    unreadable = 0,
  ) => {
    const now = held.current;
    const still = new Set(reservations.waiting().map(({ id }) => id));

    const usedNames = new Set([
      ...now.map(({ file }) => file.name),
      ...reservations.waiting().map(({ name }) => name),
    ]);

    const read = reserved.flatMap(({ id, name }, index): readonly (HeldPicture | string)[] => {
      const picture = contents[index];

      if (!still.has(id)) return [];

      if (picture === undefined) return [ATTACHMENT_REFUSAL.UNREADABLE(name)];

      const finalName =
        picture.name !== undefined && picture.name.trim() !== ""
          ? unusedName(clampAttachmentName(writableName(picture.name)), usedNames)
          : name;

      usedNames.add(finalName);
      const file = { name: finalName, mediaType: picture.mediaType, data: picture.data };

      return [
        isImageType(picture.mediaType)
          ? { id, file, address: `data:${picture.mediaType};base64,${picture.data}` }
          : { id, file },
      ];
    });

    const unread =
      read.find((each): each is string => Predicate.isString(each)) ??
      (unreadable > 0 ? ATTACHMENT_REFUSAL.UNREADABLE(nextPictureName(takenNames())) : undefined);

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
    reservations.settle(reserved.map(({ id }) => id));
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
        const reserved = reserve(picked.assets.length);

        try {
          add(
            await Promise.all(picked.assets.map((asset) => pickedPicture(asset, bounds))),
            reserved,
          );
        } catch (cause: unknown) {
          reservations.settle(reserved.map(({ id }) => id));
          throw cause;
        } finally {
          setReads((count) => count - 1);
        }
      })
      .catch((cause: unknown) => {
        console.error("The photo picker did not open.", cause);
        onNote(PICKER_FAILED);
      });
  };

  const attachCamera = () => {
    const room = bounds.most - held.current.length;

    if (room <= 0) {
      onNote(bounds.full);

      return;
    }

    requestCameraPermissionsAsync()
      .then(async (permission) => {
        if (!permission.granted) {
          onNote(CAMERA_DENIED);

          return;
        }

        const picked = await launchCameraAsync({
          mediaTypes: ["images", "videos"],
          quality: bounds.quality,
        });

        if (picked.canceled) return;
        setReads((count) => count + 1);
        const reserved = reserve(picked.assets.length);

        try {
          add(
            await Promise.all(picked.assets.map((asset) => pickedAsset(asset, bounds))),
            reserved,
          );
        } catch (cause: unknown) {
          reservations.settle(reserved.map(({ id }) => id));
          throw cause;
        } finally {
          setReads((count) => count - 1);
        }
      })
      .catch((cause: unknown) => {
        console.error("The camera did not open.", cause);
        onNote(CAMERA_FAILED);
      });
  };

  const attachFiles = () => {
    const room = bounds.most - held.current.length;

    if (room <= 0) {
      onNote(bounds.full);

      return;
    }

    pickFiles(room > 1)
      .then(async (picked) => {
        const chosen = picked.slice(0, room);

        for (const extra of picked.slice(room)) deleteSaved(extra.uri);

        if (chosen.length === 0) return;
        setReads((count) => count + 1);
        const reserved = reserve(chosen.length);

        try {
          add(await Promise.all(chosen.map((file) => readPickedFile(file, bounds))), reserved);
        } catch (cause: unknown) {
          reservations.settle(reserved.map(({ id }) => id));
          throw cause;
        } finally {
          setReads((count) => count - 1);
        }
      })
      .catch((cause: unknown) => {
        console.error("The file picker did not open.", cause);
        onNote(FILES_FAILED);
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

  const dropped = (uris: readonly string[], unreadable: number) => {
    const reserved = reserve(uris.length);

    return readDropped(uris, bounds)
      .then((contents) => add(contents, reserved, unreadable))
      .catch((cause: unknown) => {
        reservations.settle(reserved.map(({ id }) => id));
        console.error("The dropped pictures were not read.", cause);
      });
  };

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
        isImageType(file.mediaType)
          ? { id, name: file.name, address }
          : { id, name: file.name, detail: fileDetail(file) },
      ),
    [pictures],
  );

  return {
    attached,
    pending: reservations.pending,
    files: pictures.length === 0 ? undefined : pictures.map(({ file }) => file),
    refusal: pictureRefusal(pictures, bounds),
    attach,
    attachCamera,
    attachFiles,
    drop,
    opening,
    reading: reads > 0,
    detach: (id) => {
      reservations.settle([id]);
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
