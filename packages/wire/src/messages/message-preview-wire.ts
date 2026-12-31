import { Schema as EffectSchema } from "effect";
import { literalsReadingUnknown } from "../lenient-read.js";
import { MANAGER_CHAT_AUTHOR } from "./manager-chat-wire.js";

export const MESSAGE_PREVIEW_SOURCE = {
  CHAT: "chat",
  THREAD: "thread",
} as const;

const messagePreviewPictureSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  mediaType: EffectSchema.String,
  name: EffectSchema.String,
});

export type MessagePreviewPicture = typeof messagePreviewPictureSchema.Type;

export const messagePreviewSchema = EffectSchema.Struct({
  authorKind: literalsReadingUnknown(Object.values(MANAGER_CHAT_AUTHOR), MANAGER_CHAT_AUTHOR.AGENT),
  authorUserId: EffectSchema.optionalKey(EffectSchema.String),
  authorAgentId: EffectSchema.optionalKey(EffectSchema.String),
  authorName: EffectSchema.String,
  authorPicture: EffectSchema.optionalKey(EffectSchema.String),
  at: EffectSchema.Number,
  sourceKind: literalsReadingUnknown(
    Object.values(MESSAGE_PREVIEW_SOURCE),
    MESSAGE_PREVIEW_SOURCE.CHAT,
  ),
  sourceName: EffectSchema.String,
  agentName: EffectSchema.optionalKey(EffectSchema.String),
  itemId: EffectSchema.optionalKey(EffectSchema.String),
  text: EffectSchema.String,
  cut: EffectSchema.optionalKey(EffectSchema.Boolean),
  pictures: EffectSchema.optionalKey(EffectSchema.Array(messagePreviewPictureSchema)),
});

export type MessagePreview = typeof messagePreviewSchema.Type;

export const messagePreviewAnswerSchema = EffectSchema.Struct({
  preview: messagePreviewSchema,
  copyable: EffectSchema.optionalKey(EffectSchema.Boolean),
});
