import { Schema as EffectSchema } from "effect";
import { countedNumber } from "../counted-number.js";
import { inboxAnswersSchema } from "../inbox/inbox-wire.js";
import { literalsReadingUnknown } from "../lenient-read.js";
import { workspaceIdSchema } from "../tasks/task-wire.js";
import { wireUuidSchema } from "../wire-uuid.js";

export const SENT_PLACE = {
  CHAT: "chat",
  ITEM: "item",
  TRANSCRIPT: "transcript",
} as const;

export type SentPlace = (typeof SENT_PLACE)[keyof typeof SENT_PLACE];

export const SENT_QUERY = { WORKSPACE_ID: "workspaceId" } as const;

export const SENT_LISTED_MAX = 50;

export const sentRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
});

export const sentFileSchema = EffectSchema.Struct({
  name: EffectSchema.String,
  mediaType: EffectSchema.String,
  pictureId: EffectSchema.optionalKey(EffectSchema.String),
});

export type SentFile = typeof sentFileSchema.Type;

const sentRowSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  place: literalsReadingUnknown(Object.values(SENT_PLACE), SENT_PLACE.CHAT),
  text: EffectSchema.String,
  sentAt: countedNumber,
  agentId: wireUuidSchema,
  agentTitle: EffectSchema.NullOr(EffectSchema.String),
  taskId: EffectSchema.NullOr(EffectSchema.String),
  taskName: EffectSchema.NullOr(EffectSchema.String),
  itemId: EffectSchema.NullOr(EffectSchema.String),
  itemTitle: EffectSchema.NullOr(EffectSchema.String),
  chatId: EffectSchema.NullOr(EffectSchema.String),
  threadRoot: EffectSchema.NullOr(EffectSchema.String),
  answers: EffectSchema.optionalKey(EffectSchema.NullOr(inboxAnswersSchema)),
  files: EffectSchema.optionalKey(EffectSchema.Array(sentFileSchema)),
});

export type SentRow = typeof sentRowSchema.Type;

export const sentListedSchema = EffectSchema.Struct({
  messages: EffectSchema.Array(sentRowSchema),
});

export type SentListed = typeof sentListedSchema.Type;
