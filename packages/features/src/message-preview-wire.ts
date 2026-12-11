import { literalsReadingUnknown } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { MANAGER_CHAT_AUTHOR } from "./manager-chat-live.js";

export const MESSAGE_PREVIEW_BOUNDS = {
  MAX_TEXT_CHARS: 4_000,
} as const;

export const MESSAGE_PREVIEW_SOURCE = {
  CHAT: "chat",
  THREAD: "thread",
} as const;

export type MessagePreviewSource =
  (typeof MESSAGE_PREVIEW_SOURCE)[keyof typeof MESSAGE_PREVIEW_SOURCE];

export const messagePreviewSchema = EffectSchema.Struct({
  authorKind: literalsReadingUnknown(Object.values(MANAGER_CHAT_AUTHOR), MANAGER_CHAT_AUTHOR.AGENT),
  authorUserId: EffectSchema.optionalKey(EffectSchema.String),
  authorName: EffectSchema.String,
  at: EffectSchema.Number,
  sourceKind: literalsReadingUnknown(
    Object.values(MESSAGE_PREVIEW_SOURCE),
    MESSAGE_PREVIEW_SOURCE.CHAT,
  ),
  sourceName: EffectSchema.String,
  text: EffectSchema.String,
  cut: EffectSchema.optionalKey(EffectSchema.Boolean),
});

export type MessagePreview = typeof messagePreviewSchema.Type;

export const messagePreviewAnswerSchema = EffectSchema.Struct({ preview: messagePreviewSchema });
