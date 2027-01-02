import { Schema as EffectSchema } from "effect";
import { PICTURE_TYPE } from "../media/image-signature.js";
import { managerPhotoBackgroundSchema } from "./manager-background.js";

export const MANAGER_PHOTO_BOUNDS = {
  MAX_BYTES: 20_000_000,
  MAX_PIXELS: 50_000_000,
  MIN_SIDE: 480,
} as const;

export const managerPhotoTypeSchema = EffectSchema.Literals([
  PICTURE_TYPE.JPEG,
  PICTURE_TYPE.PNG,
  PICTURE_TYPE.WEBP,
  PICTURE_TYPE.GIF,
]);

export const MANAGER_PHOTO_REFUSAL = {
  HEIC: "heic",
  TYPE: "type",
  BYTES: "bytes",
  PIXELS: "pixels",
  SMALL: "small",
  UNREADABLE: "unreadable",
} as const;

export type ManagerPhotoRefusal =
  (typeof MANAGER_PHOTO_REFUSAL)[keyof typeof MANAGER_PHOTO_REFUSAL];

export const MANAGER_PHOTO_REFUSAL_WORDS: Readonly<Record<ManagerPhotoRefusal, string>> = {
  [MANAGER_PHOTO_REFUSAL.HEIC]:
    "HEIC and AVIF photos aren't supported. Choose a JPEG, PNG, WebP, or GIF.",
  [MANAGER_PHOTO_REFUSAL.TYPE]: "Choose a JPEG, PNG, WebP, or GIF.",
  [MANAGER_PHOTO_REFUSAL.BYTES]: "Choose a photo of 20 MB or less.",
  [MANAGER_PHOTO_REFUSAL.PIXELS]: "Choose a photo of 50 megapixels or less.",
  [MANAGER_PHOTO_REFUSAL.SMALL]: "Choose a photo at least 480 pixels on each side.",
  [MANAGER_PHOTO_REFUSAL.UNREADABLE]: "This photo couldn't be read. Choose another.",
};

export const managerPhotoUploadRequestSchema = EffectSchema.Struct({
  mediaType: EffectSchema.String,
  byteCount: EffectSchema.Int.check(EffectSchema.isGreaterThan(0)),
});

export const managerPhotoRequestSchema = EffectSchema.Struct({
  upload: EffectSchema.String,
  mediaType: managerPhotoTypeSchema,
});

export type ManagerPhotoRequest = typeof managerPhotoRequestSchema.Type;

export const managerPhotoAnswerSchema = EffectSchema.Struct({
  background: managerPhotoBackgroundSchema,
});

export type ManagerPhotoAnswer = typeof managerPhotoAnswerSchema.Type;
