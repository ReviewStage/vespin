import type { RefusedCall } from "./agent-refusal-words.js";
import type { FailureFacts } from "./failure-facts.js";
import { filesLost, type UndeliveredFailure, type UndeliveredReply } from "./inbox-undelivered.js";
import type { InboxAnswers } from "./inbox-wire.js";

export const UNSENT_SEND_KIND = {
  INBOX_MESSAGE: "inbox-message",
  CHAT_SEND: "chat-send",
} as const;

interface InboxSendInput {
  readonly kind: typeof UNSENT_SEND_KIND.INBOX_MESSAGE;
  readonly key: string;
  readonly itemId: string;
  readonly taskId: string | null;
  readonly workspaceId?: string | undefined;
  readonly text: string;
  readonly attachments?: readonly unknown[] | undefined;
  readonly answers?: InboxAnswers | undefined;
  readonly revision?: number | undefined;
  readonly at: number;
}

interface ChatSendInput {
  readonly kind: typeof UNSENT_SEND_KIND.CHAT_SEND;
  readonly key: string;
  readonly agentId: string;
  readonly workspaceId?: string | undefined;
  readonly text: string;
  readonly threadRoot?: string | undefined;
  readonly broadcast?: boolean | undefined;
  readonly at: number;
}

type SendInput = InboxSendInput | ChatSendInput;

export type RefusedSendInput = SendInput &
  RefusedCall & {
    readonly cause?: FailureFacts | undefined;
  };

interface UnsentSendBase {
  readonly key: string;
  readonly workspaceId?: string | undefined;
  readonly text: string;
  readonly at: number;
  readonly why?: string | undefined;
  readonly failed?: UndeliveredFailure | undefined;
}

interface UnsentInboxSend extends UnsentSendBase {
  readonly kind: typeof UNSENT_SEND_KIND.INBOX_MESSAGE;
  readonly itemId: string;
  readonly taskId: string | null;
  readonly answers?: InboxAnswers | undefined;
  readonly revision?: number | undefined;
  readonly files: number;
  readonly filesLost: boolean;
  readonly startsThread?: true | undefined;
}

interface UnsentChatSend extends UnsentSendBase {
  readonly kind: typeof UNSENT_SEND_KIND.CHAT_SEND;
  readonly agentId: string;
  readonly threadRoot?: string | undefined;
  readonly broadcast?: boolean | undefined;
}

export type UnsentSend = UnsentInboxSend | UnsentChatSend;

export interface UnsentSendsInput {
  readonly refused?: readonly RefusedSendInput[] | undefined;
  readonly undelivered?: readonly UndeliveredReply[] | undefined;
  readonly refusedWhy: (send: RefusedSendInput) => string;
}

function sendOf(entry: SendInput): UnsentSend {
  if (entry.kind === UNSENT_SEND_KIND.CHAT_SEND) {
    return {
      kind: UNSENT_SEND_KIND.CHAT_SEND,
      key: entry.key,
      agentId: entry.agentId,
      ...(entry.workspaceId === undefined ? undefined : { workspaceId: entry.workspaceId }),
      text: entry.text,
      ...(entry.threadRoot === undefined ? undefined : { threadRoot: entry.threadRoot }),
      ...(entry.broadcast === undefined ? undefined : { broadcast: entry.broadcast }),
      at: entry.at,
    };
  }

  return {
    kind: UNSENT_SEND_KIND.INBOX_MESSAGE,
    key: entry.key,
    itemId: entry.itemId,
    taskId: entry.taskId,
    ...(entry.workspaceId === undefined ? undefined : { workspaceId: entry.workspaceId }),
    text: entry.text,
    ...(entry.answers === undefined ? undefined : { answers: entry.answers }),
    ...(entry.revision === undefined ? undefined : { revision: entry.revision }),
    files: entry.attachments?.length ?? 0,
    filesLost: false,
    at: entry.at,
  };
}

function unsentFromUndelivered(reply: UndeliveredReply): UnsentInboxSend {
  return {
    kind: UNSENT_SEND_KIND.INBOX_MESSAGE,
    key: reply.key,
    itemId: reply.itemId,
    taskId: reply.taskId,
    ...(reply.workspaceId === undefined ? undefined : { workspaceId: reply.workspaceId }),
    text: reply.text,
    ...(reply.answers === undefined ? undefined : { answers: reply.answers }),
    ...(reply.revision === undefined ? undefined : { revision: reply.revision }),
    files: reply.files,
    filesLost: filesLost(reply),
    ...(reply.startsThread === undefined ? undefined : { startsThread: reply.startsThread }),
    at: reply.at,
    why: reply.why,
    ...(reply.failed === undefined ? undefined : { failed: reply.failed }),
  };
}

function unsentFromRefused(
  entry: RefusedSendInput,
  refusedWhy: (send: RefusedSendInput) => string,
): UnsentSend {
  return {
    ...sendOf(entry),
    why: refusedWhy(entry),
    failed: {
      failure: entry.failure,
      ...(entry.cause === undefined ? undefined : { cause: entry.cause }),
    },
  };
}

export function unsentSendsOf({
  refused = [],
  undelivered = [],
  refusedWhy,
}: UnsentSendsInput): readonly UnsentSend[] {
  const byKey = new Map<string, UnsentSend>();

  for (const reply of undelivered) {
    if (!byKey.has(reply.key)) byKey.set(reply.key, unsentFromUndelivered(reply));
  }

  for (const entry of refused) {
    if (!byKey.has(entry.key)) byKey.set(entry.key, unsentFromRefused(entry, refusedWhy));
  }

  return [...byKey.values()].toSorted((one, other) => other.at - one.at);
}
