import type { AgentCallFailure } from "./agent-view.js";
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

export type UnsentSendKind = (typeof UNSENT_SEND_KIND)[keyof typeof UNSENT_SEND_KIND];

export interface QueuedInboxSendInput {
  readonly kind: typeof UNSENT_SEND_KIND.INBOX_MESSAGE;
  readonly key: string;
  readonly itemId: string;
  readonly taskId: string | null;
  readonly text: string;
  readonly answers?: InboxAnswers | undefined;
  readonly revision?: number | undefined;
  readonly at: number;
}

export interface QueuedChatSendInput {
  readonly kind: typeof UNSENT_SEND_KIND.CHAT_SEND;
  readonly key: string;
  readonly agentId: string;
  readonly text: string;
  readonly threadRoot?: string | undefined;
  readonly broadcast?: boolean | undefined;
  readonly at: number;
}

export type QueuedSendInput = QueuedInboxSendInput | QueuedChatSendInput;

export type RefusedSendInput = QueuedSendInput & {
  readonly failure: AgentCallFailure;
  readonly cause?: FailureFacts | undefined;
};

interface UnsentSendBase {
  readonly key: string;
  readonly state: UnsentSendState;
  readonly text: string;
  readonly at: number;
  readonly why?: string | undefined;
  readonly failed?: UndeliveredFailure | undefined;
}

export interface UnsentInboxSend extends UnsentSendBase {
  readonly kind: typeof UNSENT_SEND_KIND.INBOX_MESSAGE;
  readonly itemId: string;
  readonly taskId: string | null;
  readonly answers?: InboxAnswers | undefined;
  readonly revision?: number | undefined;
  readonly files: number;
  readonly filesLost: boolean;
  readonly startsThread?: true | undefined;
}

export interface UnsentChatSend extends UnsentSendBase {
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
  readonly refusedWhy: (failure: AgentCallFailure) => string;
}

export interface UnsentSendsSummary {
  readonly queued: readonly UnsentSend[];
  readonly failed: readonly UnsentSend[];
  readonly all: readonly UnsentSend[];
  readonly queuedCount: number;
  readonly failedCount: number;
  readonly totalCount: number;
  readonly queuedInboxCount: number;
  readonly queuedCatchUpCount: number;
}

export const EMPTY_UNSENT_SENDS: UnsentSendsSummary = {
  queued: [],
  failed: [],
  all: [],
  queuedCount: 0,
  failedCount: 0,
  totalCount: 0,
  queuedInboxCount: 0,
  queuedCatchUpCount: 0,
};

function queuedSendOf(entry: QueuedSendInput): UnsentSend {
  if (entry.kind === UNSENT_SEND_KIND.CHAT_SEND) {
    return {
      kind: UNSENT_SEND_KIND.CHAT_SEND,
      key: entry.key,
      state: UNSENT_SEND_STATE.QUEUED,
      agentId: entry.agentId,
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
    text: entry.text,
    ...(entry.answers === undefined ? undefined : { answers: entry.answers }),
    ...(entry.revision === undefined ? undefined : { revision: entry.revision }),
    files: 0,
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
  refusedWhy: (failure: AgentCallFailure) => string,
): UnsentSend {
  const failed: UndeliveredFailure = {
    failure: entry.failure,
    ...(entry.cause === undefined ? undefined : { cause: entry.cause }),
  };

  const why = refusedWhy(entry.failure);

  if (entry.kind === UNSENT_SEND_KIND.CHAT_SEND) {
    return {
      kind: UNSENT_SEND_KIND.CHAT_SEND,
      key: entry.key,
      state: UNSENT_SEND_STATE.FAILED,
      agentId: entry.agentId,
      text: entry.text,
      ...(entry.threadRoot === undefined ? undefined : { threadRoot: entry.threadRoot }),
      ...(entry.broadcast === undefined ? undefined : { broadcast: entry.broadcast }),
      at: entry.at,
      why,
      failed,
    };
  }

  return {
    kind: UNSENT_SEND_KIND.INBOX_MESSAGE,
    key: entry.key,
    state: UNSENT_SEND_STATE.FAILED,
    itemId: entry.itemId,
    taskId: entry.taskId,
    text: entry.text,
    ...(entry.answers === undefined ? undefined : { answers: entry.answers }),
    ...(entry.revision === undefined ? undefined : { revision: entry.revision }),
    files: 0,
    filesLost: false,
    at: entry.at,
    why,
    failed,
  };
}

export function unsentSendsOf({
  queued,
  refused = [],
  undelivered = [],
  refusedWhy,
}: UnsentSendsInput): UnsentSendsSummary {
  if (queued.length === 0 && refused.length === 0 && undelivered.length === 0) {
    return EMPTY_UNSENT_SENDS;
  }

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

  let queuedInboxCount = 0;
  let queuedCatchUpCount = 0;

  for (const entry of queuedList) {
    if (entry.kind !== UNSENT_SEND_KIND.INBOX_MESSAGE) continue;
    queuedInboxCount += 1;

    if (entry.answers !== undefined) queuedCatchUpCount += 1;
  }

  return {
    queued: queuedList,
    failed: failedList,
    all,
    queuedCount: queuedList.length,
    failedCount: failedList.length,
    totalCount: all.length,
    queuedInboxCount,
    queuedCatchUpCount,
  };
}
