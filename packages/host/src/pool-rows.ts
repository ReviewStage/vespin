import { Schema } from "effect";
import type { PlacedInboxRow } from "./inbox-collections.js";
import type { ThreadMessage } from "./inbox-messages.js";

export const POOL_KIND = {
  INBOX_THREAD: "inboxThread",
  INBOX_MESSAGE: "inboxMessage",
} as const;

export type PoolKind = (typeof POOL_KIND)[keyof typeof POOL_KIND];

export const POOL_INDEX = {
  AGENT: "agent",
  TASK: "task",
  THREAD: "thread",
} as const;

export interface PoolKindRows {
  readonly [POOL_KIND.INBOX_THREAD]: PlacedInboxRow;
  readonly [POOL_KIND.INBOX_MESSAGE]: ThreadMessage;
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
]);

export type PoolRowsKey = typeof poolRowsKeySchema.Type;

export type PoolKindIndex<Kind extends PoolKind> = Extract<
  PoolRowsKey,
  { readonly kind: Kind }
>["index"];
