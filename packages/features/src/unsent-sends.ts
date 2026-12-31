import type { RefusedCall } from "./agent-refusal-words.js";
import type { FailureFacts } from "./failure-facts.js";
import { filesLost, type UndeliveredFailure, type UndeliveredReply } from "./inbox-undelivered.js";
import type { InboxAnswers } from "./inbox-wire.js";

export const UNSENT_SEND_STATE = {
  QUEUED: "queued",
  FAILED: "failed",
} as const;

export type UnsentSendState = (typeof UNSENT_SEND_STATE)[keyof typeof UNSENT_SEND_STATE];

export const UNSENT_SEND_KIND = {
  INBOX_MESSAGE: "inbox-message",
  CHAT_SEND: "chat-send",
} as const;

interface QueuedInboxSendInput {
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

interface QueuedChatSendInput {
  readonly kind: typeof UNSENT_SEND_KIND.CHAT_SEND;
  readonly key: string;
  readonly agentId: string;
  readonly workspaceId?: string | undefined;
  readonly text: string;
  readonly threadRoot?: string | undefined;
  readonly broadcast?: boolean | undefined;
  readonly at: number;
}

type QueuedSendInput = QueuedInboxSendInput | QueuedChatSendInput;

export type RefusedSendInput = QueuedSendInput &
  RefusedCall & {
    readonly cause?: FailureFacts | undefined;
  };

interface UnsentSendBase {
  readonly key: string;
  readonly state: UnsentSendState;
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
  readonly queued: readonly QueuedSendInput[];
  readonly refused?: readonly RefusedSendInput[] | undefined;
  readonly undelivered?: readonly UndeliveredReply[] | undefined;
  readonly refusedWhy: (send: RefusedSendInput) => string;
}

export interface UnsentSendsSummary {
  readonly queued: readonly UnsentSend[];
  readonly failed: readonly UnsentSend[];
  readonly all: readonly UnsentSend[];
  readonly totalCount: number;
}

function queuedSendOf(entry: QueuedSendInput): UnsentSend {
  if (entry.kind === UNSENT_SEND_KIND.CHAT_SEND) {
    return {
      kind: UNSENT_SEND_KIND.CHAT_SEND,
      key: entry.key,
      state: UNSENT_SEND_STATE.QUEUED,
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
    state: UNSENT_SEND_STATE.QUEUED,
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

function failedFromUndelivered(reply: UndeliveredReply): UnsentInboxSend {
  return {
    kind: UNSENT_SEND_KIND.INBOX_MESSAGE,
    key: reply.key,
    state: UNSENT_SEND_STATE.FAILED,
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

function failedFromRefused(
  entry: RefusedSendInput,
  refusedWhy: (send: RefusedSendInput) => string,
): UnsentSend {
  return {
    ...queuedSendOf(entry),
    state: UNSENT_SEND_STATE.FAILED,
    why: refusedWhy(entry),
    failed: {
      failure: entry.failure,
      ...(entry.cause === undefined ? undefined : { cause: entry.cause }),
    },
  };
}

export function unsentSendsOf({
  queued,
  refused = [],
  undelivered = [],
  refusedWhy,
}: UnsentSendsInput): UnsentSendsSummary {
  const queuedByKey = new Map<string, UnsentSend>();

  for (const entry of queued) {
    if (!queuedByKey.has(entry.key)) queuedByKey.set(entry.key, queuedSendOf(entry));
  }

  const queuedList = [...queuedByKey.values()].toSorted((one, other) => one.at - other.at);

  const failedByKey = new Map<string, UnsentSend>();

  for (const reply of undelivered) {
    if (!queuedByKey.has(reply.key) && !failedByKey.has(reply.key)) {
      failedByKey.set(reply.key, failedFromUndelivered(reply));
    }
  }

  for (const entry of refused) {
    if (!queuedByKey.has(entry.key) && !failedByKey.has(entry.key)) {
      failedByKey.set(entry.key, failedFromRefused(entry, refusedWhy));
    }
  }

  const failedList = [...failedByKey.values()].toSorted((one, other) => other.at - one.at);
  const all = [...failedList, ...queuedList];

  return {
    queued: queuedList,
    failed: failedList,
    all,
    totalCount: all.length,
  };
}
