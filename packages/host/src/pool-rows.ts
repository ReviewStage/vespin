import { FAILURE_FACT, type FailureFacts } from "@repo/features/failure-facts";
import type { LinkedMessageKey } from "@repo/features/message-preview-wire";
import type { Task } from "@repo/features/task-wire";
import { Schema } from "effect";
import { OWN_TRANSCRIPT } from "./app-state.js";
import type { CommentThreadRow } from "./description-comment-reads.js";
import type { DescriptionDraft } from "./description-drafts.js";
import type { PlacedInboxRow } from "./inbox-collections.js";
import type { ThreadMessage } from "./inbox-messages.js";
import type { DrawnManagerThread } from "./manager-threads-pool.js";
import type { PooledMessageQuotes } from "./message-quotes-read.js";
import type { PooledMessage } from "./messages-pool.js";
import type { PooledPage } from "./pages-kept.js";
import type { PooledRevisions } from "./revisions-kept.js";
import type { PooledTurn, TranscriptHeadRow } from "./turns-pool.js";

export { UNSEQUENCED } from "@repo/sync/store-contract";

export const POOL_KIND = {
  INBOX_THREAD: "inboxThread",
  INBOX_MESSAGE: "inboxMessage",
  MESSAGE: "message",
  DESCRIPTION_DRAFT: "descriptionDraft",
  TURN: "turn",
  MANAGER_THREAD: "managerThread",
  TRANSCRIPT_HEAD: "transcriptHead",
  TASK_RECORD: "taskRecord",
  COMMENT_THREAD: "commentThread",
  PAGE: "page",
  REVISION: "revision",
  MESSAGE_QUOTES: "messageQuotes",
} as const;

export type PoolKind = (typeof POOL_KIND)[keyof typeof POOL_KIND];

export const POOL_INDEX = {
  AGENT: "agent",
  TASK: "task",
  THREAD: "thread",
  ITEM: "item",
  CHAT: "chat",
  PINNED: "pinned",
  ATTENTION: "attention",
  WHOLE: "whole",
  PAGE: "page",
  OUTBOX: "outbox",
  HOLDER: "holder",
} as const;

export interface PoolKindRows {
  readonly [POOL_KIND.INBOX_THREAD]: PlacedInboxRow;
  readonly [POOL_KIND.INBOX_MESSAGE]: ThreadMessage;
  readonly [POOL_KIND.MESSAGE]: PooledMessage;
  readonly [POOL_KIND.DESCRIPTION_DRAFT]: DescriptionDraft;
  readonly [POOL_KIND.TURN]: PooledTurn;
  readonly [POOL_KIND.MANAGER_THREAD]: DrawnManagerThread;
  readonly [POOL_KIND.TRANSCRIPT_HEAD]: TranscriptHeadRow;
  readonly [POOL_KIND.TASK_RECORD]: Task;
  readonly [POOL_KIND.COMMENT_THREAD]: CommentThreadRow;
  readonly [POOL_KIND.PAGE]: PooledPage;
  readonly [POOL_KIND.REVISION]: PooledRevisions;
  readonly [POOL_KIND.MESSAGE_QUOTES]: PooledMessageQuotes;
}

export type PoolRow = PoolKindRows[PoolKind];

export const POOL_ROWS_SHOWN = { FEWEST: 1, MOST: 500 } as const;

export const OLDER_PAGE = { DONE: "done", MORE: "more" } as const;

export interface OlderUnread {
  readonly unread: FailureFacts;
}

export const PAGE_UNKEPT: OlderUnread = {
  unread: { _tag: FAILURE_FACT.LIVE_BROKEN, reason: "a page could not be kept" },
};

export type OlderPage = (typeof OLDER_PAGE)[keyof typeof OLDER_PAGE] | OlderUnread;

const inboxThreadKey = Schema.Struct({
  kind: Schema.Literal(POOL_KIND.INBOX_THREAD),
  index: Schema.Literals([
    POOL_INDEX.AGENT,
    POOL_INDEX.TASK,
    POOL_INDEX.ATTENTION,
    POOL_INDEX.WHOLE,
  ]),
  value: Schema.NonEmptyString,
});

const inboxMessageKey = Schema.Struct({
  kind: Schema.Literal(POOL_KIND.INBOX_MESSAGE),
  index: Schema.Literal(POOL_INDEX.THREAD),
  value: Schema.NonEmptyString,
});

const messageKey = Schema.Struct({
  kind: Schema.Literal(POOL_KIND.MESSAGE),
  index: Schema.Literals([POOL_INDEX.ITEM, POOL_INDEX.CHAT, POOL_INDEX.THREAD, POOL_INDEX.PINNED]),
  value: Schema.NonEmptyString,
});

export type MessagesIndex = (typeof messageKey.Type)["index"];

const outboxKey = Schema.Struct({
  kind: Schema.Literal(POOL_KIND.MESSAGE),
  index: Schema.Literal(POOL_INDEX.OUTBOX),
  value: Schema.NonEmptyString,
});

const descriptionDraftKey = Schema.Struct({
  kind: Schema.Literal(POOL_KIND.DESCRIPTION_DRAFT),
  index: Schema.Literals([POOL_INDEX.TASK, POOL_INDEX.WHOLE]),
  value: Schema.NonEmptyString,
});

const managerThreadKey = Schema.Struct({
  kind: Schema.Literal(POOL_KIND.MANAGER_THREAD),
  index: Schema.Literal(POOL_INDEX.WHOLE),
  value: Schema.NonEmptyString,
});

const transcriptHeadKey = Schema.Struct({
  kind: Schema.Literal(POOL_KIND.TRANSCRIPT_HEAD),
  index: Schema.Literal(POOL_INDEX.AGENT),
  value: Schema.NonEmptyString,
});

const taskRecordKey = Schema.Struct({
  kind: Schema.Literal(POOL_KIND.TASK_RECORD),
  index: Schema.Literal(POOL_INDEX.TASK),
  value: Schema.NonEmptyString,
});

const commentThreadKey = Schema.Struct({
  kind: Schema.Literal(POOL_KIND.COMMENT_THREAD),
  index: Schema.Literals([POOL_INDEX.TASK, POOL_INDEX.PAGE]),
  value: Schema.NonEmptyString,
});

const pageKey = Schema.Struct({
  kind: Schema.Literal(POOL_KIND.PAGE),
  index: Schema.Literals([POOL_INDEX.TASK, POOL_INDEX.AGENT]),
  value: Schema.NonEmptyString,
});

const revisionKey = Schema.Struct({
  kind: Schema.Literal(POOL_KIND.REVISION),
  index: Schema.Literal(POOL_INDEX.TASK),
  value: Schema.NonEmptyString,
});

const messageQuotesKey = Schema.Struct({
  kind: Schema.Literal(POOL_KIND.MESSAGE_QUOTES),
  index: Schema.Literal(POOL_INDEX.HOLDER),
  value: Schema.NonEmptyString,
});

const HOLDER_PARTED = "/";

export function messageQuotesKeyOf({ agentId, messageId }: LinkedMessageKey) {
  return {
    kind: POOL_KIND.MESSAGE_QUOTES,
    index: POOL_INDEX.HOLDER,
    value: `${agentId}${HOLDER_PARTED}${messageId}`,
  } satisfies typeof messageQuotesKey.Type;
}

export function quotesHolderOf(value: string): LinkedMessageKey {
  const parted = value.indexOf(HOLDER_PARTED);

  return { agentId: value.slice(0, parted), messageId: value.slice(parted + 1) };
}

const shownSchema = Schema.Int.check(
  Schema.isBetween({ minimum: POOL_ROWS_SHOWN.FEWEST, maximum: POOL_ROWS_SHOWN.MOST }),
);

export const poolRowsFollowSchema = Schema.Union([
  inboxThreadKey,
  inboxMessageKey,
  Schema.Struct({ ...messageKey.fields, shows: Schema.optional(shownSchema) }),
  outboxKey,
  descriptionDraftKey,
  Schema.Struct({ ...managerThreadKey.fields, shows: Schema.optional(shownSchema) }),
  transcriptHeadKey,
  taskRecordKey,
  commentThreadKey,
  pageKey,
  revisionKey,
  messageQuotesKey,
]);

export type PoolRowsFollow = typeof poolRowsFollowSchema.Type;

type Unshown<Follow> = Follow extends unknown ? Omit<Follow, "shows"> : never;

export type PoolRowsKey = Unshown<PoolRowsFollow>;

export const poolRowsOlderSchema = Schema.Union([messageKey, managerThreadKey]);

export const poolThreadKeySchema = Schema.Struct({
  agentId: Schema.NonEmptyString,
  root: Schema.NonEmptyString,
});

export type PoolThreadKey = typeof poolThreadKeySchema.Type;

export const poolTurnsKeySchema = Schema.Struct({
  agentId: Schema.NonEmptyString,
  call: Schema.optionalKey(
    Schema.NonEmptyString.check(Schema.makeFilter((call) => call !== OWN_TRANSCRIPT)),
  ),
});

export type PoolTurnsKey = typeof poolTurnsKeySchema.Type;

export const poolTurnsFollowSchema = Schema.Struct({
  ...poolTurnsKeySchema.fields,
  shows: Schema.optional(shownSchema),
});

export type PoolTurnsFollow = typeof poolTurnsFollowSchema.Type;

export type PoolRowsOlder = typeof poolRowsOlderSchema.Type;

export type PoolKindIndex<Kind extends PoolKind> = Extract<
  PoolRowsKey,
  { readonly kind: Kind }
>["index"];
