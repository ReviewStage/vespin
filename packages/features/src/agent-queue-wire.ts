import { literalsReadingUnknown } from "@repo/wire";
import { Schema as EffectSchema } from "effect";

export const QUEUE_PAUSE = {
  STOPPED: "stopped",
  TURN_FAILED: "turn-failed",
  REFUSED: "refused",
  BOOT_FAILED: "boot-failed",
} as const;

export type QueuePause = (typeof QUEUE_PAUSE)[keyof typeof QUEUE_PAUSE];

export const QUEUE_DELIVERY = {
  QUEUED: "queued",
  HANDED_ON: "handed-on",
} as const;

export const AGENT_QUEUE_BOUNDS = {
  MAX_MESSAGES: 50,
  MAX_REFUSAL_CHARS: 64,
  CLAIM_MS: 5 * 60 * 1000,
} as const;

const queuedMessageSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  text: EffectSchema.String,
  files: EffectSchema.optionalKey(
    EffectSchema.Array(
      EffectSchema.Struct({
        name: EffectSchema.String,
        mediaType: EffectSchema.String,
        id: EffectSchema.optionalKey(EffectSchema.String),
      }),
    ),
  ),
  queuedBy: EffectSchema.String,
  from: EffectSchema.optionalKey(EffectSchema.Struct({ name: EffectSchema.String })),
  sendKey: EffectSchema.optionalKey(EffectSchema.String),
  editing: EffectSchema.optionalKey(EffectSchema.Literal(true)),
});

export type QueuedMessage = typeof queuedMessageSchema.Type;

const queuePausedSchema = EffectSchema.Struct({
  because: literalsReadingUnknown(Object.values(QUEUE_PAUSE), QUEUE_PAUSE.REFUSED),
  refusal: EffectSchema.optionalKey(
    EffectSchema.String.check(EffectSchema.isMaxLength(AGENT_QUEUE_BOUNDS.MAX_REFUSAL_CHARS)),
  ),
});

export type QueuePaused = typeof queuePausedSchema.Type;

export const agentQueueSchema = EffectSchema.Struct({
  messages: EffectSchema.Array(queuedMessageSchema),
  paused: EffectSchema.optionalKey(queuePausedSchema),
  revision: EffectSchema.Int.check(EffectSchema.isGreaterThanOrEqualTo(0)),
});

export type AgentQueue = typeof agentQueueSchema.Type;

export function queueReordered(
  messages: readonly QueuedMessage[],
  order: readonly string[],
): readonly QueuedMessage[] {
  const at = new Map(order.map((id, index) => [id, index]));

  const placed = (message: QueuedMessage) =>
    at.get(message.id) ??
    (message.sendKey === undefined ? undefined : at.get(message.sendKey)) ??
    order.length;

  return messages.toSorted((one, other) => placed(one) - placed(other));
}
