import {
  type AgentQueueRead,
  agentQueueNow,
  claimedAt,
  type QueuedLine,
} from "@repo/database/models/agent-queue-store";
import { senderNameOf } from "@repo/database/models/writer";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import type { AgentQueue } from "@repo/features/agent-queue-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { DateTime, Effect } from "effect";
import { MANAGER_INTRO_KEY } from "./manager-intro-key.js";

function from(line: QueuedLine | undefined): { readonly name: string } | undefined {
  if (line?.sender.kind === MESSAGE_SENDER.APP) return { name: PRODUCT_NAME };
  const name = senderNameOf(line?.sender);

  return name === null ? undefined : { name };
}

export function wireQueue(read: AgentQueueRead, now: Date): AgentQueue {
  const queued = read.messages.filter(
    (message) => !claimedAt(message, now) && message.sendKey !== MANAGER_INTRO_KEY,
  );

  return {
    messages: queued.map((message) => {
      const sentAs = from(message.line);

      return {
        id: message.id,
        text: message.text,
        queuedBy: message.userId,
        ...(sentAs === undefined ? undefined : { from: sentAs }),
        ...(message.sendKey === undefined ? undefined : { sendKey: message.sendKey }),
        ...(message.editing ? { editing: true as const } : undefined),
        ...(message.attachments.length === 0
          ? undefined
          : {
              files: message.attachments.map((file) => ({
                name: file.name,
                mediaType: file.mediaType,
                id: file.stored === undefined ? file.id : (file.kept?.id ?? file.id),
              })),
            }),
      };
    }),
    ...(read.paused === undefined || queued.length === 0
      ? undefined
      : {
          paused: {
            because: read.paused.because,
            ...(read.paused.refusal === undefined ? undefined : { refusal: read.paused.refusal }),
          },
        }),
    revision: read.revision,
  };
}

export function queueOnPage(agentId: string) {
  return Effect.gen(function* () {
    const read = yield* agentQueueNow(agentId);

    return wireQueue(read, yield* DateTime.nowAsDate);
  });
}
