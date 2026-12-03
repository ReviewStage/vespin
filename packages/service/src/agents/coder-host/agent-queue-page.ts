/**
 * agent-queue-page.ts -- a coding agent's queue as its transcript carries it, read apart from the queue's sends (`agent-queue.ts`), so a page's read reaches no send path.
 */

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

/** The name a line diverted while the agent booted goes under where no member typed it, as its row keeps it (`senderNameOf`), or the product's for its own; none for a member's own. */
function from(line: QueuedLine | undefined): { readonly name: string } | undefined {
  if (line?.sender.kind === MESSAGE_SENDER.APP) return { name: PRODUCT_NAME };
  const name = senderNameOf(line?.sender);

  return name === null ? undefined : { name };
}

/**
 * The queue as the agent's own transcript carries it at `now`, on every
 * page, empty or not: its messages but one being sent, which of them a
 * member is editing, its pause, and its revision, which a window's change still out is
 * drawn over until a page stands at.
 */
export function wireQueue(read: AgentQueueRead, now: Date): AgentQueue {
  // Note that a Manager's kickoff, held while its first launch boots, is the service's own and no one's to read or change.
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
                id: file.id,
              })),
            }),
      };
    }),
    // Note that a pause stands only over messages, so one a member's messages cascaded out from under reads as none.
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

/** The agent's queue as a transcript of its own carries it. */
export function queueOnPage(agentId: string) {
  return Effect.gen(function* () {
    const read = yield* agentQueueNow(agentId);

    return wireQueue(read, yield* DateTime.nowAsDate);
  });
}
