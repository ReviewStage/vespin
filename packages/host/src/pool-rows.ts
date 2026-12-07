import { Schema } from "effect";
import type { PlacedInboxRow } from "./inbox-collections.js";
import type { ThreadMessage } from "./inbox-messages.js";
import type { PooledMessage } from "./messages-pool.js";

export const POOL_KIND = {
  INBOX_THREAD: "inboxThread",
  INBOX_MESSAGE: "inboxMessage",
  MESSAGE: "message",
} as const;

export type PoolKind = (typeof POOL_KIND)[keyof typeof POOL_KIND];

export const POOL_INDEX = {
  AGENT: "agent",
  TASK: "task",
  THREAD: "thread",
  ITEM: "item",
  CHAT: "chat",
  PINNED: "pinned",
} as const;

export interface PoolKindRows {
  readonly [POOL_KIND.INBOX_THREAD]: PlacedInboxRow;
  readonly [POOL_KIND.INBOX_MESSAGE]: ThreadMessage;
  readonly [POOL_KIND.MESSAGE]: PooledMessage;
}

export type PoolRow = PoolKindRows[PoolKind];

export const poolRowsKeySchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal(POOL_KIND.INBOX_THREAD),
    index: Schema.Literals([POOL_INDEX.AGENT, POOL_INDEX.TASK]),
    value: Schema.NonEmptyString,
  }),
  Schema.Struct({
    kind: Schema.Literal(POOL_KIND.INBOX_MESSAGE),
    index: Schema.Literal(POOL_INDEX.THREAD),
    value: Schema.NonEmptyString,
  }),
  Schema.Struct({
    kind: Schema.Literal(POOL_KIND.MESSAGE),
    index: Schema.Literals([
      POOL_INDEX.ITEM,
      POOL_INDEX.CHAT,
      POOL_INDEX.THREAD,
      POOL_INDEX.PINNED,
    ]),
    value: Schema.NonEmptyString,
  }),
]);

export type PoolRowsKey = typeof poolRowsKeySchema.Type;

export type PoolKindIndex<Kind extends PoolKind> = Extract<
  PoolRowsKey,
  { readonly kind: Kind }
>["index"];
