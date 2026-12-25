import type { SendingMessage } from "@repo/features/agent-view";
import type { AppTranscript } from "@repo/host/app-state";
import { landedLines, sendingOf } from "@repo/host/sending-line";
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
  const landed = landedLines(rows.messages);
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
    const line = sendingOf({ params: message, sentAt: Date.now(), sentBy: null });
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
