import { itemKind, readingUnknownAs } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { LATEST_INSTANT } from "./inbox-wire.js";
import { countedNumber } from "./service-wire.js";

export const LATER_SUBJECT = {
  MESSAGE: "message",
} as const;

export type LaterSubjectKind = (typeof LATER_SUBJECT)[keyof typeof LATER_SUBJECT];

export const LATER_SUBJECT_UNKNOWN = "unknown";

export const LATER_BOUNDS = {
  PREVIEW_CHARS: 280,
} as const;

const laterInstantSchema = countedNumber.check(EffectSchema.isLessThanOrEqualTo(LATEST_INSTANT));

const chatMessageSubjectSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(LATER_SUBJECT.MESSAGE),
  agentId: EffectSchema.NonEmptyString,
  chatId: EffectSchema.NonEmptyString,
});

const inboxMessageSubjectSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(LATER_SUBJECT.MESSAGE),
  itemId: EffectSchema.NonEmptyString,
  messageId: EffectSchema.NonEmptyString,
});

export const laterSubjectSchema = EffectSchema.Union([
  chatMessageSubjectSchema,
  inboxMessageSubjectSchema,
]);

export type LaterSubject = typeof laterSubjectSchema.Type;

export const laterPutRequestSchema = EffectSchema.Struct({
  subject: laterSubjectSchema,
  remindAt: EffectSchema.NullOr(laterInstantSchema),
});

export type LaterPutRequest = typeof laterPutRequestSchema.Type;

export const laterChangeRequestSchema = EffectSchema.Struct({
  remindAt: EffectSchema.optionalKey(EffectSchema.NullOr(laterInstantSchema)),
  completed: EffectSchema.optionalKey(EffectSchema.Boolean),
});

export type LaterChangeRequest = typeof laterChangeRequestSchema.Type;

const laterMessageSubjectRowSchema = EffectSchema.Struct({
  kind: itemKind(EffectSchema.Literal(LATER_SUBJECT.MESSAGE)),
  messageId: EffectSchema.String,
  agentId: EffectSchema.NullOr(EffectSchema.String),
  chatId: EffectSchema.NullOr(EffectSchema.String),
  threadRoot: EffectSchema.NullOr(EffectSchema.String),
  itemId: EffectSchema.NullOr(EffectSchema.String),
  taskId: EffectSchema.NullOr(EffectSchema.String),
  title: EffectSchema.NullOr(EffectSchema.String),
  authorUserId: EffectSchema.NullOr(EffectSchema.String),
  authorName: EffectSchema.NullOr(EffectSchema.String),
  preview: EffectSchema.String,
  sentAt: countedNumber,
});

export type LaterMessageSubjectRow = typeof laterMessageSubjectRowSchema.Type;

const laterUnknownSubjectRowSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(LATER_SUBJECT_UNKNOWN),
});

export const laterSubjectRowSchema = readingUnknownAs(
  EffectSchema.Union([laterMessageSubjectRowSchema, laterUnknownSubjectRowSchema]),
  { kind: LATER_SUBJECT_UNKNOWN },
);

export type LaterSubjectRow = typeof laterSubjectRowSchema.Type;

export const laterRowFields = {
  id: EffectSchema.String,
  subject: laterSubjectRowSchema,
  savedAt: countedNumber,
  remindAt: EffectSchema.NullOr(countedNumber),
  completedAt: EffectSchema.NullOr(countedNumber),
};

export const laterRowSchema = EffectSchema.Struct(laterRowFields);

export type LaterRow = typeof laterRowSchema.Type;

export type KnownLaterRow = LaterRow & {
  readonly subject: Exclude<LaterSubjectRow, { readonly kind: typeof LATER_SUBJECT_UNKNOWN }>;
};

export function isKnownLaterRow(row: LaterRow): row is KnownLaterRow {
  return row.subject.kind !== LATER_SUBJECT_UNKNOWN;
}

export const laterWrittenSchema = EffectSchema.Struct({
  item: laterRowSchema,
  txid: EffectSchema.optionalKey(EffectSchema.String),
});

export type LaterWritten = typeof laterWrittenSchema.Type;

export const laterRemovedSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  txid: EffectSchema.optionalKey(EffectSchema.String),
});

export type LaterRemoved = typeof laterRemovedSchema.Type;
