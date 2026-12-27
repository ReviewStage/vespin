import { AGENT_CALL_FAILURE, type AgentCallFailure } from "@repo/features/agent-view";
import {
  UNHEARD_UNDELIVERED,
  type UndeliveredReply,
  undeliveredHoldsWords,
} from "@repo/features/inbox-undelivered";
import { FAILURE_KIND, type FailureKind } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import {
  type AppRefusedMessageSend,
  type AppStateSnapshot,
  QUEUED_MESSAGE_SEND_KIND,
} from "@repo/host/app-state";
import { selectQueuedMessageSends, selectRefusedMessageSends } from "@repo/host/app-state-reads";
import type { ActPortClient } from "@repo/host/contract";
import { BUZZ } from "@repo/ui-native";
import type { QueryClient } from "@tanstack/react-query";
import { appStateQuery } from "../host/app-state-query.js";
import type { Write } from "../use-write.js";
import {
  dropUndelivered,
  keepUndelivered,
  undeliveredLine,
  undeliveredOnItem,
} from "./undelivered.js";

export function refusedWords(failure: AgentCallFailure): string {
  if (failure === AGENT_CALL_FAILURE.NOT_FOUND) return "This agent no longer exists.";

  if (failure === AGENT_CALL_FAILURE.UNANSWERED) return "No answer came back. Try again.";

  return "The message could not be sent. Try again.";
}

type RefusedInboxSend = Extract<
  AppRefusedMessageSend,
  { readonly kind: typeof QUEUED_MESSAGE_SEND_KIND.INBOX_MESSAGE }
>;

export function undeliveredOfRefused(send: RefusedInboxSend): UndeliveredReply {
  return {
    key: send.key,
    taskId: send.taskId,
    itemId: send.itemId,
    text: send.text,
    attachments: send.attachments ?? [],
    files: send.attachments?.length ?? 0,
    ...(send.answers === undefined ? undefined : { answers: send.answers }),
    ...(send.revision === undefined ? undefined : { revision: send.revision }),
    at: send.at,
    why: refusedWords(send.failure),
    failed: {
      failure: send.failure,
      ...(send.cause === undefined ? undefined : { cause: send.cause }),
    },
  };
}

export function retryLineOf(
  state: AppStateSnapshot | undefined,
  key: string,
): UndeliveredReply | undefined {
  const kept = undeliveredLine(key);

  if (kept !== undefined || state === undefined) return kept;

  for (const send of selectRefusedMessageSends(state)) {
    if (send.kind === QUEUED_MESSAGE_SEND_KIND.INBOX_MESSAGE && send.key === key)
      return undeliveredOfRefused(send);
  }

  return undefined;
}

interface InboxSendWith {
  readonly acts: ActPortClient;
  readonly write: Write;
  readonly readerId: string | undefined;
}

type SentLine = Omit<UndeliveredReply, "why" | "failed">;

type Refused = (words: string, heard: boolean) => void;

function wasHeard(kind: FailureKind, failure: AgentCallFailure | undefined): boolean {
  return kind === FAILURE_KIND.REFUSED && failure !== AGENT_CALL_FAILURE.UNANSWERED;
}

function dropAnswersTo(itemId: string, askId: string | undefined): void {
  if (askId === undefined) return;

  for (const line of undeliveredOnItem(itemId)) {
    if (line.answers?.ask === askId && !undeliveredHoldsWords(line)) dropUndelivered(line.key);
  }
}

export function sendInboxReply(
  {
    acts,
    write,
    readerId,
    queryClient,
  }: InboxSendWith & { readonly queryClient: Pick<QueryClient, "getQueryData"> },
  line: SentLine,
  on: { readonly refused?: Refused; readonly done?: () => void } = {},
): Promise<boolean> {
  const { key, itemId, text, attachments, answers, revision } = line;

  const isQueued = () => {
    const state = queryClient.getQueryData(appStateQuery.queryKey);

    return state !== undefined && selectQueuedMessageSends(state).some((each) => each.key === key);
  };

  return write(
    () =>
      acts[ACT_KIND.AGENTS_INBOX_MESSAGE]({
        itemId,
        text,
        ...(attachments.length === 0 ? undefined : { attachments: [...attachments] }),
        ...(answers === undefined ? undefined : { answers }),
        ...(revision === undefined ? undefined : { revision }),
        clientKey: key,
      }),
    {
      refused: (answer) => ("failure" in answer ? refusedWords(answer.failure) : undefined),
      unanswered: refusedWords(AGENT_CALL_FAILURE.UNANSWERED),
      inPlace: (words, _noticed, { kind, answer }) => {
        const refused = answer !== undefined && "failure" in answer ? answer : undefined;
        const heard = wasHeard(kind, refused?.failure);
        on.refused?.(words, heard);

        if (!heard && isQueued()) {
          dropUndelivered(key);

          return;
        }

        if (readerId === undefined) return;
        keepUndelivered(readerId, {
          ...line,
          why: heard ? words : UNHEARD_UNDELIVERED,
          failed:
            refused === undefined
              ? undefined
              : {
                  failure: refused.failure,
                  ...(refused.cause === undefined ? undefined : { cause: refused.cause }),
                },
        });
      },
      went: answers === undefined ? BUZZ.LIGHT : BUZZ.SUCCESS,
      done: () => {
        dropUndelivered(key);
        dropAnswersTo(itemId, answers?.ask);
        on.done?.();
      },
    },
  );
}

const starting = new Map<string, string>();

export function startUnderWay(itemId: string): boolean {
  return starting.has(itemId);
}

export function clearStarts(): void {
  starting.clear();
}

export async function sendInboxStart(
  { acts, write, readerId }: InboxSendWith,
  from: { readonly agentId: string; readonly workspaceId: string | undefined },
  line: Omit<SentLine, "startsThread" | "answers" | "revision">,
  on: {
    readonly refused?: Refused;
    readonly ended?: (startedId: string | undefined) => void;
  } = {},
): Promise<boolean> {
  const { key, taskId, itemId, text, attachments } = line;
  const { agentId, workspaceId } = from;

  if (starting.has(itemId)) return false;
  starting.set(itemId, key);
  let startedId: string | undefined;

  const went = await write(
    () =>
      acts[ACT_KIND.AGENTS_INBOX_START]({
        agentId,
        text,
        ...(attachments.length === 0 ? undefined : { attachments: [...attachments] }),
        clientKey: key,
        ...(workspaceId === undefined ? undefined : { from: { itemId, workspaceId, taskId } }),
      }).then((answer) => {
        if (!("failure" in answer)) startedId = answer.item.id;

        return answer;
      }),
    {
      refused: (answer) => ("failure" in answer ? refusedWords(answer.failure) : undefined),
      unanswered: refusedWords(AGENT_CALL_FAILURE.UNANSWERED),
      inPlace: (words, _noticed, { kind, answer }) => {
        const refused = answer !== undefined && "failure" in answer ? answer : undefined;
        const heard = wasHeard(kind, refused?.failure);
        on.refused?.(words, heard);

        if (readerId === undefined) return;
        keepUndelivered(readerId, {
          ...line,
          why: heard ? words : UNHEARD_UNDELIVERED,
          startsThread: true,
        });
      },
      went: BUZZ.SUCCESS,
      done: () => dropUndelivered(key),
    },
  );

  if (starting.get(itemId) === key) {
    starting.delete(itemId);
    on.ended?.(went ? startedId : undefined);
  }

  return went;
}
