import { Schema as EffectSchema } from "effect";
import { actProcedure, exactInput, pictureBase64 } from "./base.js";
import { MAC_PHOTO_ACT_KIND } from "./kinds.js";

export const macPhotoActsContract = {
  [MAC_PHOTO_ACT_KIND.MAC_PHOTO_TO_JPEG]: actProcedure("Could not convert the photo on this Mac.")
    .input(exactInput(EffectSchema.Struct({ base64: pictureBase64 })))
    .output(EffectSchema.Struct({ base64: pictureBase64 })),
};
