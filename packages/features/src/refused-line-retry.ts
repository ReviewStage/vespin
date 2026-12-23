import type { AgentMessageParams, SendingMessage } from "./agent-view.js";
import type { MessageAttachment } from "./agent-wire.js";

type RefusedLine = Pick<
  SendingMessage,
  "clientKey" | "text" | "rewinds" | "comment" | "clearsDraft" | "refused"
>;

export type RetriedMessage = Pick<
  AgentMessageParams,
  "clientKey" | "text" | "attachments" | "comment" | "clearsDraft" | "rewinds"
> & {
  readonly steers: boolean;
};

export function retryOfLine(
  line: RefusedLine & { readonly attachments: readonly MessageAttachment[] },
  { running }: { readonly running: boolean },
): RetriedMessage {
  const rewindLanded = line.refused !== undefined && "rewound" in line.refused;

  return {
    clientKey: line.clientKey,
    text: line.text,
    ...(line.attachments.length === 0 ? undefined : { attachments: line.attachments }),
    steers: line.rewinds === undefined && running,
    ...(line.comment === undefined ? undefined : { comment: line.comment }),
    ...(line.clearsDraft === undefined ? undefined : { clearsDraft: line.clearsDraft }),
    ...(line.rewinds === undefined || rewindLanded
      ? undefined
      : { rewinds: { messageId: line.rewinds } }),
  };
}
