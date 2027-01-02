import {
  AGENT_ATTACHMENT_TYPE,
  AGENT_BOUNDS,
  type AgentAttachment,
  base64Bytes,
  isUploadedAttachment,
  isUploadedImageType,
  spellsText,
  type UploadedAttachment,
  type UploadedAttachmentType,
} from "@repo/features/agent-wire";
import { PRODUCT_ATTACHMENT_KIND } from "@repo/features/analytics";
import { base64Of } from "@repo/features/attached-files";
import { ATTACHMENT_REFUSAL as REFUSAL, takeWithinBounds } from "@repo/features/attachment-bounds";
import {
  attachedPictureName,
  unusedName,
  writableName,
  writtenMarkers,
} from "@repo/features/file-marker";
import { isStillGif } from "@repo/features/gif-frames";
import { pastedFile } from "@repo/features/long-paste";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { MAX_MEDIA_FILE_BYTES } from "@repo/features/video-signature";
import { DROP_PAYLOAD, type DropTarget, useDropTarget } from "@repo/ui";
import { useEffect, useRef, useState } from "react";
import { droppedFileReader } from "./app-platform.js";
import { attachmentKindOf, countAttachmentTooLarge } from "./attachment-too-large.js";
import { keepUploadPreview, uploadedTypeOf } from "./attachment-upload.js";
import { reportShownFailure } from "./failure-report.js";
import { encodeImage } from "./feedback-images.js";
import { isPictureFile } from "./picture-files.js";

const FILE_GONE_ERRORS: ReadonlySet<string> = new Set(["NotFoundError", "NotReadableError"]);

function isFileGone(cause: unknown): boolean {
  return cause instanceof DOMException && FILE_GONE_ERRORS.has(cause.name);
}

type Held<Uploaded> = AgentAttachment | Uploaded;

type FileRead<Uploaded> = { readonly attachment: Held<Uploaded> } | { readonly refusal: string };

export type FileUploader<Uploaded extends UploadedAttachment> = (
  file: File,
  name: string,
  mediaType: UploadedAttachmentType,
) => Promise<Uploaded | undefined>;

async function stillGifOf(file: File): Promise<string | undefined> {
  if (file.type !== AGENT_ATTACHMENT_TYPE.GIF || file.size > AGENT_BOUNDS.MAX_IMAGE_BYTES) {
    return undefined;
  }

  const bytes = await file.arrayBuffer().then(
    (buffer) => new Uint8Array(buffer),
    () => undefined,
  );

  return bytes !== undefined && isStillGif(bytes) ? base64Of(bytes) : undefined;
}

interface Room {
  readonly most: number;
  readonly held: number;
  readonly inlineBytes: number;
}

function inlineBytesOf(file: AgentAttachment | UploadedAttachment): number {
  return isUploadedAttachment(file) ? 0 : base64Bytes(file.data);
}

function roomOf(held: readonly (AgentAttachment | UploadedAttachment)[], most: number): Room {
  const inline = held.reduce((sum, file) => sum + inlineBytesOf(file), 0);

  return { most, held: held.length, inlineBytes: AGENT_BOUNDS.MAX_ATTACHMENTS_BYTES - inline };
}

type UploadStart<Uploaded> = () => Promise<FileRead<Uploaded>>;

async function uploadStartOf<Uploaded extends UploadedAttachment>(
  file: File,
  upload: FileUploader<Uploaded> | undefined,
  inlineBytes: number,
): Promise<UploadStart<Uploaded> | undefined> {
  if (upload === undefined || isPictureFile(file)) return undefined;

  if (file.size <= Math.min(AGENT_BOUNDS.MAX_FILE_BYTES, inlineBytes)) return undefined;
  const mediaType = await uploadedTypeOf(file);

  if (mediaType === undefined) return undefined;
  const { name } = file;

  if (file.size > MAX_MEDIA_FILE_BYTES) {
    countAttachmentTooLarge(attachmentKindOf(file), file.size);

    return async () => ({ refusal: REFUSAL.MEDIA_TOO_LARGE(name) });
  }

  return async () => {
    const uploaded = await upload(file, name, mediaType);

    return uploaded === undefined
      ? { refusal: REFUSAL.NOT_UPLOADED(name) }
      : { attachment: uploaded };
  };
}

function bytesOfBase64(base64: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
}

interface ReadImage {
  readonly name: string;
  readonly mediaType: UploadedAttachmentType;
  readonly data: string;
  readonly source?: File;
}

async function uploadedImageOf<Uploaded extends UploadedAttachment>(
  { name, mediaType, data, source }: ReadImage,
  upload: FileUploader<Uploaded>,
): Promise<FileRead<Uploaded>> {
  const body = source ?? new File([bytesOfBase64(data)], name, { type: mediaType });
  const uploaded = await upload(body, name, mediaType);

  if (uploaded === undefined) return { refusal: REFUSAL.NOT_UPLOADED(name) };
  keepUploadPreview(uploaded.upload, `data:${mediaType};base64,${data}`);

  return { attachment: uploaded };
}

async function readImageOf(
  file: File,
): Promise<{ readonly image: ReadImage } | { readonly refusal: string }> {
  const { name } = file;
  const gif = await stillGifOf(file);

  if (gif !== undefined) {
    return { image: { name, mediaType: AGENT_ATTACHMENT_TYPE.GIF, data: gif, source: file } };
  }

  const read = await encodeImage(file, AGENT_BOUNDS.MAX_IMAGE_BYTES);

  if ("unreadable" in read) return { refusal: read.unreadable ?? REFUSAL.UNREADABLE(name) };

  return { image: { name, mediaType: read.image.mediaType, data: read.image.base64 } };
}

async function inlineFileOf(file: File): Promise<FileRead<never>> {
  const { name } = file;
  const pdf = file.type === AGENT_ATTACHMENT_TYPE.PDF || name.toLowerCase().endsWith(".pdf");

  const bound = pdf
    ? AGENT_BOUNDS.MAX_PDF_BYTES
    : Math.max(AGENT_BOUNDS.MAX_TEXT_BYTES, AGENT_BOUNDS.MAX_FILE_BYTES);

  if (file.size > bound) {
    countAttachmentTooLarge(pdf ? PRODUCT_ATTACHMENT_KIND.PDF : attachmentKindOf(file), file.size);

    return { refusal: REFUSAL.TOO_LARGE(name) };
  }

  const read = await file.arrayBuffer().then(
    (buffer) => ({ bytes: new Uint8Array(buffer) }),
    (cause: unknown) => {
      const gone = isFileGone(cause);

      reportShownFailure(
        {
          surface: FAILURE_SURFACE.ATTACHMENT_READ,
          cause,
          ...(gone && { refused: true as const }),
        },
        Date.now(),
      );

      return { refusal: gone ? REFUSAL.MOVED(name) : REFUSAL.UNREADABLE(name) };
    },
  );

  if ("refusal" in read) return read;
  const { bytes } = read;

  if (bytes.length === 0) return { refusal: REFUSAL.EMPTY(name) };

  const mediaType = pdf
    ? AGENT_ATTACHMENT_TYPE.PDF
    : spellsText(bytes)
      ? AGENT_ATTACHMENT_TYPE.TEXT
      : AGENT_ATTACHMENT_TYPE.OTHER;

  return { attachment: { name, mediaType, data: base64Of(bytes) } };
}

async function fromDisk(file: File): Promise<File> {
  const read = droppedFileReader();

  if (read === undefined) return file;

  return (await read(file).catch(() => undefined)) ?? file;
}

type OpenedFile =
  | { readonly file: File }
  | { readonly image: ReadImage }
  | { readonly refusal: string };

async function openedFileOf(file: File): Promise<OpenedFile> {
  const local = await fromDisk(file);

  return isPictureFile(local) ? readImageOf(local) : { file: local };
}

async function readOrUploadOf<Uploaded extends UploadedAttachment>(
  opened: OpenedFile,
  upload: FileUploader<Uploaded> | undefined,
  inlineBytes: number,
): Promise<FileRead<Uploaded> | { readonly start: UploadStart<Uploaded> }> {
  if ("refusal" in opened) return opened;

  if ("file" in opened) {
    const start = await uploadStartOf(opened.file, upload, inlineBytes);

    return start === undefined ? inlineFileOf(opened.file) : { start };
  }

  const { image } = opened;

  if (upload !== undefined && base64Bytes(image.data) > inlineBytes) {
    return { start: () => uploadedImageOf(image, upload) };
  }

  return { attachment: { name: image.name, mediaType: image.mediaType, data: image.data } };
}

interface FilesRead<Uploaded> {
  readonly attachments: readonly Held<Uploaded>[];
  readonly refusal: string | undefined;
}

async function readFiles<Uploaded extends UploadedAttachment>(
  files: readonly File[],
  names: readonly string[] | undefined,
  upload: FileUploader<Uploaded> | undefined,
  room: Room,
): Promise<FilesRead<Uploaded>> {
  const fitting = files.slice(0, Math.max(0, room.most - room.held));
  const opened = await Promise.all(fitting.map(openedFileOf));
  const starts: UploadStart<Uploaded>[] = [];
  let inlineBytes = room.inlineBytes;

  for (const each of opened) {
    const read = await readOrUploadOf(each, upload, inlineBytes);

    if ("attachment" in read) inlineBytes -= inlineBytesOf(read.attachment);
    starts.push("start" in read ? read.start : async () => read);
  }

  const reads = await Promise.all(starts.map((start) => start()));

  return {
    attachments: reads.flatMap((read, at) =>
      "attachment" in read
        ? [{ ...read.attachment, name: names?.[at] ?? read.attachment.name }]
        : [],
    ),
    refusal:
      reads.find((read) => "refusal" in read)?.refusal ??
      (fitting.length < files.length ? REFUSAL.FULL(room.most) : undefined),
  };
}

async function fittingUploadOf<Uploaded extends UploadedAttachment>(
  file: Held<Uploaded>,
  upload: FileUploader<Uploaded>,
  inlineBytes: number,
): Promise<UploadStart<Uploaded> | undefined> {
  if (
    isUploadedAttachment(file) ||
    base64Bytes(file.data) <= Math.min(AGENT_BOUNDS.MAX_FILE_BYTES, inlineBytes)
  ) {
    return undefined;
  }

  const { name, mediaType, data } = file;

  if (isUploadedImageType(mediaType) && base64Bytes(data) <= AGENT_BOUNDS.MAX_IMAGE_BYTES) {
    return base64Bytes(data) <= inlineBytes
      ? undefined
      : () => uploadedImageOf({ name, mediaType, data }, upload);
  }

  return uploadStartOf(
    new File([bytesOfBase64(data)], name, { type: mediaType }),
    upload,
    inlineBytes,
  );
}

export async function fittedAttachments<Uploaded extends UploadedAttachment>(
  files: readonly Held<Uploaded>[],
  upload: FileUploader<Uploaded>,
): Promise<FilesRead<Uploaded>> {
  const starts: UploadStart<Uploaded>[] = [];
  let inlineBytes = AGENT_BOUNDS.MAX_ATTACHMENTS_BYTES;

  for (const file of files) {
    const start = await fittingUploadOf(file, upload, inlineBytes);

    if (start === undefined) inlineBytes -= inlineBytesOf(file);
    starts.push(start ?? (async () => ({ attachment: file })));
  }

  const reads = await Promise.all(starts.map((start) => start()));

  return {
    attachments: reads.flatMap((read) => ("attachment" in read ? [read.attachment] : [])),
    refusal: reads.find((read) => "refusal" in read)?.refusal,
  };
}

function withFiles<Uploaded extends UploadedAttachment>(
  held: readonly Held<Uploaded>[],
  read: FilesRead<Uploaded>,
  most: number = AGENT_BOUNDS.MAX_ATTACHMENTS,
): FilesRead<Uploaded> {
  const taken = takeWithinBounds(held, read.attachments, {
    most,
    totalBytes: AGENT_BOUNDS.MAX_ATTACHMENTS_BYTES,
    full: REFUSAL.FULL(most),
  });

  return { attachments: taken.attachments, refusal: read.refusal ?? taken.refusal };
}

export interface PendingFile {
  readonly name: string;
  readonly type: string;
  readonly file: Promise<File | undefined>;
}

interface AttachedFilesHolder<Uploaded> {
  readonly attachments: readonly Held<Uploaded>[];
  readonly update: (next: (was: readonly Held<Uploaded>[]) => readonly Held<Uploaded>[]) => void;
}

interface AttachedInWords {
  readonly place: () => ((names: readonly string[]) => boolean) | undefined;
  readonly remove: (names: readonly string[]) => void;
}

export interface AttachedFilesOptions<Uploaded extends UploadedAttachment = never> {
  readonly onRefusal: (words: string | undefined) => void;
  readonly holder?: NoInfer<AttachedFilesHolder<Uploaded>> | undefined;
  readonly most?: number | undefined;
  readonly held?: boolean | undefined;
  readonly inWords?: AttachedInWords | undefined;
  readonly words?: string | undefined;
  readonly upload?: FileUploader<Uploaded> | undefined;
}

export interface AttachedFiles<Uploaded extends UploadedAttachment = never> {
  readonly attachments: readonly Held<Uploaded>[];
  readonly reading: boolean;
  readonly attach: (files: readonly File[]) => void;
  readonly paste: (files: readonly File[]) => boolean;
  readonly adopt: (files: readonly PendingFile[]) => readonly string[] | undefined;
  readonly known: (name: string) => Held<Uploaded> | undefined;
  readonly pasteText: (words: string) => boolean;
  readonly now: () => readonly Held<Uploaded>[];
  readonly set: (attachments: readonly Held<Uploaded>[]) => void;
  readonly drop: DropTarget;
  readonly follow: (words: string) => void;
  readonly settle: () => void;
}

export function useAttachedFiles<Uploaded extends UploadedAttachment = never>(
  options: AttachedFilesOptions<Uploaded>,
): AttachedFiles<Uploaded> {
  const [own, setOwn] = useState<readonly Held<Uploaded>[]>([]);
  const ownNow = useRef(own);

  const ownHolder: AttachedFilesHolder<Uploaded> = {
    attachments: own,
    update: (next) => {
      ownNow.current = next(ownNow.current);
      setOwn(ownNow.current);
    },
  };

  const heldRef = useRef<readonly Held<Uploaded>[]>(options.holder?.attachments ?? own);
  const externalRef = useRef(options.holder?.attachments);

  if (options.holder?.attachments !== externalRef.current) {
    externalRef.current = options.holder?.attachments;

    if (options.holder !== undefined) heldRef.current = options.holder.attachments;
  }

  const latest = useRef(options);
  latest.current = options;
  const heldNow = () => (latest.current.holder === undefined ? ownNow.current : heldRef.current);

  const updateHeld = (next: (now: readonly Held<Uploaded>[]) => readonly Held<Uploaded>[]) => {
    const holder = latest.current.holder;

    if (holder === undefined) {
      ownHolder.update(next);

      return;
    }

    heldRef.current = next(heldRef.current);
    holder.update(next);
  };

  const [reading, setReading] = useState(0);

  const [opened] = useState(
    () => new Set(writtenMarkers(options.words ?? "").map((marker) => marker.name)),
  );

  const placed = useRef(opened);
  const stashed = useRef(new Map<string, Held<Uploaded>>());
  const minted = useRef(new Set<string>());
  const settling = useRef(false);
  const wordsNow = useRef(options.words ?? "");
  const mounted = useRef(true);
  const inFlight = useRef<Promise<void> | undefined>(undefined);

  const serialized = (work: () => Promise<void>) => {
    const previous = inFlight.current;
    const run = previous === undefined ? work() : previous.then(work, work);

    const settled = run.then(
      () => {
        if (inFlight.current === settled) inFlight.current = undefined;
      },
      () => {
        if (inFlight.current === settled) inFlight.current = undefined;
      },
    );

    inFlight.current = settled;
  };

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  const usedNames = () =>
    new Set([...heldNow().map((file) => file.name), ...stashed.current.keys(), ...minted.current]);

  const named = (
    files: readonly { readonly name: string; readonly type: string }[],
  ): readonly string[] => {
    const used = usedNames();

    return files.map((file) => {
      const name = isPictureFile(file)
        ? attachedPictureName(file.name, used)
        : unusedName(writableName(file.name), used);

      used.add(name);
      minted.current.add(name);

      return name;
    });
  };

  const take = (read: FilesRead<Uploaded>, chipped: readonly string[]) => {
    const { most = AGENT_BOUNDS.MAX_ATTACHMENTS, onRefusal } = latest.current;
    const marked = new Set(writtenMarkers(wordsNow.current).map((marker) => marker.name));

    const out = read.attachments.filter(
      (file) => chipped.includes(file.name) && !marked.has(file.name),
    );

    const unplaced =
      latest.current.inWords === undefined
        ? []
        : read.attachments.filter((file) => !chipped.includes(file.name) && !marked.has(file.name));

    for (const file of out) stashed.current.set(file.name, file);

    const kept = {
      attachments: read.attachments.filter(
        (file) => !out.includes(file) && !unplaced.includes(file),
      ),
      refusal:
        read.refusal ?? (unplaced[0] === undefined ? undefined : REFUSAL.NO_ROOM(unplaced[0].name)),
    };

    const taken = withFiles(heldNow(), kept, most);
    updateHeld((now) => withFiles(now, kept, most).attachments);
    onRefusal(taken.refusal);

    const gone = chipped.filter(
      (name) => !stashed.current.has(name) && !taken.attachments.some((file) => file.name === name),
    );

    if (gone.length > 0) latest.current.inWords?.remove(gone);
  };

  const attach = (chosen: readonly File[]) => {
    if (chosen.length === 0 || latest.current.held === true) return;
    const { most = AGENT_BOUNDS.MAX_ATTACHMENTS, inWords, onRefusal } = latest.current;
    const files = chosen.slice(0, Math.max(0, most - heldNow().length));
    const full = files.length < chosen.length ? REFUSAL.FULL(most) : undefined;
    const place = inWords?.place();
    const names = place === undefined || files.length === 0 ? undefined : named(files);
    const chipped = names !== undefined && place?.(names) === true ? names : [];

    if (files.length === 0 || (inWords !== undefined && chipped.length === 0)) {
      onRefusal(full ?? REFUSAL.NO_ROOM(files[0]?.name ?? ""));

      return;
    }

    for (const name of chipped) placed.current.add(name);
    setReading((count) => count + 1);
    serialized(() =>
      readFiles(files, names, latest.current.upload, roomOf(heldNow(), most))
        .then((read) => {
          if (mounted.current) take({ ...read, refusal: read.refusal ?? full }, chipped);
        })
        .finally(() => setReading((count) => count - 1)),
    );
  };

  const drop = useDropTarget(
    (dropped) => {
      if (dropped.kind === DROP_PAYLOAD.FILES) attach(dropped.files);
    },
    { open: () => options.held !== true },
  );

  return {
    attachments: (options.holder ?? ownHolder).attachments,
    reading: reading > 0,
    attach,
    paste: (files) => {
      if (files.length === 0) return false;
      attach(files);

      return true;
    },
    adopt: (pending) => {
      const { held, inWords } = latest.current;

      if (pending.length === 0 || held === true || inWords === undefined) return undefined;
      const names = named(pending);

      for (const name of names) placed.current.add(name);
      setReading((count) => count + 1);
      serialized(() =>
        Promise.all(pending.map((each) => each.file))
          .then(async (files) => {
            const kept = files.flatMap((file, at) => (file === undefined ? [] : [at]));

            const { most = AGENT_BOUNDS.MAX_ATTACHMENTS, upload } = latest.current;

            const done = await readFiles(
              kept.flatMap((at) => files[at] ?? []),
              kept.map((at) => names[at] ?? ""),
              upload,
              roomOf(heldNow(), most),
            );

            const lost = names.find((_, at) => files[at] === undefined);

            if (!mounted.current) return;
            take(
              { ...done, refusal: lost === undefined ? done.refusal : REFUSAL.UNREADABLE(lost) },
              names,
            );
          })
          .finally(() => setReading((count) => count - 1)),
      );

      return names;
    },
    known: (name) => heldNow().find((file) => file.name === name) ?? stashed.current.get(name),
    pasteText: (words) => {
      const { most = AGENT_BOUNDS.MAX_ATTACHMENTS, held } = latest.current;

      if (held === true) return false;
      const file = pastedFile(words, usedNames());

      if (file === undefined) return false;
      const read = { attachments: [file], refusal: undefined };

      if (withFiles(heldNow(), read, most).refusal !== undefined) return false;
      const { inWords } = latest.current;

      if (inWords !== undefined && inWords.place()?.([file.name]) !== true) return false;
      latest.current.onRefusal(undefined);
      minted.current.add(file.name);
      placed.current.add(file.name);
      updateHeld((now) => withFiles(now, read, most).attachments);

      return true;
    },
    now: heldNow,
    set: (next) => {
      latest.current.onRefusal(undefined);
      updateHeld(() => next);
    },
    drop,
    settle: () => {
      settling.current = true;
    },
    follow: (words) => {
      wordsNow.current = words;

      if (latest.current.inWords === undefined) return;
      const held = heldNow();

      if (settling.current && words === "" && held.length === 0) {
        settling.current = false;
        placed.current.clear();
        stashed.current.clear();
        minted.current.clear();

        return;
      }

      if (words !== "") settling.current = false;
      const marked = new Set(writtenMarkers(words).map((marker) => marker.name));
      const gone = held.filter((file) => placed.current.has(file.name) && !marked.has(file.name));

      const back = [...stashed.current.values()].filter(
        (file) => marked.has(file.name) && !held.some((each) => each.name === file.name),
      );

      for (const file of gone) stashed.current.set(file.name, file);

      for (const file of back) stashed.current.delete(file.name);

      for (const name of marked) placed.current.add(name);

      if (gone.length === 0 && back.length === 0) return;
      updateHeld((now) => [
        ...now.filter((file) => !gone.includes(file)),
        ...back.filter((file) => !now.some((each) => each.name === file.name)),
      ]);
    },
  };
}
