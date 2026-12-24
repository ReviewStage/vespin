import type { QueuedMessage } from "@repo/features/agent-queue-wire";
import type { AgentMessageParams, SendingMessage } from "@repo/features/agent-view";
import type { AgentTranscriptMessage, MessageAttachment } from "@repo/features/agent-wire";
import { MESSAGE_ROLE } from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";

interface SentWrite {
  readonly params: Omit<AgentMessageParams, "agentId">;
  readonly sentAt: number;
  readonly sentBy: string | null;
}

export function filesOf(
  attachments: readonly MessageAttachment[] | undefined,
  pictures: readonly string[] | undefined,
): Pick<QueuedMessage, "files"> {
  if (attachments === undefined || attachments.length === 0) return {};

  return {
    files: attachments.map((file, index) => {
      const id = pictures?.[index];

      return {
        name: file.name,
        mediaType: file.mediaType,
        ...(id === undefined ? undefined : { id }),
      };
    }),
  };
}

export function sendingOf({
  params: { clientKey, text, attachments, pictures, steers, rewinds, taskId, comment, clearsDraft },
  sentAt,
  sentBy,
}: SentWrite): SendingMessage {
  return {
    id: sentLineId(clientKey),
    clientKey,
    text,
    ...filesOf(attachments, pictures),
    sentAt,
    steers: steers === true,
    ...(rewinds === undefined ? undefined : { rewinds: rewinds.messageId }),
    ...(taskId === undefined ? undefined : { taskId }),
    ...(sentBy === null ? undefined : { sentBy }),
    ...(comment === undefined ? undefined : { comment }),
    ...(clearsDraft === undefined ? undefined : { clearsDraft }),
  };
}

export function landedLines(messages: readonly AgentTranscriptMessage[]): ReadonlySet<string> {
  return new Set(
    messages.flatMap((message) =>
      message.role === MESSAGE_ROLE.USER && message.clientId !== undefined
        ? [message.clientId]
        : [],
    ),
  );
}
