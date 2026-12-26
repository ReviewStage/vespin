import { Schema } from "effect";

export const WEBM_TYPE = "video/webm";

export const MP4_TYPE = "video/mp4";

export const PLAYABLE_VIDEO_TYPE = { WEBM: WEBM_TYPE, MP4: MP4_TYPE } as const;

export type PlayableVideoType = (typeof PLAYABLE_VIDEO_TYPE)[keyof typeof PLAYABLE_VIDEO_TYPE];

export const playableVideoTypeSchema = Schema.Literals(Object.values(PLAYABLE_VIDEO_TYPE));

export const MAX_MEDIA_FILE_BYTES = 100_000_000;

const EBML_MAGIC = [0x1a, 0x45, 0xdf, 0xa3] as const;

const EBML_ID = {
  HEADER: 0x1a45dfa3,
  DOC_TYPE: 0x4282,
  SEGMENT: 0x18538067,
  TRACKS: 0x1654ae6b,
  TRACK_ENTRY: 0xae,
  TRACK_TYPE: 0x83,
  VIDEO: 0xe0,
  PIXEL_WIDTH: 0xb0,
  PIXEL_HEIGHT: 0xba,
  CLUSTER: 0x1f43b675,
} as const;

const WEBM_DOC_TYPE = "webm";

const WEBM_AUDIO_TRACK = 2;

const WALKED: ReadonlySet<number> = new Set([
  EBML_ID.SEGMENT,
  EBML_ID.TRACKS,
  EBML_ID.TRACK_ENTRY,
  EBML_ID.VIDEO,
]);

interface Vint {
  readonly value: number;
  readonly length: number;
  readonly unknown: boolean;
}

function readVint(bytes: Uint8Array, at: number, keepMarker: boolean): Vint | undefined {
  const first = bytes[at];

  if (first === undefined || first === 0) return undefined;
  let length = 1;

  while (length <= 8 && (first & (0x80 >> (length - 1))) === 0) length += 1;

  if (length > 8 || at + length > bytes.length) return undefined;
  let value = keepMarker ? first : first & (0xff >> length);
  let allOnes = value === 0xff >> length;

  for (let index = 1; index < length; index += 1) {
    const byte = bytes[at + index] ?? 0;
    value = value * 256 + byte;
    allOnes &&= byte === 0xff;
  }

  return { value, length, unknown: !keepMarker && allOnes };
}

interface ElementHeader {
  readonly id: number;
  readonly body: number;
  readonly end: number;
}

function readHeader(bytes: Uint8Array, at: number, limit: number): ElementHeader | undefined {
  const id = readVint(bytes, at, true);

  if (id === undefined) return undefined;
  const size = readVint(bytes, at + id.length, false);

  if (size === undefined) return undefined;
  const body = at + id.length + size.length;
  const end = size.unknown ? limit : Math.min(limit, body + size.value);

  return { id: id.value, body, end };
}

function readUint(bytes: Uint8Array, from: number, to: number): number {
  let value = 0;

  for (let at = from; at < to; at += 1) value = value * 256 + (bytes[at] ?? 0);

  return value;
}

export function startsLikeWebm(bytes: Uint8Array): boolean {
  return EBML_MAGIC.every((byte, index) => bytes[index] === byte);
}

function docTypeOf(bytes: Uint8Array): string | undefined {
  if (!startsLikeWebm(bytes)) return undefined;
  const header = readHeader(bytes, 0, bytes.length);

  if (header === undefined) return undefined;

  for (let at = header.body; at < header.end; ) {
    const child = readHeader(bytes, at, header.end);

    if (child === undefined) return undefined;

    if (child.id === EBML_ID.DOC_TYPE) {
      let end = child.end;

      while (end > child.body && bytes[end - 1] === 0) end -= 1;

      if (end - child.body > WEBM_DOC_TYPE.length) return undefined;

      return String.fromCharCode(...bytes.subarray(child.body, end));
    }

    at = child.end;
  }

  return undefined;
}

export interface VideoDimensions {
  readonly width: number;
  readonly height: number;
}

function someWebmHeaderElement(
  bytes: Uint8Array,
  found: (element: ElementHeader) => boolean,
): boolean {
  if (docTypeOf(bytes) !== WEBM_DOC_TYPE) return false;
  const header = readHeader(bytes, 0, bytes.length);

  if (header === undefined) return false;
  const ends: number[] = [bytes.length];
  let at = header.end;

  while (at < bytes.length) {
    while (ends.length > 1 && at >= (ends.at(-1) ?? bytes.length)) ends.pop();
    const element = readHeader(bytes, at, ends.at(-1) ?? bytes.length);

    if (element === undefined || element.id === EBML_ID.CLUSTER) return false;

    if (found(element)) return true;

    if (WALKED.has(element.id)) {
      ends.push(element.end);
      at = element.body;
    } else {
      at = element.end;
    }
  }

  return false;
}

export function webmDimensions(bytes: Uint8Array): VideoDimensions | undefined {
  let width = 0;
  let height = 0;

  const sized = someWebmHeaderElement(bytes, (element) => {
    if (element.id === EBML_ID.PIXEL_WIDTH) width = readUint(bytes, element.body, element.end);

    if (element.id === EBML_ID.PIXEL_HEIGHT) height = readUint(bytes, element.body, element.end);

    return width > 0 && height > 0;
  });

  return sized ? { width, height } : undefined;
}

const MP4_BOX = {
  FTYP: "ftyp",
  MOOV: "moov",
  TRAK: "trak",
  TKHD: "tkhd",
  MDAT: "mdat",
  AVC1: "avc1",
  HDLR: "hdlr",
  MDIA: "mdia",
} as const;

const MP4_SOUND_HANDLER = "soun";

const MP4_VIDEO_HANDLER = "vide";

const HDLR_TYPE_AFTER = 4 + 4 + 4;

const HDLR_TYPE_IN_BODY = 4 + 4;

const MP4_HEADER_BYTES = { SHORT: 8, LONG: 16 } as const;

const MP4_LONG_SIZE = 1;

const MP4_SIZE_TO_END = 0;

const TKHD_BYTES = {
  VERSION_AND_FLAGS: 4,
  TIMES_TRACK_ID_AND_DURATION: { 0: 4 + 4 + 4 + 4 + 4, 1: 8 + 8 + 4 + 4 + 8 },
  RESERVED: 8,
  LAYER_GROUP_AND_VOLUME: 2 + 2 + 2 + 2,
  MATRIX: 9 * 4,
} as const;

function tkhdWidthAt(version: 0 | 1): number {
  return (
    TKHD_BYTES.VERSION_AND_FLAGS +
    TKHD_BYTES.TIMES_TRACK_ID_AND_DURATION[version] +
    TKHD_BYTES.RESERVED +
    TKHD_BYTES.LAYER_GROUP_AND_VOLUME +
    TKHD_BYTES.MATRIX
  );
}

function fourCc(bytes: Uint8Array, at: number): string {
  return String.fromCharCode(...bytes.subarray(at, at + 4));
}

interface Mp4BoxHeader {
  readonly type: string;
  readonly length: number;
  readonly size: number;
  readonly toEnd: boolean;
}

function mp4HeaderLength(view: DataView, at: number): number {
  return view.getUint32(at) === MP4_LONG_SIZE ? MP4_HEADER_BYTES.LONG : MP4_HEADER_BYTES.SHORT;
}

function readMp4BoxHeader(bytes: Uint8Array, at: number, to: number): Mp4BoxHeader | undefined {
  if (at + MP4_HEADER_BYTES.SHORT > to) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const length = mp4HeaderLength(view, at);

  if (at + length > to) return undefined;
  const short = view.getUint32(at);
  const toEnd = short === MP4_SIZE_TO_END;
  const sized = length === MP4_HEADER_BYTES.LONG ? Number(view.getBigUint64(at + 8)) : short;
  const size = toEnd ? Number.POSITIVE_INFINITY : sized;

  return size < length ? undefined : { type: fourCc(bytes, at + 4), length, size, toEnd };
}

interface Mp4Box {
  readonly type: string;
  readonly body: number;
  readonly end: number;
}

function mp4Boxes(bytes: Uint8Array, from: number, to: number): Mp4Box[] {
  const boxes: Mp4Box[] = [];
  let at = from;

  while (at < to) {
    const header = readMp4BoxHeader(bytes, at, to);

    if (header === undefined) break;
    const end = header.toEnd ? to : at + header.size;

    if (end > to) break;
    boxes.push({ type: header.type, body: at + header.length, end });
    at = end;
  }

  return boxes;
}

function holdsWord(bytes: Uint8Array, word: string, from: number, to: number): boolean {
  for (let at = from; at + word.length <= to; at += 1) {
    if (fourCc(bytes, at) === word) return true;
  }

  return false;
}

export function startsLikeMp4(head: Uint8Array): boolean {
  return head.length >= 8 && fourCc(head, 4) === MP4_BOX.FTYP;
}

export function streamableMp4(bytes: Uint8Array): boolean {
  if (bytes.length < 8 || fourCc(bytes, 4) !== MP4_BOX.FTYP) return false;

  for (const box of mp4Boxes(bytes, 0, bytes.length)) {
    if (box.type === MP4_BOX.MDAT) return false;

    if (box.type === MP4_BOX.MOOV) return holdsWord(bytes, MP4_BOX.AVC1, box.body, box.end);
  }

  return false;
}

export function mp4Dimensions(bytes: Uint8Array): VideoDimensions | undefined {
  if (!streamableMp4(bytes)) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const index = mp4Boxes(bytes, 0, bytes.length).find((box) => box.type === MP4_BOX.MOOV);

  if (index === undefined) return undefined;

  for (const track of mp4Boxes(bytes, index.body, index.end)) {
    if (track.type !== MP4_BOX.TRAK) continue;

    const header = mp4Boxes(bytes, track.body, track.end).find((box) => box.type === MP4_BOX.TKHD);

    const version = header === undefined ? undefined : bytes[header.body];

    if (header === undefined || (version !== 0 && version !== 1)) continue;
    const at = header.body + tkhdWidthAt(version);

    if (at + 8 > header.end) continue;
    const width = view.getUint32(at) >>> 16;
    const height = view.getUint32(at + 4) >>> 16;

    if (width > 0 && height > 0) return { width, height };
  }

  return undefined;
}

function mp4TrackHandlers(bytes: Uint8Array): readonly string[] {
  const index = mp4Boxes(bytes, 0, bytes.length).find((box) => box.type === MP4_BOX.MOOV);

  if (index === undefined) return [];

  return mp4Boxes(bytes, index.body, index.end)
    .filter((box) => box.type === MP4_BOX.TRAK)
    .flatMap((track) => mp4Boxes(bytes, track.body, track.end))
    .filter((box) => box.type === MP4_BOX.MDIA)
    .flatMap((media) => mp4Boxes(bytes, media.body, media.end))
    .filter((box) => box.type === MP4_BOX.HDLR && box.body + HDLR_TYPE_IN_BODY + 4 <= box.end)
    .map((handler) => fourCc(bytes, handler.body + HDLR_TYPE_IN_BODY));
}

export function mp4IsSoundOnly(bytes: Uint8Array): boolean {
  if (!startsLikeMp4(bytes)) return false;
  const handlers = mp4TrackHandlers(bytes);

  return handlers.includes(MP4_SOUND_HANDLER) && !handlers.includes(MP4_VIDEO_HANDLER);
}

function mp4IndexHoldsSound(bytes: Uint8Array): boolean {
  let at = 0;

  while (at < bytes.length) {
    const header = readMp4BoxHeader(bytes, at, bytes.length);

    if (header === undefined || header.type === MP4_BOX.MDAT) return false;

    if (header.type === MP4_BOX.MOOV) {
      const end = Math.min(bytes.length, at + header.size);

      for (let word = at + header.length; word + HDLR_TYPE_AFTER + 4 <= end; word += 1) {
        if (fourCc(bytes, word) !== MP4_BOX.HDLR) continue;

        if (fourCc(bytes, word + HDLR_TYPE_AFTER) === MP4_SOUND_HANDLER) return true;
      }

      return false;
    }

    at += header.size;
  }

  return false;
}

export function recordingHasSound(head: Uint8Array): boolean {
  if (startsLikeWebm(head)) {
    return someWebmHeaderElement(
      head,
      (element) =>
        element.id === EBML_ID.TRACK_TYPE &&
        readUint(head, element.body, element.end) === WEBM_AUDIO_TRACK,
    );
  }

  return startsLikeMp4(head) && mp4IndexHoldsSound(head);
}

const MP4_KEPT_BOXES: ReadonlySet<string> = new Set([MP4_BOX.FTYP, MP4_BOX.MOOV]);

interface OpenMp4Box {
  readonly header: Uint8Array;
  readonly kept: boolean;
  readonly toEnd: boolean;
  readonly parts: Uint8Array[];
  remaining: number;
}

interface MediaSkeleton {
  readonly take: (chunk: Uint8Array) => void;
  readonly recognized: () => boolean;
  readonly skeleton: () => Uint8Array;
}

export function joinedBytes(parts: readonly Uint8Array[]): Uint8Array {
  const bytes = new Uint8Array(parts.reduce((total, part) => total + part.byteLength, 0));
  let at = 0;

  for (const part of parts) {
    bytes.set(part, at);
    at += part.byteLength;
  }

  return bytes;
}

function emptyMp4Box(header: Uint8Array): Uint8Array {
  const box = new Uint8Array(MP4_HEADER_BYTES.SHORT);
  new DataView(box.buffer).setUint32(0, MP4_HEADER_BYTES.SHORT);
  box.set(header.subarray(4, 8), 4);

  return box;
}

function skeletonBoxOf(box: OpenMp4Box): Uint8Array {
  return box.kept ? joinedBytes([box.header, ...box.parts]) : emptyMp4Box(box.header);
}

function mp4BoxOf(header: Uint8Array): OpenMp4Box | undefined {
  const read = readMp4BoxHeader(header, 0, header.byteLength);

  if (read === undefined) return undefined;

  return {
    header,
    kept: MP4_KEPT_BOXES.has(read.type),
    toEnd: read.toEnd,
    parts: [],
    remaining: read.size - read.length,
  };
}

export function mp4Skeleton(): MediaSkeleton {
  const header = new Uint8Array(MP4_HEADER_BYTES.LONG);
  const boxes: Uint8Array[] = [];
  let heard = 0;
  let open: OpenMp4Box | undefined;
  let stopped = false;
  let first = true;

  const close = (box: OpenMp4Box) => {
    boxes.push(skeletonBoxOf(box));
    open = undefined;
    heard = 0;
  };

  const headerNeeded = () =>
    heard < MP4_HEADER_BYTES.SHORT
      ? MP4_HEADER_BYTES.SHORT
      : mp4HeaderLength(new DataView(header.buffer), 0);

  const openFromHeader = () => {
    const box = mp4BoxOf(header.slice(0, heard));

    if (box === undefined || (first && fourCc(box.header, 4) !== MP4_BOX.FTYP)) {
      stopped = true;

      return;
    }

    first = false;
    open = box;

    if (box.remaining === 0) close(box);
  };

  const take = (chunk: Uint8Array) => {
    let at = 0;

    while (!stopped && at < chunk.length) {
      if (open === undefined) {
        const needed = headerNeeded();
        const count = Math.min(needed - heard, chunk.length - at);
        header.set(chunk.subarray(at, at + count), heard);
        heard += count;
        at += count;

        if (heard === needed && headerNeeded() === needed) openFromHeader();
      } else {
        const count = Math.min(open.remaining, chunk.length - at);

        if (open.kept) open.parts.push(chunk.slice(at, at + count));
        open.remaining -= count;
        at += count;

        if (open.remaining === 0) close(open);
      }
    }
  };

  const skeleton = () =>
    joinedBytes(open?.toEnd === true ? [...boxes, skeletonBoxOf(open)] : boxes);

  return { take, recognized: () => !first, skeleton };
}

const EBML_HEADER_MAX_BYTES = 12;

const EBML_EMPTY_SIZE = 0x80;

const WEBM_KEPT: ReadonlySet<number> = new Set([EBML_ID.HEADER, EBML_ID.TRACKS]);

interface OpenEbmlElement {
  readonly header: Uint8Array;
  readonly kept: boolean;
  readonly parts: Uint8Array[];
  remaining: number;
}

function emptyEbmlElement(header: Uint8Array): Uint8Array {
  const id = readVint(header, 0, true);

  return joinedBytes([header.subarray(0, id?.length ?? 0), Uint8Array.of(EBML_EMPTY_SIZE)]);
}

export function webmSkeleton(): MediaSkeleton {
  const header = new Uint8Array(EBML_HEADER_MAX_BYTES);
  const elements: Uint8Array[] = [];
  let heard = 0;
  let open: OpenEbmlElement | undefined;
  let segmentLeft: number | undefined;
  let stopped = false;
  let first = true;

  const spent = (count: number) => {
    if (segmentLeft === undefined) return;
    segmentLeft -= count;

    if (segmentLeft <= 0) segmentLeft = undefined;
  };

  const close = (element: OpenEbmlElement) => {
    if (element.kept) elements.push(joinedBytes([element.header, ...element.parts]));
    open = undefined;
  };

  const openElement = (id: number, bytes: Uint8Array, size: number) => {
    const inSegment = segmentLeft !== undefined;
    const refused = (first && id !== EBML_ID.HEADER) || (inSegment && id === EBML_ID.CLUSTER);
    first = false;

    if (refused) {
      stopped = true;

      return;
    }

    if (!inSegment && id === EBML_ID.SEGMENT) {
      elements.push(bytes);
      segmentLeft = size > 0 ? size : undefined;

      return;
    }

    if (size === Number.POSITIVE_INFINITY) {
      stopped = true;

      return;
    }

    spent(bytes.length);
    const kept = WEBM_KEPT.has(id);

    if (!kept) elements.push(emptyEbmlElement(bytes));
    open = { header: bytes, kept, parts: [], remaining: size };

    if (size === 0) close(open);
  };

  const hear = (byte: number) => {
    header[heard] = byte;
    heard += 1;
    const parsed = readHeader(header.subarray(0, heard), 0, Number.POSITIVE_INFINITY);

    if (parsed === undefined) {
      if (heard === EBML_HEADER_MAX_BYTES) stopped = true;

      return;
    }

    heard = 0;
    openElement(parsed.id, header.slice(0, parsed.body), parsed.end - parsed.body);
  };

  const take = (chunk: Uint8Array) => {
    let at = 0;

    while (!stopped && at < chunk.length) {
      if (open === undefined) {
        hear(chunk[at] ?? 0);
        at += 1;
      } else {
        const count = Math.min(open.remaining, chunk.length - at);

        if (open.kept) open.parts.push(chunk.slice(at, at + count));
        open.remaining -= count;
        spent(count);
        at += count;

        if (open.remaining === 0) close(open);
      }
    }
  };

  const skeleton = () =>
    joinedBytes(open?.kept === true ? [...elements, open.header, ...open.parts] : elements);

  return { take, recognized: () => !first && elements.length > 0, skeleton };
}
