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
  ATTACHMENT_REFUSAL_REASON,
  type AttachmentBounds,
  type AttachmentRefused,
  takeWithinBounds,
} from "@repo/features/attachment-bounds";
import { chipSize } from "@repo/features/attachment-model";
import { cameraRefusal } from "@repo/features/camera-refusal";
import { isVideoType } from "@repo/features/conversation-picture-wire";
import {
  isPictureName,
  nextPictureName,
  pictureName,
  unusedName,
  writableName,
} from "@repo/features/file-marker";
import { PASTED_TEXT_BYTES, pastedFile } from "@repo/features/long-paste";
import { type PendingPicture, reservedPictures } from "@repo/features/picture-chips";
import { encodeWithin, PICTURE_LONG_EDGE } from "@repo/features/picture-fit";
import {
  type AttachedPicture,
  type DroppedPictures,
  type TakeDroppedPictures,
  takeDropped,
} from "@repo/ui-native";
import { randomUUID } from "expo-crypto";
import { File } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import {
  type ImagePickerAsset,
  launchCameraAsync,
  launchImageLibraryAsync,
  type MediaType,
  requestCameraPermissionsAsync,
  VideoExportPreset,
} from "expo-image-picker";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { attachmentTelemetry } from "./attachment-reports.js";
import { cameraAvailable, type PickedNativeFile, pickFiles } from "./native-interactions-module.js";
import { readPickedBytes, readPickedVideo, unreadableFile } from "./picked-file.js";

const PICTURE_QUALITY = 0.8;

const LIBRARY_VIDEO_PRESET = VideoExportPreset.H264_640x480;

export const PICKER_FAILED = "Photos couldn't be opened. Try again.";
const CAMERA_FAILED = "The camera couldn't be opened. Try again.";
const FILES_FAILED = "Files couldn't be opened. Try again.";

export interface PictureBounds {
  readonly most: number;
  readonly pictureBytes: number;
  readonly totalBytes: number;
  readonly quality: number;
  readonly full: string;
  readonly mediaTypes: MediaType[];
}

export const MESSAGE_PICTURES: PictureBounds = {
  most: AGENT_BOUNDS.MAX_ATTACHMENTS,
  pictureBytes: AGENT_BOUNDS.MAX_IMAGE_BYTES,
  totalBytes: AGENT_BOUNDS.MAX_ATTACHMENTS_BYTES,
  quality: PICTURE_QUALITY,
  full: ATTACHMENT_REFUSAL.FULL(AGENT_BOUNDS.MAX_ATTACHMENTS),
  mediaTypes: ["images", "videos"],
};

export interface HeldPicture {
  readonly id: string;
  readonly file: AgentAttachment;
  readonly address?: string | undefined;
}

interface ReadPicture {
  readonly data: string;
  readonly mediaType: AgentAttachmentType;
  readonly previewUri?: string | undefined;
  readonly name?: string | undefined;
}

export type FileRead = ReadPicture | AttachmentRefused | undefined;

function isImageType(mediaType: AgentAttachmentType): boolean {
  return (
    mediaType === AGENT_ATTACHMENT_TYPE.JPEG ||
    mediaType === AGENT_ATTACHMENT_TYPE.PNG ||
    mediaType === AGENT_ATTACHMENT_TYPE.WEBP ||
    mediaType === AGENT_ATTACHMENT_TYPE.GIF
  );
}

interface EncodedPicture {
  readonly data: string;
  readonly uri: string;
}

const attachmentPreviews = new WeakMap<AgentAttachment, string>();

function jpegOf(encoded: EncodedPicture | null | undefined): ReadPicture | undefined {
  return encoded === null || encoded === undefined
    ? undefined
    : { data: encoded.data, mediaType: AGENT_ATTACHMENT_TYPE.JPEG, previewUri: encoded.uri };
}

export function attachedFiles(files: readonly AgentAttachment[]): readonly AttachedPicture[] {
  return files.map((file) =>
    isImageType(file.mediaType)
      ? {
          id: file.name,
          name: file.name,
          address: attachmentPreviews.get(file) ?? `data:${file.mediaType};base64,${file.data}`,
        }
      : { id: file.name, name: file.name, detail: fileDetail(file), video: videoAddress(file) },
  );
}

function videoAddress({ mediaType, data }: AgentAttachment): string | undefined {
  return isVideoType(mediaType) ? `data:${mediaType};base64,${data}` : undefined;
}

function fileDetail(file: AgentAttachment): string {
  return chipSize({ name: file.name, mediaType: file.mediaType, url: "" }, file.data);
}

export function deleteSaved(uri: string) {
  try {
    const file = new File(uri);

    if (file.exists) file.delete();
  } catch (error: unknown) {
    console.error("A picture's file was not deleted.", error);
  }
}

function readPicture(
  uri: string,
  bounds: PictureBounds,
  keepSaved: boolean,
): Promise<EncodedPicture> {
  return attachmentTelemetry.compressing(() => compressedPicture(uri, bounds, keepSaved));
}

async function compressedPicture(
  uri: string,
  bounds: PictureBounds,
  keepSaved: boolean,
): Promise<EncodedPicture> {
  const context = ImageManipulator.manipulate(uri, {
    maxWidth: PICTURE_LONG_EDGE,
    maxHeight: PICTURE_LONG_EDGE,
  });

  let keptUri: string | undefined;

  try {
    const image = await context.renderAsync();

    const data = await encodeWithin(
      async (quality) => {
        const saved = await image.saveAsync({
          compress: quality,
          format: SaveFormat.JPEG,
          base64: true,
        });

        if (keepSaved) {
          if (keptUri !== undefined && keptUri !== saved.uri) deleteSaved(keptUri);
          keptUri = saved.uri;
        } else {
          deleteSaved(saved.uri);
        }

        if (saved.base64 === undefined) throw new Error("The picture was saved without its bytes.");

        return saved.base64;
      },
      bounds.pictureBytes,
      bounds.quality,
    );

    return { data, uri: keepSaved ? (keptUri ?? uri) : uri };
  } catch (cause: unknown) {
    if (keptUri !== undefined) deleteSaved(keptUri);
    throw cause;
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

  if (png !== undefined) {
    return { data: png, mediaType: AGENT_ATTACHMENT_TYPE.PNG, previewUri: asset.uri };
  }

  return readPicture(asset.uri, bounds, false)
    .then(jpegOf)
    .catch(() => undefined);
}

function maxBytesFor(mediaType: AgentAttachmentType, bounds: PictureBounds): number {
  if (mediaType === AGENT_ATTACHMENT_TYPE.TEXT) return PASTED_TEXT_BYTES;

  if (mediaType === AGENT_ATTACHMENT_TYPE.PDF) return AGENT_BOUNDS.MAX_PDF_BYTES;

  if (isImageType(mediaType)) return bounds.pictureBytes;

  return AGENT_BOUNDS.MAX_FILE_BYTES;
}

function clampAttachmentName(
  name: string,
  max: number = AGENT_BOUNDS.MAX_ATTACHMENT_NAME_CHARS,
): string {
  if (name.length <= max) return name;
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 && name.length - dot <= 16 ? name.slice(dot) : "";
  const stem = name.slice(0, Math.max(1, max - ext.length));

  return `${stem}${ext}`;
}

function uniqueAttachmentName(raw: string, used: ReadonlySet<string>): string {
  const max = AGENT_BOUNDS.MAX_ATTACHMENT_NAME_CHARS;
  const written = writableName(raw);
  const first = unusedName(clampAttachmentName(written, max), used);

  if (first.length <= max) return first;

  return unusedName(clampAttachmentName(written, Math.max(1, max - (first.length - max))), used);
}

function jpgNameOf(name: string): string {
  const dot = name.lastIndexOf(".");

  return dot > 0 ? `${name.slice(0, dot)}.jpg` : `${name}.jpg`;
}

function videoNameOf(asset: ImagePickerAsset): string | undefined {
  return asset.type === "video" ? (asset.fileName ?? undefined) : undefined;
}

async function pickedAsset(asset: ImagePickerAsset, bounds: PictureBounds): Promise<FileRead> {
  if (asset.type === "video") {
    const file = new File(asset.uri);

    return readPickedVideo(
      {
        name: videoNameOf(asset),
        mimeType: asset.mimeType,
        size: asset.fileSize ?? file.size,
        base64: () => file.base64(),
      },
      AGENT_BOUNDS.MAX_FILE_BYTES,
    ).finally(() => deleteSaved(asset.uri));
  }

  return pickedPicture(asset, bounds);
}

async function readPickedFile(picked: PickedNativeFile, bounds: PictureBounds): Promise<FileRead> {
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

      const converted = await readPicture(picked.uri, bounds, true)
        .then(jpegOf)
        .catch(() => undefined);

      return converted === undefined ? undefined : { ...converted, name: jpgNameOf(picked.name) };
    }

    const read = await readPickedBytes(
      { name: picked.name, size, base64: () => file.base64() },
      maxBytesFor(mediaType, bounds),
    );

    if ("refusal" in read) return read;

    const resolvedType =
      mediaType === AGENT_ATTACHMENT_TYPE.TEXT && !spellsText(await file.bytes())
        ? AGENT_ATTACHMENT_TYPE.OTHER
        : mediaType;

    return { data: read.data, mediaType: resolvedType, name: picked.name };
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
    uris.map((uri) =>
      readPicture(uri, bounds, true)
        .then(jpegOf)
        .catch(() => undefined),
    ),
  ).finally(() => uris.forEach(deleteSaved));
}

export interface AttachPresses {
  readonly library: () => void;
  readonly camera: () => void;
  readonly files: () => void;
}

export interface AttachedPictures {
  readonly attached: readonly AttachedPicture[];
  readonly pending: readonly PendingPicture[];
  readonly files: readonly AgentAttachment[] | undefined;
  readonly refusal: string | undefined;
  readonly attach: AttachPresses;
  readonly drop: TakeDroppedPictures;
  readonly adopt: (contents: readonly FileRead[]) => void;
  readonly opening: boolean;
  readonly reading: boolean;
  readonly detach: (id: string) => void;
  readonly take: () => readonly HeldPicture[];
  readonly putBack: (pictures: readonly HeldPicture[]) => void;
  readonly replace: (pictures: readonly HeldPicture[]) => void;
  readonly pasteText: (words: string) => boolean;
}

interface ChosenFile {
  readonly name?: string | undefined;
  readonly address?: string | undefined;
  readonly read: () => Promise<FileRead>;
}

interface AttachSource {
  readonly failed: string;
  readonly choose: (
    room: number,
    bounds: PictureBounds,
  ) => Promise<{ readonly files: readonly ChosenFile[]; readonly refusal?: string | undefined }>;
}

const ATTACH_SOURCE = {
  LIBRARY: {
    failed: PICKER_FAILED,
    choose: async (room, bounds) => {
      const picked = await launchImageLibraryAsync({
        mediaTypes: bounds.mediaTypes,
        allowsMultipleSelection: true,
        selectionLimit: room,
        videoExportPreset: LIBRARY_VIDEO_PRESET,
      });

      return {
        files: (picked.assets ?? []).map((asset) => ({
          ...(asset.type === "video" ? { name: videoNameOf(asset) } : { address: asset.uri }),
          read: () => pickedAsset(asset, bounds),
        })),
      };
    },
  },
  CAMERA: {
    failed: CAMERA_FAILED,
    choose: async (_room, bounds) => {
      const refusal = await cameraRefusal(cameraAvailable, requestCameraPermissionsAsync);

      if (refusal !== undefined) return { files: [], refusal };

      const picked = await launchCameraAsync({
        mediaTypes: bounds.mediaTypes,
        quality: bounds.quality,
      });

      return {
        files: (picked.assets ?? []).map((asset) => ({
          name: videoNameOf(asset),
          read: () => pickedAsset(asset, bounds),
        })),
      };
    },
  },
  FILES: {
    failed: FILES_FAILED,
    choose: async (room, bounds) => {
      const picked = await pickFiles(room > 1);

      for (const extra of picked.slice(room)) deleteSaved(extra.uri);

      return {
        files: picked.slice(0, room).map((file) => ({
          name: isImageType(agentAttachmentTypeOf(file.mimeType)) ? undefined : file.name,
          read: () => readPickedFile(file, bounds),
        })),
      };
    },
  },
} as const satisfies Record<string, AttachSource>;

interface FilesTaken {
  readonly taken: readonly HeldPicture[];
  readonly refused: AttachmentRefused | undefined;
}

function takeRead(
  held: readonly AgentAttachment[],
  waiting: readonly PendingPicture[],
  reserved: readonly PendingPicture[],
  contents: readonly FileRead[],
  unreadable: number,
  bounds: PictureBounds,
): FilesTaken {
  const still = new Set(waiting.map(({ id }) => id));
  const heldNames = new Set(held.map(({ name }) => name));
  const usedNames = new Set([...heldNames, ...waiting.map(({ name }) => name)]);

  const read = reserved.flatMap(
    ({ id, name }, index): readonly (HeldPicture | AttachmentRefused)[] => {
      const picture = contents[index];

      if (!still.has(id)) return [];

      if (picture === undefined) return [unreadableFile(name)];

      if ("refusal" in picture) return [picture];

      const finalName =
        (isPictureName(name) || heldNames.has(name)) &&
        picture.name !== undefined &&
        picture.name.trim() !== ""
          ? uniqueAttachmentName(picture.name, usedNames)
          : name;

      usedNames.add(finalName);
      const file = { name: finalName, mediaType: picture.mediaType, data: picture.data };

      if (picture.previewUri !== undefined) attachmentPreviews.set(file, picture.previewUri);

      return [{ ...heldPictureOf(file), id }];
    },
  );

  const unread =
    read.find((each): each is AttachmentRefused => "refusal" in each) ??
    (unreadable > 0 ? unreadableFile(nextPictureName(usedNames)) : undefined);

  const readable = read.filter((each): each is HeldPicture => !("refusal" in each));

  const { attachments, refusal, reason } = takeWithin(
    held,
    readable.map(({ file }) => file),
    bounds,
  );

  const kept = new Set(attachments);

  const over = refusal === undefined || reason === undefined ? undefined : { refusal, reason };

  return { taken: readable.filter(({ file }) => kept.has(file)), refused: unread ?? over };
}

export function heldPictureOf(file: AgentAttachment): HeldPicture {
  return isImageType(file.mediaType)
    ? {
        id: randomUUID(),
        file,
        address: attachmentPreviews.get(file) ?? `data:${file.mediaType};base64,${file.data}`,
      }
    : { id: randomUUID(), file };
}

export async function readDroppedItems(
  uris: readonly string[],
  files: readonly PickedNativeFile[],
  unreadable: number,
  bounds: PictureBounds = MESSAGE_PICTURES,
): Promise<readonly FileRead[]> {
  const [pictures, read] = await Promise.all([
    readDropped(uris, bounds),
    Promise.all(files.map((file) => readPickedFile(file, bounds))),
  ]);

  return [...pictures, ...read, ...Array.from({ length: unreadable }, () => undefined)];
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

interface PendingPictures {
  readonly pending: readonly PendingPicture[];
  readonly waiting: () => readonly PendingPicture[];
  readonly reserve: (
    taken: readonly string[],
    chosen: readonly Pick<ChosenFile, "name" | "address">[],
  ) => readonly PendingPicture[];
  readonly settle: (ids: readonly string[]) => void;
}

interface ScopedPicture extends PendingPicture {
  readonly scope: string | undefined;
}

function usePendingPictures(scope?: string): PendingPictures {
  const [held, setHeld] = useState<readonly ScopedPicture[]>([]);
  const waiting = useRef(held);

  const hold = (next: readonly ScopedPicture[]) => {
    waiting.current = next;
    setHeld(next);
  };

  const pending = useMemo(
    () =>
      held.flatMap((each) =>
        each.scope === scope
          ? [
              each.address === undefined
                ? { id: each.id, name: each.name }
                : { id: each.id, name: each.name, address: each.address },
            ]
          : [],
      ),
    [held, scope],
  );

  return {
    pending,
    waiting: () => waiting.current,
    reserve: (taken, chosen) => {
      const used = new Set([...taken, ...waiting.current.map(({ name }) => name)]);
      const names = [...used];

      const ownNames = chosen.map(({ name }) => {
        if (name === undefined || name.trim() === "") return undefined;
        const own = uniqueAttachmentName(name, used);
        used.add(own);

        return own;
      });

      const reserved = reservedPictures(
        names,
        chosen.map(() => randomUUID()),
        chosen.map(({ address }) => address),
        ownNames,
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

type ReadContents = readonly FileRead[];

export interface Attaching {
  readonly pending: readonly PendingPicture[];
  readonly reading: boolean;
  readonly attach: AttachPresses;
  readonly drop: (dropped: DroppedPictures | Promise<DroppedPictures>) => Promise<void>;
  readonly adopt: (contents: ReadContents) => void;
  readonly letGo: (id: string) => void;
}

export function useAttaching(input: {
  readonly held: () => readonly AgentAttachment[];
  readonly hold: (take: (now: readonly AgentAttachment[]) => readonly HeldPicture[]) => void;
  readonly onNote: (note: string | undefined) => void;
  readonly bounds: PictureBounds;
  readonly scope?: string | undefined;
}): Attaching {
  const { held, hold, onNote, bounds, scope } = input;
  const reservations = usePendingPictures(scope);
  const [reads, setReads] = useState(0);

  const reserve = (chosen: readonly Pick<ChosenFile, "name" | "address">[]) =>
    reservations.reserve(
      held().map(({ name }) => name),
      chosen,
    );

  const refuse = ({ refusal, reason }: AttachmentRefused) => {
    attachmentTelemetry.refused(reason);
    onNote(refusal);
  };

  const add = (contents: ReadContents, reserved: readonly PendingPicture[], unreadable = 0) => {
    let refused: AttachmentRefused | undefined;

    hold((now) => {
      const read = takeRead(now, reservations.waiting(), reserved, contents, unreadable, bounds);

      refused = read.refused;

      return read.taken;
    });
    reservations.settle(reserved.map(({ id }) => id));

    if (refused === undefined) onNote(undefined);
    else refuse(refused);
  };

  const readInto = async (
    read: Promise<ReadContents>,
    reserved: readonly PendingPicture[],
    unreadable = 0,
  ) => {
    setReads((count) => count + 1);

    try {
      add(await read, reserved, unreadable);
    } finally {
      reservations.settle(reserved.map(({ id }) => id));
      setReads((count) => count - 1);
    }
  };

  const pressOf = (source: AttachSource) => () => {
    const room = bounds.most - held().length - reservations.waiting().length;

    if (room <= 0) {
      refuse({ refusal: bounds.full, reason: ATTACHMENT_REFUSAL_REASON.FULL });

      return;
    }

    setReads((count) => count + 1);

    source
      .choose(room, bounds)
      .then(({ files, refusal }) => {
        if (refusal !== undefined) onNote(refusal);

        if (files.length === 0) return;

        return readInto(Promise.all(files.map(({ read }) => read())), reserve(files));
      })
      .catch((cause: unknown) => {
        console.error(source.failed, cause);
        onNote(source.failed);
      })
      .finally(() => setReads((count) => count - 1));
  };

  return {
    pending: reservations.pending,
    reading: reads > 0,
    attach: {
      library: pressOf(ATTACH_SOURCE.LIBRARY),
      camera: pressOf(ATTACH_SOURCE.CAMERA),
      files: pressOf(ATTACH_SOURCE.FILES),
    },
    drop: (dropped) =>
      takeDropped(dropped, setReads, ({ uris, unreadable }) =>
        readInto(
          readDropped(uris, bounds),
          reserve(uris.map((address) => ({ address }))),
          unreadable,
        ),
      ).catch((cause: unknown) => console.error("The dropped pictures were not read.", cause)),
    adopt: (contents) => add(contents, reserve(contents.map(() => ({})))),
    letGo: (id) => reservations.settle([id]),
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

  const attaching = useAttaching({
    held: () => held.current.map(({ file }) => file),
    hold: (take) => {
      const now = held.current;
      const next = [...now, ...take(now.map(({ file }) => file))];
      held.current = next;
      setPictures(next);
    },
    onNote,
    bounds,
  });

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

  const [opening, setOpening] = useState(opensWith !== undefined && opensWith.length > 0);

  const open = useEffectEvent(() => {
    if (opensWith === undefined || opensWith.length === 0) return;
    void attaching.drop({ uris: opensWith, unreadable: 0 }).finally(() => setOpening(false));
  });

  useEffect(() => open(), []);

  const attached = useMemo(
    () =>
      pictures.map(({ id, file, address }) =>
        isImageType(file.mediaType)
          ? { id, name: file.name, address }
          : { id, name: file.name, detail: fileDetail(file), video: videoAddress(file) },
      ),
    [pictures],
  );

  return {
    attached,
    pending: attaching.pending,
    files: pictures.length === 0 ? undefined : pictures.map(({ file }) => file),
    refusal: pictureRefusal(pictures, bounds),
    attach: attaching.attach,
    drop: (dropped) => void attaching.drop(dropped),
    adopt: (contents) => {
      if (contents.length > 0) attaching.adopt(contents);
    },
    opening,
    reading: attaching.reading,
    detach: (id) => {
      attaching.letGo(id);
      const next = held.current.filter((picture) => picture.id !== id);
      held.current = next;
      setPictures(next);
      onNote(undefined);
    },
    replace: (pictures) => {
      held.current = pictures;
      setPictures(pictures);
    },
    take: () => {
      const taken = held.current;
      held.current = [];
      setPictures([]);

      return taken;
    },
    putBack: (carried) => {
      let number = 0;
      const used = new Set<string>();

      const next = [...carried, ...held.current].map((picture) => {
        if (isPictureName(picture.file.name)) {
          number += 1;
          const nextName = pictureName(number);
          used.add(nextName);

          return { ...picture, file: { ...picture.file, name: nextName } };
        }

        const nextName = used.has(picture.file.name)
          ? uniqueAttachmentName(picture.file.name, used)
          : picture.file.name;

        used.add(nextName);

        return nextName === picture.file.name
          ? picture
          : { ...picture, file: { ...picture.file, name: nextName } };
      });

      held.current = next;
      setPictures(next);
    },
    pasteText,
  };
}
