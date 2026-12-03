import { INBOX_IMAGE_TYPE, type InboxImageType } from "./inbox-wire.js";

export const SIGNATURE_BYTES = 12;

/** Every picture type any reader of bytes here tells apart; the wire's own three are `INBOX_IMAGE_TYPE`. */
export const PICTURE_TYPE = {
  ...INBOX_IMAGE_TYPE,
  GIF: "image/gif",
  ICO: "image/x-icon",
} as const;

export type PictureType = (typeof PICTURE_TYPE)[keyof typeof PICTURE_TYPE];

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff] as const;
const GIF_SIGNATURE = [0x47, 0x49, 0x46, 0x38] as const;
const ICO_SIGNATURE = [0x00, 0x00, 0x01, 0x00] as const;
const RIFF = [0x52, 0x49, 0x46, 0x46] as const;
const WEBP = [0x57, 0x45, 0x42, 0x50] as const;

function startsWith(bytes: Uint8Array, signature: readonly number[], at = 0): boolean {
  return signature.every((byte, index) => bytes[at + index] === byte);
}

const INBOX_IMAGE_TYPES: ReadonlySet<string> = new Set(Object.values(INBOX_IMAGE_TYPE));

function isInboxImageType(type: PictureType): type is InboxImageType {
  return INBOX_IMAGE_TYPES.has(type);
}

/** The one reading of a picture's opening bytes, every signature checked whole. */
export function sniffPictureType(bytes: Uint8Array): PictureType | undefined {
  if (startsWith(bytes, PNG_SIGNATURE)) return PICTURE_TYPE.PNG;

  if (startsWith(bytes, JPEG_SIGNATURE)) return PICTURE_TYPE.JPEG;

  if (startsWith(bytes, GIF_SIGNATURE)) return PICTURE_TYPE.GIF;

  if (startsWith(bytes, RIFF) && startsWith(bytes, WEBP, 8)) return PICTURE_TYPE.WEBP;

  if (startsWith(bytes, ICO_SIGNATURE)) return PICTURE_TYPE.ICO;

  return undefined;
}

/** The picture's type where it is one the wire carries (`INBOX_IMAGE_TYPE`), so a GIF or an icon is none here. */
export function sniffImageType(bytes: Uint8Array): InboxImageType | undefined {
  const type = sniffPictureType(bytes);

  return type !== undefined && isInboxImageType(type) ? type : undefined;
}

export interface ImageDimensions {
  readonly width: number;
  readonly height: number;
}

const IHDR = [0x49, 0x48, 0x44, 0x52] as const;
const VP8_LOSSY = [0x56, 0x50, 0x38, 0x20] as const;
const VP8_LOSSLESS = [0x56, 0x50, 0x38, 0x4c] as const;
const VP8_EXTENDED = [0x56, 0x50, 0x38, 0x58] as const;
const VP8_START_CODE = [0x9d, 0x01, 0x2a] as const;

function bigEndian16(bytes: Uint8Array, at: number): number {
  return ((bytes[at] ?? 0) << 8) | (bytes[at + 1] ?? 0);
}

function littleEndian16(bytes: Uint8Array, at: number): number {
  return (bytes[at] ?? 0) | ((bytes[at + 1] ?? 0) << 8);
}

function littleEndian24(bytes: Uint8Array, at: number): number {
  return littleEndian16(bytes, at) | ((bytes[at + 2] ?? 0) << 16);
}

function pngDimensions(bytes: Uint8Array): ImageDimensions | undefined {
  if (bytes.length < 24 || !startsWith(bytes, IHDR, 12)) return undefined;
  const width = (bytes[16] ?? 0) * 2 ** 24 + ((bytes[17] ?? 0) << 16) + bigEndian16(bytes, 18);
  const height = (bytes[20] ?? 0) * 2 ** 24 + ((bytes[21] ?? 0) << 16) + bigEndian16(bytes, 22);

  return { width, height };
}

function isFrameMarker(marker: number): boolean {
  return marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
}

const APP1 = 0xe1;
const EXIF_HEADER = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00] as const;

const TIFF_LITTLE_ENDIAN = [0x49, 0x49] as const;
const TIFF_BIG_ENDIAN = [0x4d, 0x4d] as const;

const ORIENTATION_TAG = 0x0112;
const IFD_ENTRY_BYTES = 12;

const QUARTER_TURNS: ReadonlySet<number> = new Set([5, 6, 7, 8]);

function exifOrientation(bytes: Uint8Array, tiff: number, end: number): number | undefined {
  const little = startsWith(bytes, TIFF_LITTLE_ENDIAN, tiff);

  if (!little && !startsWith(bytes, TIFF_BIG_ENDIAN, tiff)) return undefined;
  const read16 = (at: number) => (little ? littleEndian16(bytes, at) : bigEndian16(bytes, at));

  const read32 = (at: number) =>
    little ? read16(at) + read16(at + 2) * 2 ** 16 : read16(at) * 2 ** 16 + read16(at + 2);

  const ifd = tiff + read32(tiff + 4);

  if (ifd + 2 > end) return undefined;
  const entries = read16(ifd);

  for (let index = 0; index < entries; index += 1) {
    const entry = ifd + 2 + index * IFD_ENTRY_BYTES;

    if (entry + IFD_ENTRY_BYTES > end) return undefined;

    if (read16(entry) === ORIENTATION_TAG) return read16(entry + 8);
  }

  return undefined;
}

function jpegDimensions(bytes: Uint8Array): ImageDimensions | undefined {
  let at = 2;
  let orientation: number | undefined;

  while (at + 9 < bytes.length) {
    if (bytes[at] !== 0xff) return undefined;
    const marker = bytes[at + 1] ?? 0;

    if (marker === 0xff) {
      at += 1;
      continue;
    }

    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
      at += 2;
      continue;
    }

    if (isFrameMarker(marker)) {
      const width = bigEndian16(bytes, at + 7);
      const height = bigEndian16(bytes, at + 5);

      return orientation !== undefined && QUARTER_TURNS.has(orientation)
        ? { width: height, height: width }
        : { width, height };
    }

    const next = at + 2 + bigEndian16(bytes, at + 2);

    if (marker === APP1 && orientation === undefined && startsWith(bytes, EXIF_HEADER, at + 4)) {
      orientation = exifOrientation(bytes, at + 4 + EXIF_HEADER.length, next);
    }

    at = next;
  }

  return undefined;
}

function webpDimensions(bytes: Uint8Array): ImageDimensions | undefined {
  if (bytes.length < 30) return undefined;

  if (startsWith(bytes, VP8_LOSSY, 12) && startsWith(bytes, VP8_START_CODE, 23)) {
    return {
      width: littleEndian16(bytes, 26) & 0x3fff,
      height: littleEndian16(bytes, 28) & 0x3fff,
    };
  }

  if (startsWith(bytes, VP8_LOSSLESS, 12) && bytes[20] === 0x2f) {
    const bits = littleEndian16(bytes, 21) + littleEndian16(bytes, 23) * 2 ** 16;

    return { width: (bits % 2 ** 14) + 1, height: (Math.floor(bits / 2 ** 14) % 2 ** 14) + 1 };
  }

  if (startsWith(bytes, VP8_EXTENDED, 12)) {
    return { width: littleEndian24(bytes, 24) + 1, height: littleEndian24(bytes, 27) + 1 };
  }

  return undefined;
}

const SIZE_HEAD_CHARS = 128 * 1024;

const DIMENSIONS_OF = {
  [INBOX_IMAGE_TYPE.PNG]: pngDimensions,
  [INBOX_IMAGE_TYPE.JPEG]: jpegDimensions,
  [INBOX_IMAGE_TYPE.WEBP]: webpDimensions,
} as const satisfies Record<InboxImageType, (bytes: Uint8Array) => ImageDimensions | undefined>;

export function imageDimensions(
  bytes: Uint8Array,
  type: InboxImageType,
): ImageDimensions | undefined {
  const dimensions = DIMENSIONS_OF[type](bytes);

  if (dimensions === undefined || dimensions.width === 0 || dimensions.height === 0)
    return undefined;

  return dimensions;
}

export function base64PictureSize(base64: string): ImageDimensions | undefined {
  const head = Uint8Array.from(atob(base64.slice(0, SIZE_HEAD_CHARS)), (char) =>
    char.charCodeAt(0),
  );

  const type = sniffImageType(head);

  return type === undefined ? undefined : imageDimensions(head, type);
}
