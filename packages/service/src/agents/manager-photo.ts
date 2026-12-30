import { sniffPictureType } from "@repo/features/image-signature";
import {
  MANAGER_PHOTO_BOUNDS,
  MANAGER_PHOTO_REFUSAL,
  type ManagerPhotoRefusal,
  managerPhotoTypeSchema,
} from "@repo/wire/agents";
import { Data, Effect, Schema } from "effect";
import sharp from "sharp";

const LONGEST_SIDE = 2048;
const WIDEST_RATIO = 2;
const TRANSPARENT_FILL = "#808080";
const NOISE_FLOOR = 0.004;
const WEBP = { quality: 95, smartSubsample: true } as const;

const CHANNELS = 3;
const TONES = 1024;

const FTYP = "ftyp";

const TONE_SPREAD = { LOW: 0.005, HIGH: 0.995, NARROWEST: 0.3 } as const;
const MIDDLE = { MIN_GAMMA: 0.5, MAX_GAMMA: 1.8 } as const;

const DETAIL = {
  SIDE: 512,
  SIGMA: 4,
  BUSY_FROM: 0.03,
  BUSY_SPAN: 0.05,
  WORDS_FROM: 0.08,
  WORDS_SPAN: 0.02,
};

const BLUR = { LEAST: 1, BUSY: 3, WORDS: 20 } as const;

export const PHOTO_MODE = { DARK: "dark", LIGHT: "light" } as const;

export type PhotoMode = (typeof PHOTO_MODE)[keyof typeof PHOTO_MODE];

interface Look {
  readonly fromLuminance: number;
  readonly toLuminance: number;
  readonly middleTone: number;
  readonly brightestChannel: number;
  readonly darkestChannel: number;
}

const LOOKS: Readonly<Record<PhotoMode, Look>> = {
  [PHOTO_MODE.DARK]: {
    fromLuminance: 0.005,
    toLuminance: 0.035,
    middleTone: 0.65,
    brightestChannel: 0.2,
    darkestChannel: 0,
  },
  [PHOTO_MODE.LIGHT]: {
    fromLuminance: 0.58,
    toLuminance: 0.97,
    middleTone: 0.5,
    brightestChannel: 1,
    darkestChannel: 0.22,
  },
};

export class ManagerPhotoRefused extends Data.TaggedError("ManagerPhotoRefused")<{
  readonly refusal: ManagerPhotoRefusal;
}> {}

export interface ManagerPhoto {
  readonly width: number;
  readonly height: number;
  readonly dark: Uint8Array;
  readonly light: Uint8Array;
}

interface Pixels {
  readonly data: Buffer;
  readonly info: { readonly width: number; readonly height: number };
}

const linearOf = (value: number) =>
  value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;

const encodedOf = (light: number) =>
  light <= 0.0031308 ? 12.92 * light : 1.055 * light ** (1 / 2.4) - 0.055;

const LINEAR = Float64Array.from({ length: 256 }, (_, value) => linearOf(value / 255));

const ENCODED = Uint8Array.from({ length: 4 * TONES + 1 }, (_, step) =>
  Math.round(encodedOf((step / (4 * TONES)) ** 2) * 255),
);

const byteOf = (light: number) =>
  ENCODED[Math.round(Math.sqrt(Math.min(1, Math.max(0, light))) * 4 * TONES)] ?? 0;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

function luminanceAt(data: Uint8Array, at: number): number {
  return (
    0.2126 * (LINEAR[data[at] ?? 0] ?? 0) +
    0.7152 * (LINEAR[data[at + 1] ?? 0] ?? 0) +
    0.0722 * (LINEAR[data[at + 2] ?? 0] ?? 0)
  );
}

const toneAt = (data: Uint8Array, at: number) => encodedOf(luminanceAt(data, at));

const rawOf = ({ info }: Pixels) => ({
  raw: { width: info.width, height: info.height, channels: CHANNELS } as const,
});

const refused = (refusal: ManagerPhotoRefusal) => new ManagerPhotoRefused({ refusal });

const isPhotoType = Schema.is(managerPhotoTypeSchema);

function managerPhotoRefusalOf(bytes: Uint8Array): ManagerPhotoRefusal | undefined {
  if (Buffer.from(bytes.subarray(4, 8)).toString("latin1") === FTYP) {
    return MANAGER_PHOTO_REFUSAL.HEIC;
  }

  return isPhotoType(sniffPictureType(bytes)) ? undefined : MANAGER_PHOTO_REFUSAL.TYPE;
}

async function drawnSize(bytes: Uint8Array): Promise<{ width: number; height: number }> {
  const read = await sharp(bytes, { limitInputPixels: false }).metadata();

  return read.autoOrient;
}

async function normalized(
  bytes: Uint8Array,
  size: { readonly width: number; readonly height: number },
): Promise<Pixels> {
  const width = Math.min(size.width, size.height * WIDEST_RATIO);
  const height = Math.min(size.height, size.width * WIDEST_RATIO);
  const scale = Math.min(1, LONGEST_SIDE / Math.max(width, height));

  return sharp(bytes, { limitInputPixels: MANAGER_PHOTO_BOUNDS.MAX_PIXELS })
    .autoOrient()
    .resize({
      width: Math.round(width * scale),
      height: Math.round(height * scale),
      fit: "cover",
    })
    .flatten({ background: TRANSPARENT_FILL })
    .toColourspace("srgb")
    .removeAlpha()
    .raw({ depth: "uchar" })
    .toBuffer({ resolveWithObject: true });
}

async function softened(photo: Pixels): Promise<Buffer> {
  const small: Pixels = await sharp(photo.data, rawOf(photo))
    .resize({ width: DETAIL.SIDE, height: DETAIL.SIDE, fit: "inside" })
    .raw()
    .toBuffer({ resolveWithObject: true });

  const smooth = await sharp(small.data, rawOf(small)).blur(DETAIL.SIGMA).raw().toBuffer();
  let moved = 0;

  for (let at = 0; at < smooth.length; at += CHANNELS) {
    moved += Math.abs(toneAt(small.data, at) - toneAt(smooth, at));
  }

  const detail = moved / (smooth.length / CHANNELS);

  const sigma =
    BLUR.LEAST +
    BLUR.BUSY * clamp((detail - DETAIL.BUSY_FROM) / DETAIL.BUSY_SPAN, 0, 1) +
    BLUR.WORDS * clamp((detail - DETAIL.WORDS_FROM) / DETAIL.WORDS_SPAN, 0, 1);

  const scaled = (sigma * Math.max(photo.info.width, photo.info.height)) / LONGEST_SIDE;

  return sharp(photo.data, rawOf(photo)).blur(Math.max(0.3, scaled)).raw().toBuffer();
}

function fittedTones(data: Uint8Array): (middle: number) => Float64Array {
  const counts = new Uint32Array(TONES);

  for (let at = 0; at < data.length; at += CHANNELS) {
    const tone = Math.round(toneAt(data, at) * (TONES - 1));
    counts[tone] = (counts[tone] ?? 0) + 1;
  }

  const toneOf = (share: number) => {
    let left = (share * data.length) / CHANNELS;

    const tone = counts.findIndex((count) => {
      left -= count;

      return left <= 0;
    });

    return tone / (TONES - 1);
  };

  const middle = toneOf(0.5);
  let low = toneOf(TONE_SPREAD.LOW);
  let high = toneOf(TONE_SPREAD.HIGH);

  if (high - low < TONE_SPREAD.NARROWEST) {
    low = middle - TONE_SPREAD.NARROWEST / 2;
    high = middle + TONE_SPREAD.NARROWEST / 2;
  }

  const placed = clamp((middle - low) / (high - low), 0.02, 0.98);

  return (wanted) => {
    const gamma = clamp(Math.log(wanted) / Math.log(placed), MIDDLE.MIN_GAMMA, MIDDLE.MAX_GAMMA);

    return Float64Array.from(
      { length: TONES },
      (_, tone) => clamp((tone / (TONES - 1) - low) / (high - low), 0, 1) ** gamma,
    );
  };
}

function toned(data: Uint8Array, fitted: Float64Array, look: Look): Buffer {
  const from = encodedOf(look.fromLuminance);
  const to = encodedOf(look.toLuminance);
  const luminance = fitted.map((share) => linearOf(from + (to - from) * share));
  const drawn = Buffer.allocUnsafe(data.length);

  for (let at = 0; at < data.length; at += CHANNELS) {
    const had = luminanceAt(data, at);
    const wanted = luminance[Math.round(encodedOf(had) * (TONES - 1))] ?? look.fromLuminance;
    const scale = wanted / Math.max(had, NOISE_FLOOR);
    const red = (LINEAR[data[at] ?? 0] ?? 0) * scale;
    const green = (LINEAR[data[at + 1] ?? 0] ?? 0) * scale;
    const blue = (LINEAR[data[at + 2] ?? 0] ?? 0) * scale;
    const gray = had * scale;
    const most = Math.max(red, green, blue) - gray;
    const least = gray - Math.min(red, green, blue);

    const color = Math.min(
      1,
      most > 0 ? (look.brightestChannel - wanted) / most : 1,
      least > 0 ? (wanted - look.darkestChannel) / least : 1,
    );

    drawn[at] = byteOf(wanted + (red - gray) * color);
    drawn[at + 1] = byteOf(wanted + (green - gray) * color);
    drawn[at + 2] = byteOf(wanted + (blue - gray) * color);
  }

  return drawn;
}

async function treated(bytes: Uint8Array, size: { width: number; height: number }) {
  const photo = await normalized(bytes, size);
  const soft = await softened(photo);
  const fitted = fittedTones(soft);

  const drawnIn = async (mode: PhotoMode) =>
    new Uint8Array(
      await sharp(toned(soft, fitted(LOOKS[mode].middleTone), LOOKS[mode]), rawOf(photo))
        .webp(WEBP)
        .toBuffer(),
    );

  return {
    width: photo.info.width,
    height: photo.info.height,
    dark: await drawnIn(PHOTO_MODE.DARK),
    light: await drawnIn(PHOTO_MODE.LIGHT),
  };
}

export const treatedManagerPhoto = /* @__PURE__ */ Effect.fn("web/treatedManagerPhoto")(function* (
  bytes: Uint8Array,
): Effect.fn.Return<ManagerPhoto, ManagerPhotoRefused> {
  if (bytes.byteLength > MANAGER_PHOTO_BOUNDS.MAX_BYTES) {
    return yield* refused(MANAGER_PHOTO_REFUSAL.BYTES);
  }

  const refusal = managerPhotoRefusalOf(bytes);

  if (refusal !== undefined) return yield* refused(refusal);
  const unreadable = () => refused(MANAGER_PHOTO_REFUSAL.UNREADABLE);
  const size = yield* Effect.tryPromise({ try: () => drawnSize(bytes), catch: unreadable });

  if (size.width * size.height > MANAGER_PHOTO_BOUNDS.MAX_PIXELS) {
    return yield* refused(MANAGER_PHOTO_REFUSAL.PIXELS);
  }

  if (Math.min(size.width, size.height) < MANAGER_PHOTO_BOUNDS.MIN_SIDE) {
    return yield* refused(MANAGER_PHOTO_REFUSAL.SMALL);
  }

  return yield* Effect.tryPromise({ try: () => treated(bytes, size), catch: unreadable });
});
