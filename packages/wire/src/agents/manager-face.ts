import { Schema as EffectSchema } from "effect";
import { emojiSchema } from "../emoji.js";
import { glyphSchema } from "../glyph.js";
import { literalsReadingUnknown } from "../lenient-read.js";

export const MANAGER_FACE_CHARACTER = {
  GHOST: "ghost",
  PLANET: "planet",
  CAT: "cat",
  BACKPACK: "backpack",
  MUG: "mug",
  SPEECH_BUBBLE: "speech-bubble",
} as const;

export type ManagerFaceCharacter =
  (typeof MANAGER_FACE_CHARACTER)[keyof typeof MANAGER_FACE_CHARACTER];

export const MANAGER_FACE_COLOR = {
  YELLOW: "yellow",
  GREEN: "green",
  BLUE: "blue",
  PINK: "pink",
  PURPLE: "purple",
  PEACH: "peach",
  RED: "red",
  ORANGE: "orange",
  TEAL: "teal",
  GRAY: "gray",
} as const;

export type ManagerFaceColor = (typeof MANAGER_FACE_COLOR)[keyof typeof MANAGER_FACE_COLOR];

export const managerFaceSchema = EffectSchema.Struct({
  character: literalsReadingUnknown(
    Object.values(MANAGER_FACE_CHARACTER),
    MANAGER_FACE_CHARACTER.GHOST,
  ),
  color: literalsReadingUnknown(Object.values(MANAGER_FACE_COLOR), MANAGER_FACE_COLOR.YELLOW),
  emoji: EffectSchema.optionalKey(emojiSchema),
  glyph: EffectSchema.optionalKey(glyphSchema),
});

const wearsOne = (face: { readonly emoji?: string; readonly glyph?: string }) =>
  face.emoji === undefined || face.glyph === undefined;

export const managerFacePickSchema = EffectSchema.Struct({
  character: EffectSchema.Literals(Object.values(MANAGER_FACE_CHARACTER)),
  color: EffectSchema.Literals(Object.values(MANAGER_FACE_COLOR)),
  emoji: EffectSchema.optionalKey(emojiSchema),
  glyph: EffectSchema.optionalKey(glyphSchema),
}).check(EffectSchema.makeFilter(wearsOne));
