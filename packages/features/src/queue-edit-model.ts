import {
  type AgentQueueChange,
  hasWordsOrFiles,
  type MessageAttachment,
  QUEUE_CHANGE,
} from "./agent-wire.js";

export interface QueueEditHeld {
  readonly text: string;
  readonly attachments: readonly MessageAttachment[];
}

export interface QueueEditStash extends QueueEditHeld {
  readonly id: string;
}

export const QUEUE_EDIT_SEND = {
  SAVE: QUEUE_CHANGE.EDIT,
  STEER: QUEUE_CHANGE.STEER,
} as const;

export type QueueEditSend = (typeof QUEUE_EDIT_SEND)[keyof typeof QUEUE_EDIT_SEND];

export function queueEditStash(
  standing: QueueEditStash | undefined,
  messageId: string,
  held: QueueEditHeld,
): QueueEditStash {
  return { ...(standing ?? held), id: messageId };
}

export function queueEditChange(
  way: QueueEditSend,
  messageId: string,
  held: QueueEditHeld,
): AgentQueueChange | undefined {
  const text = held.text.trim();
  const { attachments } = held;

  if (!hasWordsOrFiles(text, attachments)) return undefined;

  return {
    change: way,
    messageId,
    text,
    ...(attachments.length === 0 ? undefined : { attachments }),
  };
}

export function queueEditLeft(
  stash: QueueEditStash | undefined,
  seen: boolean,
  listed: boolean,
  settling: string | undefined,
): boolean {
  return stash !== undefined && seen && !listed && settling !== stash.id;
}
