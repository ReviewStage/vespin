/**
 * video-signature.ts -- what a video's first bytes say it is: a WebM, an MP4 every player streams, or neither, the size in pixels its video track states, and whether it carries sound.
 *
 * An agent records what it did in its sandbox as a WebM, the one format the
 * encoder already in its sandbox writes (Playwright's `recordVideo`, or the
 * browser's screencast piped through that encoder), and shows it as it
 * shows a picture (`coder-host/show-media.ts`). A recording of an app on the
 * developer's Mac is an H.264 MP4 instead, the one format macOS writes
 * natively, which every player the app has plays as it is, iOS's among them,
 * so it is kept as it came, with no copy. As with a picture, the
 * file's name says nothing of what it holds and the type is what it is
 * served under, so the bytes are sniffed: an EBML header opens every
 * Matroska file, and its doctype says which is a WebM. The size is read off
 * the first video track's entry, which stands before the first cluster of
 * frames, so a reader can hold the video's place before its bytes arrive.
 * Whether it carries sound is read off the same header
 * (`recordingHasSound`): a screen recording has none, but a clip an agent
 * made to be heard, drawn as a waveform, does.
 *
 * EBML, in short: every element is an ID and a size, each a variable-length
 * integer whose leading zero bits say how many more bytes it takes; a size
 * of all ones is unknown, as a muxer writing a live stream leaves the
 * segment's, and such an element runs to the end of its parent.
 */

import { Schema } from "effect";

/** The media type a WebM is kept and served under. */
export const WEBM_TYPE = "video/webm";

/** The media type a recording's MP4 copy is served under. */
export const MP4_TYPE = "video/mp4";

/**
 * The video a reader plays, as it asks an attachment read for one
 * (`Accept`): a WebM, as the web and the desktop play, or an MP4, as
 * iOS's player plays, which a recording kept with an MP4 copy is answered
 * as and one kept without it answers its WebM.
 */
export const PLAYABLE_VIDEO_TYPE = { WEBM: WEBM_TYPE, MP4: MP4_TYPE } as const;

export type PlayableVideoType = (typeof PLAYABLE_VIDEO_TYPE)[keyof typeof PLAYABLE_VIDEO_TYPE];

/** A playable video type as a request or an act carries it. */
export const playableVideoTypeSchema = Schema.Literals(Object.values(PLAYABLE_VIDEO_TYPE));

/**
 * The bound on a recording's MP4 copy, which the service keeps beside its
 * WebM for a player that plays no WebM (iOS's AVPlayer): the most bytes a
 * function answers whole, as the WebM's own bound is, so the read serves
 * either. It is counted in no owner's bound, which count the WebM alone.
 */
/** The most bytes one video or sound clip may hold, decoded: the one bound the inbox, a transcript, and the phone copy keep it under. */
export const MAX_VIDEO_BYTES = 4_000_000;

export const PHONE_VIDEO_BOUNDS = {
  MAX_BYTES: MAX_VIDEO_BYTES,
} as const;

/** The four bytes every EBML file opens with: the EBML header's ID. */
const EBML_MAGIC = [0x1a, 0x45, 0xdf, 0xa3] as const;

/** The IDs read on the way to the size: the containers walked into, and the elements read. */
const EBML_ID = {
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

/** The doctype a WebM's header names. */
const WEBM_DOC_TYPE = "webm";

/** The track type a Matroska track entry names a sound track by. */
const WEBM_AUDIO_TRACK = 2;

/** The containers walked into on the way from the segment to a video track's size. */
const WALKED: ReadonlySet<number> = new Set([
  EBML_ID.SEGMENT,
  EBML_ID.TRACKS,
  EBML_ID.TRACK_ENTRY,
  EBML_ID.VIDEO,
]);

/** One variable-length integer: its value, and how many bytes it took; an all-ones size reads as unknown. */
interface Vint {
  readonly value: number;
  readonly length: number;
  readonly unknown: boolean;
}

/**
 * The variable-length integer at `at`: an ID keeps its length marker, a
 * size drops it. Nothing where it runs past the bytes or is longer than
 * eight bytes.
 */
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

/** One element's header: its ID, where its body starts, and where it ends, the bytes' end for an unknown size. */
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

/** An unsigned integer element's value, big-endian over its body. */
function readUint(bytes: Uint8Array, from: number, to: number): number {
  let value = 0;

  for (let at = from; at < to; at += 1) value = value * 256 + (bytes[at] ?? 0);

  return value;
}

/** Whether the bytes open with an EBML header, as every WebM does; enough to sniff a stream's first chunk by, which `webmDimensions` then holds to the doctype. */
export function startsLikeWebm(bytes: Uint8Array): boolean {
  return EBML_MAGIC.every((byte, index) => bytes[index] === byte);
}

/** The doctype the EBML header at the start names, or nothing where there is none. */
function docTypeOf(bytes: Uint8Array): string | undefined {
  if (!startsLikeWebm(bytes)) return undefined;
  const header = readHeader(bytes, 0, bytes.length);

  if (header === undefined) return undefined;

  for (let at = header.body; at < header.end; ) {
    const child = readHeader(bytes, at, header.end);

    if (child === undefined) return undefined;

    if (child.id === EBML_ID.DOC_TYPE) {
      // A string element may be padded with zero bytes, which are no part of it.
      let end = child.end;

      while (end > child.body && bytes[end - 1] === 0) end -= 1;

      return String.fromCharCode(...bytes.subarray(child.body, end));
    }

    at = child.end;
  }

  return undefined;
}

/** A video's size in pixels, as its first video track states it. */
export interface VideoDimensions {
  readonly width: number;
  readonly height: number;
}

/**
 * Whether `found` answers for any element of a WebM's header, walked from
 * its segment into its tracks and their entries up to its first cluster;
 * never for bytes that are no WebM.
 */
function someWebmHeaderElement(
  bytes: Uint8Array,
  found: (element: ElementHeader) => boolean,
): boolean {
  if (docTypeOf(bytes) !== WEBM_DOC_TYPE) return false;
  const header = readHeader(bytes, 0, bytes.length);

  if (header === undefined) return false;
  // A stack of where each container walked into ends, so its siblings are read after it.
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

/**
 * The size a WebM's first video track states; nothing where the bytes are
 * no WebM, or no video track's size stands before its first cluster.
 */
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

/** The four-character types of the MP4 boxes read: the file type, the movie's index, a track and its header, its media, and an H.264 sample entry. */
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

/** The media handler an MP4 track's `hdlr` names a sound track by. */
const MP4_SOUND_HANDLER = "soun";

/** The media handler an MP4 track's `hdlr` names a video track by. */
const MP4_VIDEO_HANDLER = "vide";

/** Where a handler box's type stands past its own type: its version and flags, then four bytes the format leaves zero. */
const HDLR_TYPE_AFTER = 4 + 4 + 4;

/** Where a handler box's type stands in its body: past its version and flags, and four bytes the format leaves zero. */
const HDLR_TYPE_IN_BODY = 4 + 4;

/**
 * Where a track header's width stands past its version byte and flags: its
 * times, track id, and duration (20 bytes in version 0, 32 in version 1),
 * then 52 bytes of layer, group, volume, and matrix; its height follows it.
 * Each is 16.16 fixed point.
 */
const TKHD_WIDTH_AT = { 0: 4 + 20 + 52, 1: 4 + 32 + 52 } as const;

/** The ASCII of the four bytes at `at`. */
function fourCc(bytes: Uint8Array, at: number): string {
  return String.fromCharCode(...bytes.subarray(at, at + 4));
}

/** One MP4 box: its type, where its body starts, and where it ends. */
interface Mp4Box {
  readonly type: string;
  readonly body: number;
  readonly end: number;
}

/**
 * The boxes between `from` and `to`, in order, stopping at one whose size
 * runs past `to`. Each is a 32-bit big-endian size and a type; a size of 1
 * is a 64-bit size after the type, and a size of 0 runs to `to`.
 */
function mp4Boxes(view: DataView, bytes: Uint8Array, from: number, to: number): Mp4Box[] {
  const boxes: Mp4Box[] = [];
  let at = from;

  while (at + 8 <= to) {
    const short = view.getUint32(at);
    const long = short === 1 && at + 16 <= to;
    const size = long ? Number(view.getBigUint64(at + 8)) : short === 0 ? to - at : short;

    if (size < 8 || at + size > to) break;
    boxes.push({ type: fourCc(bytes, at + 4), body: at + (long ? 16 : 8), end: at + size });
    at += size;
  }

  return boxes;
}

/** Whether the bytes hold the ASCII of `word` anywhere between `from` and `to`. */
function holdsWord(bytes: Uint8Array, word: string, from: number, to: number): boolean {
  for (let at = from; at + word.length <= to; at += 1) {
    if (fourCc(bytes, at) === word) return true;
  }

  return false;
}

/** Whether the bytes open with an MP4's file type box; enough to sniff a stream's first chunk by, which `mp4Dimensions` then holds to an MP4 every player streams. */
export function startsLikeMp4(head: Uint8Array): boolean {
  return head.length >= 8 && fourCc(head, 4) === MP4_BOX.FTYP;
}

/**
 * Whether the bytes are an MP4 iOS's player streams as it arrives: an
 * `ftyp` box first, the movie's index (`moov`) before its media
 * (`mdat`), as ffmpeg's `+faststart` moves it, and an H.264 track in the
 * index. Each top-level box is a 32-bit big-endian size and a type; a size
 * of 1 is a 64-bit size after the type, and a size of 0 runs to the end.
 */
export function streamableMp4(bytes: Uint8Array): boolean {
  if (bytes.length < 8 || fourCc(bytes, 4) !== MP4_BOX.FTYP) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  for (const box of mp4Boxes(view, bytes, 0, bytes.length)) {
    if (box.type === MP4_BOX.MDAT) return false;

    if (box.type === MP4_BOX.MOOV) return holdsWord(bytes, MP4_BOX.AVC1, box.body, box.end);
  }

  return false;
}

/**
 * The size an MP4's first track that states one is shown at, read off its
 * track header (`tkhd`); nothing where the bytes are no MP4 a player streams
 * as it arrives (`streamableMp4`), or no track states a size, as an audio
 * track's states none.
 */
export function mp4Dimensions(bytes: Uint8Array): VideoDimensions | undefined {
  if (!streamableMp4(bytes)) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const index = mp4Boxes(view, bytes, 0, bytes.length).find((box) => box.type === MP4_BOX.MOOV);

  if (index === undefined) return undefined;

  for (const track of mp4Boxes(view, bytes, index.body, index.end)) {
    if (track.type !== MP4_BOX.TRAK) continue;

    const header = mp4Boxes(view, bytes, track.body, track.end).find(
      (box) => box.type === MP4_BOX.TKHD,
    );

    const version = header === undefined ? undefined : bytes[header.body];

    if (header === undefined || (version !== 0 && version !== 1)) continue;
    const at = header.body + TKHD_WIDTH_AT[version];

    if (at + 8 > header.end) continue;
    const width = view.getUint32(at) >>> 16;
    const height = view.getUint32(at + 4) >>> 16;

    if (width > 0 && height > 0) return { width, height };
  }

  return undefined;
}

/**
 * The media handler each track of an MP4's index (`moov`) names, wherever
 * the index stands among the file's top-level boxes: a track's media
 * (`mdia`) holds its handler (`hdlr`), whose type follows its version,
 * flags, and four bytes the format leaves zero (`HDLR_TYPE_IN_BODY`). Nothing where the bytes
 * hold no index.
 */
function mp4TrackHandlers(bytes: Uint8Array): readonly string[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const index = mp4Boxes(view, bytes, 0, bytes.length).find((box) => box.type === MP4_BOX.MOOV);

  if (index === undefined) return [];

  return mp4Boxes(view, bytes, index.body, index.end)
    .filter((box) => box.type === MP4_BOX.TRAK)
    .flatMap((track) => mp4Boxes(view, bytes, track.body, track.end))
    .filter((box) => box.type === MP4_BOX.MDIA)
    .flatMap((media) => mp4Boxes(view, bytes, media.body, media.end))
    .filter((box) => box.type === MP4_BOX.HDLR && box.body + HDLR_TYPE_IN_BODY + 4 <= box.end)
    .map((handler) => fourCc(bytes, handler.body + HDLR_TYPE_IN_BODY));
}

/**
 * Whether a whole MP4 is a sound clip, an M4A: its index, wherever it
 * stands, names a sound track and no video track. A file that also holds a
 * video is no clip, whether or not it is a video a player streams.
 */
export function mp4IsSoundOnly(bytes: Uint8Array): boolean {
  if (!startsLikeMp4(bytes)) return false;
  const handlers = mp4TrackHandlers(bytes);

  return handlers.includes(MP4_SOUND_HANDLER) && !handlers.includes(MP4_VIDEO_HANDLER);
}

/**
 * Whether an MP4's index (`moov`), standing before its media, names a track
 * whose handler is sound, read through as much of the index as the bytes
 * hold, so a head of the file is enough; never where its media comes first.
 */
function mp4IndexHoldsSound(bytes: Uint8Array): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  for (let at = 0; at + 8 <= bytes.length; ) {
    const short = view.getUint32(at);
    const long = short === 1 && at + 16 <= bytes.length;
    const size = long ? Number(view.getBigUint64(at + 8)) : short;
    const type = fourCc(bytes, at + 4);

    if (type === MP4_BOX.MDAT || size < 8) return false;

    if (type === MP4_BOX.MOOV) {
      const end = Math.min(bytes.length, at + size);

      for (let word = at + 8; word + HDLR_TYPE_AFTER + 4 <= end; word += 1) {
        if (fourCc(bytes, word) !== MP4_BOX.HDLR) continue;

        if (fourCc(bytes, word + HDLR_TYPE_AFTER) === MP4_SOUND_HANDLER) return true;
      }

      return false;
    }

    at += size;
  }

  return false;
}

/**
 * Whether a recording carries a sound track, as its header states: a WebM
 * track entry of the audio type before its first cluster, or a track of an
 * MP4's index whose handler is sound. Only the header is read, so the head
 * of a file is enough where its index stands first, as a recording kept
 * does; anything else carries none.
 */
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
