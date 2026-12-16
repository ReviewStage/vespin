import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { LATER_SUBJECT as STORED_SUBJECT } from "@repo/database/later-vocabulary";
import { transactionArmingDueChecks } from "@repo/database/models/due-checks";
import {
  completeLaterItem,
  putLaterItem,
  remindLaterItem,
  removeLaterItem,
  type LaterSubject as StoredSubject,
  uncompleteLaterItem,
} from "@repo/database/models/later-items";
import { writeReceiptKept } from "@repo/database/models/write-receipts";
import {
  LATER_SUBJECT,
  type LaterChangeRequest,
  type LaterRow,
  type LaterSubject,
  type LaterSubjectKind,
  type LaterWritten,
} from "@repo/features/later-wire";
import { isUuid } from "@repo/wire";
import { Effect, Option } from "effect";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { refreshLiveActivitiesAfterResponse } from "../push/live-activities.js";
import { reachedMessageId, readLaterRow, readLaterRowOf, readLaterRows } from "./later-store.js";

type SubjectOf<Kind extends LaterSubjectKind> = Extract<LaterSubject, { readonly kind: Kind }>;

type StoredSubjectOf = {
  readonly [Kind in LaterSubjectKind]: (
    userId: string,
    subject: SubjectOf<Kind>,
  ) => Effect.Effect<Option.Option<StoredSubject>, HostedRefusal, DatabaseServices>;
};

interface LaterRemoved {
  readonly id: string;
  readonly txid?: string;
}

const STORED_SUBJECT_OF: StoredSubjectOf = {
  [LATER_SUBJECT.MESSAGE]: (userId, subject) => {
    const ids = "chatId" in subject ? [subject.agentId] : [subject.itemId, subject.messageId];

    if (!ids.every(isUuid)) return Effect.succeed(Option.none());

    return Effect.map(
      hostedStoreOrUnavailable(reachedMessageId(userId, subject)),
      Option.map((messageId) => ({ kind: STORED_SUBJECT.MESSAGE, messageId })),
    );
  },
};

const storedSubject = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  subject: LaterSubject,
) {
  const stored = yield* STORED_SUBJECT_OF[subject.kind](userId, subject);

  if (Option.isNone(stored)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return stored.value;
});

const reachedRow = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  id: string,
  txid?: string,
) {
  const row = yield* hostedStoreOrUnavailable(readLaterRow(userId, id));

  if (Option.isNone(row)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return { item: row.value, ...(txid === undefined ? undefined : { txid }) } satisfies LaterWritten;
});

function writtenWithReceipt<A, R>(userId: string, write: Effect.Effect<A, StoreFailure, R>) {
  return Effect.tap(
    hostedStoreOrUnavailable(transactionArmingDueChecks(Effect.tap(write, () => writeReceiptKept))),
    () => refreshLiveActivitiesAfterResponse([userId]),
  );
}

function instantOf(at: number | null): Date | null {
  return at === null ? null : new Date(at);
}

export const putLater = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  subject: LaterSubject,
  remindAt: number | null,
) {
  const stored = yield* storedSubject(userId, subject);
  const put = yield* writtenWithReceipt(userId, putLaterItem(userId, stored, instantOf(remindAt)));

  return yield* reachedRow(userId, put.id, put.txid);
});

const changedRow = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  id: string,
  change: LaterChangeRequest,
) {
  const reminded =
    change.remindAt === undefined
      ? undefined
      : yield* remindLaterItem(userId, id, instantOf(change.remindAt));

  const completed =
    change.completed === undefined
      ? undefined
      : yield* change.completed ? completeLaterItem(userId, id) : uncompleteLaterItem(userId, id);

  return completed ?? reminded;
});

export const changeLater = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  id: string,
  change: LaterChangeRequest,
) {
  yield* reachedRow(userId, id);

  const txid = yield* writtenWithReceipt(userId, changedRow(userId, id, change));

  return yield* reachedRow(userId, id, txid);
});

export const removeLater = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  id: string,
) {
  yield* reachedRow(userId, id);
  const txid = yield* writtenWithReceipt(userId, removeLaterItem(userId, id));

  return { id, ...(txid === undefined ? undefined : { txid }) } satisfies LaterRemoved;
});

export const laterRowOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  subject: LaterSubject,
) {
  const stored = yield* storedSubject(userId, subject);

  return yield* hostedStoreOrUnavailable(readLaterRowOf(userId, stored));
});

export function laterRows(
  userId: string,
): Effect.Effect<readonly LaterRow[], HostedRefusal, DatabaseServices> {
  return hostedStoreOrUnavailable(readLaterRows(userId));
}
