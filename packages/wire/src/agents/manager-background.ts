import { Schema as EffectSchema } from "effect";
import { itemKind } from "../lenient-read.js";
import { wireUuidSchema } from "../wire-uuid.js";

export const MANAGER_BACKGROUND_KIND = {
  WASH: "wash",
  AURORA: "aurora",
  PHOTO: "photo",
} as const;

export const managerBackgroundPresetSchema = EffectSchema.Struct({
  kind: itemKind(
    EffectSchema.Literals([MANAGER_BACKGROUND_KIND.WASH, MANAGER_BACKGROUND_KIND.AURORA]),
  ),
});

export const managerPhotoBackgroundSchema = EffectSchema.Struct({
  kind: itemKind(EffectSchema.Literal(MANAGER_BACKGROUND_KIND.PHOTO)),
  dark: wireUuidSchema,
  light: wireUuidSchema,
});

export type ManagerPhotoBackground = typeof managerPhotoBackgroundSchema.Type;

export const managerBackgroundSchema = EffectSchema.Union([
  managerBackgroundPresetSchema,
  managerPhotoBackgroundSchema,
]);

export type ManagerBackground = typeof managerBackgroundSchema.Type;
