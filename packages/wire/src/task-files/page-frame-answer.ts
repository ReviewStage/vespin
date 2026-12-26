import { Schema as EffectSchema } from "effect";
import { literalsReadingUnknown } from "../lenient-read.js";

export const PAGE_FRAME_STATUS = 303;

export const pageFrameAnswerSchema = EffectSchema.Struct({
  status: EffectSchema.Literal(PAGE_FRAME_STATUS),
  headers: EffectSchema.Struct({
    location: EffectSchema.String,
    "referrer-policy": literalsReadingUnknown(["no-referrer"], "no-referrer"),
  }),
});

export type PageFrameAnswer = typeof pageFrameAnswerSchema.Type;
