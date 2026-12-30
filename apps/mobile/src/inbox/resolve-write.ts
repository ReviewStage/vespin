import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import type { InboxFields } from "@repo/features/inbox-digest";
import { NOT_RESOLVED } from "@repo/features/inbox-write-words";
import { ACT_KIND } from "@repo/host/acts";
import type { ActPortClient } from "@repo/host/contract";
import { refusedWords } from "./refused-words.js";

export interface SettledThread {
  readonly item: InboxFields;
  readonly key: string;
}

type CloseActs = Pick<ActPortClient, typeof ACT_KIND.AGENTS_INBOX_CLOSE>;

export function closeThread(acts: CloseActs, { item, key }: SettledThread) {
  return acts[ACT_KIND.AGENTS_INBOX_CLOSE]({
    itemId: item.id,
    revision: item.revision,
    clientKey: key,
  });
}

type CloseAnswer = Awaited<ReturnType<typeof closeThread>>;

export function resolveWrite(
  acts: CloseActs,
  thread: SettledThread,
  undo: {
    readonly offered: boolean;
    readonly settled: (threads: readonly SettledThread[]) => () => void;
  },
) {
  return {
    request: () => closeThread(acts, thread),
    saying: {
      refused: (answer: CloseAnswer) =>
        "failure" in answer
          ? refusedWords(answer.failure)
          : answer.taken
            ? undefined
            : NOT_RESOLVED[answer.item.status],
      unanswered: refusedWords(AGENT_CALL_FAILURE.UNANSWERED),
    },
    offerUndo: () => (undo.offered ? undo.settled([thread]) : () => undefined),
  };
}
