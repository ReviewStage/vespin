import type { QueuedMessage } from "@repo/wire/messages";

export {
  AGENT_QUEUE_BOUNDS,
  type AgentQueue,
  QUEUE_PAUSE,
  type QueuedMessage,
  type QueuePause,
  type QueuePaused,
} from "@repo/wire/messages";

export const QUEUE_DELIVERY = {
  QUEUED: "queued",
  HANDED_ON: "handed-on",
} as const;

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
