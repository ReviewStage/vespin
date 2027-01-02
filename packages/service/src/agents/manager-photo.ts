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
const WEBP = { quality: 95, smartSubsample: true } as const;

const FTYP = "ftyp";

export class ManagerPhotoRefused extends Data.TaggedError("ManagerPhotoRefused")<{
  readonly refusal: ManagerPhotoRefusal;
}> {}

export interface ManagerPhoto {
  readonly width: number;
  readonly height: number;
  readonly bytes: Uint8Array;
}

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
): Promise<ManagerPhoto> {
  const width = Math.min(size.width, size.height * WIDEST_RATIO);
  const height = Math.min(size.height, size.width * WIDEST_RATIO);
  const scale = Math.min(1, LONGEST_SIDE / Math.max(width, height));

  const { data, info } = await sharp(bytes, { limitInputPixels: MANAGER_PHOTO_BOUNDS.MAX_PIXELS })
    .autoOrient()
    .resize({
      width: Math.round(width * scale),
      height: Math.round(height * scale),
      fit: "cover",
    })
    .flatten({ background: TRANSPARENT_FILL })
    .toColourspace("srgb")
    .removeAlpha()
    .webp(WEBP)
    .toBuffer({ resolveWithObject: true });

  return { bytes: new Uint8Array(data), width: info.width, height: info.height };
}

export const normalizedManagerPhoto = /* @__PURE__ */ Effect.fn("web/normalizedManagerPhoto")(
  function* (bytes: Uint8Array): Effect.fn.Return<ManagerPhoto, ManagerPhotoRefused> {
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

    return yield* Effect.tryPromise({ try: () => normalized(bytes, size), catch: unreadable });
  },
);
