import type { SendingMessage } from "@repo/features/agent-view";
import type { AppTranscript } from "@repo/host/app-state";
import { MESSAGE_ROLE } from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import type { MessageSender, MessageUnsender } from "../tasks/use-agent-composer.js";

const record = new Map<string, readonly SendingMessage[]>();

const listeners = new Set<() => void>();

const NONE: readonly SendingMessage[] = [];

function changed(
  agentId: string,
  change: (was: readonly SendingMessage[]) => readonly SendingMessage[],
): void {
  record.set(agentId, change(record.get(agentId) ?? NONE));

  for (const listener of listeners) listener();
}

function without(id: string): (was: readonly SendingMessage[]) => readonly SendingMessage[] {
  return (was) => was.filter((message) => message.id !== id);
}

export function resetOutbox(): void {
  record.clear();
}

export function onOutbox(listener: () => void): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

function outboxOf(agentId: string): readonly SendingMessage[] {
  return record.get(agentId) ?? NONE;
}

export function withOutbox(agentId: string, rows: AppTranscript): AppTranscript {
  const landed = new Set(
    rows.messages.flatMap((message) =>
      message.role === MESSAGE_ROLE.USER && message.clientId !== undefined
        ? [message.clientId]
        : [],
    ),
  );

  const { sending: _drawn, ...page } = rows;
  record.set(
    agentId,
    outboxOf(agentId).filter((message) => !landed.has(message.id)),
  );
  const sending = outboxOf(agentId);

  return sending.length === 0 ? page : { ...page, sending };
}

export function outboxed(send: MessageSender): MessageSender {
  return (agentId, message) => {
    const line: SendingMessage = {
      id: sentLineId(message.clientKey),
      clientKey: message.clientKey,
      text: message.text,
      ...(message.attachments === undefined
        ? undefined
        : {
            files: message.attachments.map((file, at) => ({
              name: file.name,
              mediaType: file.mediaType,
              ...(message.pictures?.[at] === undefined ? undefined : { id: message.pictures[at] }),
            })),
          }),
      sentAt: Date.now(),
      steers: message.steers === true,
      ...(message.rewinds === undefined ? undefined : { rewinds: message.rewinds.messageId }),
      ...(message.taskId === undefined ? undefined : { taskId: message.taskId }),
    };

    changed(agentId, (was) => [...without(line.id)(was), line]);

    return send(agentId, message).then((answer) => {
      if ("failure" in answer) {
        const { cause: _cause, ...refused } = answer;
        changed(agentId, (was) => [...without(line.id)(was), { ...line, refused }]);
      }

      return answer;
    });
  };
}

export const unsendOutbox: MessageUnsender = (agentId, lineId) => {
  changed(agentId, without(lineId));

  return Promise.resolve();
};
