import { itemKind, literalsReadingUnknown, readingUnknownAs } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import {
  AGENT_ATTACHMENT_TYPE,
  AGENT_BOUNDS,
  type AgentAttachment,
  agentAttachmentSchema,
  base64Bytes,
} from "./agent-wire.js";
import { INBOX_BOUNDS, INBOX_REPLY, inboxFormValueSchema, LATEST_INSTANT } from "./inbox-wire.js";
import { countedNumber, wireUuidSchema } from "./service-wire.js";
import { workspaceIdSchema } from "./task-wire.js";

export const COMPOSER_DRAFT_PLACE = {
  AGENT: "agent",
  INBOX: "inbox",
  SAVED: "saved",
} as const;

const COMPOSER_DRAFT_PLACE_UNKNOWN = "unknown";

export const COMPOSER_DRAFT_BOUNDS = {
  MAX_PLACE_KEY_CHARS: 256,
  MAX_TEXT_CHARS: 64_000,
  MAX_CHOICES: 20,
  MAX_VALUES: INBOX_BOUNDS.MAX_FIELDS,
  MAX_STEPS: 50,
} as const;

export const COMPOSER_DRAFT_QUERY = {
  WORKSPACE_ID: "workspaceId",
  PLACE_KEY: "placeKey",
  UPDATED_AT: "updatedAt",
  FILE_ID: "fileId",
} as const;

export const composerDraftFileSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  name: EffectSchema.String,
  mediaType: EffectSchema.String,
  byteCount: countedNumber,
});

export type ComposerDraftFile = typeof composerDraftFileSchema.Type;

export const composerDraftFileReadSchema = EffectSchema.Struct({
  name: EffectSchema.String,
  mediaType: literalsReadingUnknown(
    Object.values(AGENT_ATTACHMENT_TYPE),
    AGENT_ATTACHMENT_TYPE.OTHER,
  ),
  data: EffectSchema.String,
});

const composerDraftKeptFileSchema = EffectSchema.Struct({ id: wireUuidSchema });

export type ComposerDraftKeptFile = typeof composerDraftKeptFileSchema.Type;

export type ComposerDraftFilePut = ComposerDraftKeptFile | AgentAttachment;

export function isKeptDraftFile(file: ComposerDraftFilePut): file is ComposerDraftKeptFile {
  return !("data" in file);
}

function newBytesOf(files: readonly ComposerDraftFilePut[]): number {
  return files.reduce(
    (sum, file) => (isKeptDraftFile(file) ? sum : sum + base64Bytes(file.data)),
    0,
  );
}

function keptOnce(files: readonly ComposerDraftFilePut[]): boolean {
  const kept = files.flatMap((file) => (isKeptDraftFile(file) ? [file.id] : []));

  return new Set(kept).size === kept.length;
}

const composerDraftFilesPutSchema = EffectSchema.Array(
  EffectSchema.Union([agentAttachmentSchema, composerDraftKeptFileSchema]),
).check(
  EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_ATTACHMENTS),
  EffectSchema.makeFilter(keptOnce),
  EffectSchema.makeFilter(
    (files: readonly ComposerDraftFilePut[]) =>
      newBytesOf(files) <= AGENT_BOUNDS.MAX_ATTACHMENTS_BYTES,
  ),
);

export const composerDraftPlaceKeySchema = EffectSchema.NonEmptyString.check(
  EffectSchema.isMaxLength(COMPOSER_DRAFT_BOUNDS.MAX_PLACE_KEY_CHARS),
);

export const composerDraftInstantSchema = countedNumber.check(
  EffectSchema.isGreaterThanOrEqualTo(0),
  EffectSchema.isLessThanOrEqualTo(LATEST_INSTANT),
);

export const composerDraftUpdatedAtQuerySchema = EffectSchema.NumberFromString.check(
  EffectSchema.isInt(),
  EffectSchema.isGreaterThanOrEqualTo(0),
  EffectSchema.isLessThanOrEqualTo(LATEST_INSTANT),
);

const agentDraftPlaceSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(COMPOSER_DRAFT_PLACE.AGENT),
  taskId: EffectSchema.NullOr(EffectSchema.String),
  agentId: EffectSchema.NonEmptyString,
  thread: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
});

const inboxDraftPlaceSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(COMPOSER_DRAFT_PLACE.INBOX),
  taskId: EffectSchema.NullOr(EffectSchema.String),
  agentId: EffectSchema.NonEmptyString,
  itemId: EffectSchema.NonEmptyString,
});

const savedDraftPlaceSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(COMPOSER_DRAFT_PLACE.SAVED),
  taskId: EffectSchema.NullOr(EffectSchema.String),
  agentId: EffectSchema.NonEmptyString,
  thread: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
  savedId: EffectSchema.NonEmptyString,
});

export const composerDraftPlaceSchema = EffectSchema.Union([
  agentDraftPlaceSchema,
  inboxDraftPlaceSchema,
  savedDraftPlaceSchema,
]);

export type ComposerDraftPlace = typeof composerDraftPlaceSchema.Type;

export function composerDraftPlaceKey(place: ComposerDraftPlace): string {
  if (place.kind === COMPOSER_DRAFT_PLACE.INBOX) return `${place.kind}:${place.itemId}`;

  if (place.kind === COMPOSER_DRAFT_PLACE.SAVED) return `${place.kind}:${place.savedId}`;

  return place.thread === undefined
    ? `${place.kind}:${place.agentId}`
    : `${place.kind}:${place.agentId}:${place.thread}`;
}

const agentDraftPlaceRowSchema = EffectSchema.Struct({
  kind: itemKind(EffectSchema.Literal(COMPOSER_DRAFT_PLACE.AGENT)),
  taskId: EffectSchema.NullOr(EffectSchema.String),
  agentId: EffectSchema.String,
  thread: EffectSchema.optionalKey(EffectSchema.String),
});

const inboxDraftPlaceRowSchema = EffectSchema.Struct({
  kind: itemKind(EffectSchema.Literal(COMPOSER_DRAFT_PLACE.INBOX)),
  taskId: EffectSchema.NullOr(EffectSchema.String),
  agentId: EffectSchema.String,
  itemId: EffectSchema.String,
});

const savedDraftPlaceRowSchema = EffectSchema.Struct({
  kind: itemKind(EffectSchema.Literal(COMPOSER_DRAFT_PLACE.SAVED)),
  taskId: EffectSchema.NullOr(EffectSchema.String),
  agentId: EffectSchema.String,
  thread: EffectSchema.optionalKey(EffectSchema.String),
  savedId: EffectSchema.String,
});

const unknownDraftPlaceRowSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(COMPOSER_DRAFT_PLACE_UNKNOWN),
});

export const composerDraftPlaceRowSchema = readingUnknownAs(
  EffectSchema.Union([
    agentDraftPlaceRowSchema,
    inboxDraftPlaceRowSchema,
    savedDraftPlaceRowSchema,
    unknownDraftPlaceRowSchema,
  ]),
  { kind: COMPOSER_DRAFT_PLACE_UNKNOWN },
);

export const composerDraftPutRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  placeKey: composerDraftPlaceKeySchema,
  place: composerDraftPlaceSchema,
  text: EffectSchema.String.check(EffectSchema.isMaxLength(COMPOSER_DRAFT_BOUNDS.MAX_TEXT_CHARS)),
  choices: EffectSchema.optionalKey(
    EffectSchema.NullOr(
      EffectSchema.Array(EffectSchema.String).check(
        EffectSchema.isMaxLength(COMPOSER_DRAFT_BOUNDS.MAX_CHOICES),
      ),
    ),
  ),
  values: EffectSchema.optionalKey(
    EffectSchema.NullOr(
      EffectSchema.Array(inboxFormValueSchema).check(
        EffectSchema.isMaxLength(COMPOSER_DRAFT_BOUNDS.MAX_VALUES),
      ),
    ),
  ),
  steps: EffectSchema.optionalKey(
    EffectSchema.NullOr(
      EffectSchema.Array(countedNumber.check(EffectSchema.isGreaterThanOrEqualTo(0))).check(
        EffectSchema.isMaxLength(COMPOSER_DRAFT_BOUNDS.MAX_STEPS),
      ),
    ),
  ),
  press: EffectSchema.optionalKey(
    EffectSchema.NullOr(EffectSchema.Literals(Object.values(INBOX_REPLY))),
  ),
  revision: EffectSchema.optionalKey(
    EffectSchema.NullOr(countedNumber.check(EffectSchema.isGreaterThanOrEqualTo(0))),
  ),
  files: EffectSchema.optionalKey(composerDraftFilesPutSchema),
  updatedAt: composerDraftInstantSchema,
});

export const composerDraftRowFields = {
  id: EffectSchema.String,
  workspaceId: EffectSchema.String,
  placeKey: EffectSchema.String,
  place: composerDraftPlaceRowSchema,
  text: EffectSchema.String,
  choices: EffectSchema.NullOr(EffectSchema.Array(EffectSchema.String)),
  values: EffectSchema.NullOr(EffectSchema.Array(inboxFormValueSchema)),
  steps: EffectSchema.NullOr(EffectSchema.Array(EffectSchema.Number)),
  press: EffectSchema.NullOr(
    literalsReadingUnknown(Object.values(INBOX_REPLY), INBOX_REPLY.ANSWERED),
  ),
  revision: EffectSchema.NullOr(EffectSchema.Number),
  files: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.Array(composerDraftFileSchema))),
  updatedAt: countedNumber,
};

const composerDraftRowSchema = EffectSchema.Struct(composerDraftRowFields);

export type ComposerDraftRow = typeof composerDraftRowSchema.Type;

export const composerDraftListedSchema = EffectSchema.Struct({
  drafts: EffectSchema.Array(composerDraftRowSchema),
});

export const composerDraftWrittenSchema = EffectSchema.Struct({
  draft: composerDraftRowSchema,
  txid: EffectSchema.optionalKey(EffectSchema.String),
});

export const composerDraftRemovedSchema = EffectSchema.Struct({
  workspaceId: EffectSchema.String,
  placeKey: EffectSchema.String,
  txid: EffectSchema.optionalKey(EffectSchema.String),
});
