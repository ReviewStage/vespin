import { Schema as EffectSchema } from "effect";
import { actProcedure, exactInput } from "./base.js";
import { MAC_PHOTO_ACT_KIND } from "./kinds.js";

const PHOTO_MAX_CHARS = 64 * 1024 * 1024;

const photoBase64 = EffectSchema.String.check(
  EffectSchema.makeFilter((value) => value.length > 0),
  EffectSchema.isMaxLength(PHOTO_MAX_CHARS),
  EffectSchema.isPattern(/^[A-Za-z0-9+/]+={0,2}$/u),
);

export const macPhotoActsContract = {
  [MAC_PHOTO_ACT_KIND.MAC_PHOTO_TO_JPEG]: actProcedure("Could not convert the photo on this Mac.")
    .input(exactInput(EffectSchema.Struct({ base64: photoBase64 })))
    .output(EffectSchema.Struct({ base64: photoBase64 })),
};
