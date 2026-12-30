import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import type { InboxFields } from "@repo/features/inbox-digest";
import { closedNote, NOT_RESOLVED } from "@repo/features/inbox-write-words";
import { ACT_KIND } from "@repo/host/acts";
import type { ActPortClient } from "@repo/host/contract";
import { refusedWords } from "./refused-words.js";

export interface SettledThread {
  readonly item: InboxFields;
  readonly key: string;
}

const CLOSE_WENT = {
  TAKEN: "taken",
  UNTAKEN: "untaken",
  UNREACHED: "unreached",
} as const;

type CloseActs = Pick<ActPortClient, typeof ACT_KIND.AGENTS_INBOX_CLOSE>;

function closeThread(acts: CloseActs, { item, key }: SettledThread) {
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
  settled: (threads: readonly SettledThread[]) => () => void,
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
    offerUndo: () => settled([thread]),
  };
}

export function resolveManyWrite(
  acts: CloseActs,
  threads: readonly SettledThread[],
  settled: (threads: readonly SettledThread[]) => () => void,
) {
  let pending = threads;
  let taken: readonly SettledThread[] = [];

  return {
    request: () =>
      Promise.all(
        pending.map((thread) =>
          Promise.resolve(closeThread(acts, thread)).then(
            (answer) =>
              "failure" in answer
                ? CLOSE_WENT.UNREACHED
                : answer.taken
                  ? CLOSE_WENT.TAKEN
                  : CLOSE_WENT.UNTAKEN,
            () => CLOSE_WENT.UNREACHED,
          ),
        ),
      ).then((went) => {
        taken = [...taken, ...pending.filter((_, at) => went[at] === CLOSE_WENT.TAKEN)];
        pending = pending.filter((_, at) => went[at] === CLOSE_WENT.UNREACHED);

        return went;
      }),
    saying: {
      refused: () =>
        pending.length > 0 || taken.length === 0
          ? closedNote(taken.length, threads.length - taken.length)
          : undefined,
      retry: () => pending.length > 0,
      done: () => {
        settled(taken);
      },
    },
  };
}
