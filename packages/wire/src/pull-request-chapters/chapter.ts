import { Schema as EffectSchema } from "effect";
import { arrayReadingKnown, itemKind, literalsReadingUnknown } from "../lenient-read.js";

export const CHAPTER_KIND = {
  STORY: "story",
  OTHER: "other",
} as const;

export const LINE_REF_SIDE = {
  ADDITIONS: "additions",
  DELETIONS: "deletions",
} as const;

export const CHAPTER_RISK = {
  HIGH: "high",
  MEDIUM: "medium",
  LOW: "low",
} as const;

export const HEADER_ONLY_OLD_START = 0;

const hunkRefSchema = EffectSchema.Struct({
  path: EffectSchema.String,
  oldStart: EffectSchema.Int.check(EffectSchema.isGreaterThanOrEqualTo(HEADER_ONLY_OLD_START)),
});

export type HunkRef = typeof hunkRefSchema.Type;

const lineNumberSchema = EffectSchema.Int.check(EffectSchema.isGreaterThanOrEqualTo(1));

const lineRefFields = {
  path: EffectSchema.String,
  side: EffectSchema.Literals(Object.values(LINE_REF_SIDE)),
  startLine: lineNumberSchema,
  endLine: lineNumberSchema,
};

const forwardLines = EffectSchema.makeFilter(
  (ref: { readonly startLine: number; readonly endLine: number }) => ref.startLine <= ref.endLine,
);

const lineRefSchema = EffectSchema.Struct(lineRefFields).check(forwardLines);

export type LineRef = typeof lineRefSchema.Type;

const keyChangeSchema = EffectSchema.Struct({
  content: EffectSchema.String,
  lineRefs: EffectSchema.Array(lineRefSchema),
});

export const chapterSchema = EffectSchema.Struct({
  kind: EffectSchema.Literals(Object.values(CHAPTER_KIND)),
  title: EffectSchema.String,
  summary: EffectSchema.String,
  hunkRefs: EffectSchema.Array(hunkRefSchema),
  keyChanges: EffectSchema.Array(keyChangeSchema),
  risk: EffectSchema.NullOr(EffectSchema.Literals(Object.values(CHAPTER_RISK))),
  riskReasons: EffectSchema.Array(EffectSchema.String),
});

export type Chapter = typeof chapterSchema.Type;

export const chapterReadSchema = EffectSchema.Struct({
  ...chapterSchema.fields,
  kind: literalsReadingUnknown(Object.values(CHAPTER_KIND), CHAPTER_KIND.STORY),
  keyChanges: EffectSchema.Array(
    EffectSchema.Struct({
      ...keyChangeSchema.fields,
      lineRefs: arrayReadingKnown(
        EffectSchema.Struct({ ...lineRefFields, side: itemKind(lineRefFields.side) }).check(
          forwardLines,
        ),
      ),
    }),
  ),
  risk: EffectSchema.NullOr(
    literalsReadingUnknown(Object.values(CHAPTER_RISK), CHAPTER_RISK.MEDIUM),
  ),
});
