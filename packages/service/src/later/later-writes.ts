import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { LATER_SUBJECT as STORED_SUBJECT } from "@repo/database/later-vocabulary";
import { transactionArmingDueChecks } from "@repo/database/models/due-checks";
import {
  completeLaterItem,
  putLaterItem,
  readLaterItemHolder,
  remindLaterItem,
  removeLaterItem,
  type LaterSubject as StoredSubject,
  uncompleteLaterItem,
} from "@repo/database/models/later-items";
import { writeReceiptKept } from "@repo/database/models/write-receipts";
import {
  LATER_SUBJECT,
  type LaterChangeRequest,
  type LaterPutRequest,
  type LaterSubject,
  type LaterSubjectKind,
  type LaterWritten,
} from "@repo/features/later-wire";
import { isUuid } from "@repo/wire";
import { Effect, Option } from "effect";
import { ownRowOfClientId } from "../http/client-id.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { refreshLiveActivitiesAfterResponse } from "../push/live-activities.js";
import { reachedMessageId, readLaterRow, readLaterRowOf } from "./later-store.js";

type SubjectOf<Kind extends LaterSubjectKind> = Extract<LaterSubject, { readonly kind: Kind }>;

type StoredSubjectOf = {
  readonly [Kind in LaterSubjectKind]: (
    db: MemberDatabase,
    subject: SubjectOf<Kind>,
  ) => Effect.Effect<Option.Option<StoredSubject>, HostedRefusal, DatabaseServices>;
};

interface LaterRemoved {
  readonly id: string;
  readonly txid?: string;
}

const STORED_SUBJECT_OF: StoredSubjectOf = {
  [LATER_SUBJECT.MESSAGE]: (db, subject) => {
    const ids = "chatId" in subject ? [subject.agentId] : [subject.itemId, subject.messageId];

    if (!ids.every(isUuid)) return Effect.succeed(Option.none());

    return Effect.map(
      hostedStoreOrUnavailable(reachedMessageId(db, subject)),
      Option.map((messageId) => ({ kind: STORED_SUBJECT.MESSAGE, messageId })),
    );
  },
};

const storedSubject = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  subject: LaterSubject,
) {
  const stored = yield* STORED_SUBJECT_OF[subject.kind](db, subject);

  if (Option.isNone(stored)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return stored.value;
});

const reachedRow = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  id: string,
  txid?: string,
) {
  const row = yield* hostedStoreOrUnavailable(readLaterRow(db, id));

  if (Option.isNone(row)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return { item: row.value, ...(txid === undefined ? undefined : { txid }) } satisfies LaterWritten;
});

function writtenWithReceipt<A, R>(db: MemberDatabase, write: Effect.Effect<A, StoreFailure, R>) {
  return Effect.tap(
    hostedStoreOrUnavailable(transactionArmingDueChecks(Effect.tap(write, () => writeReceiptKept))),
    () => refreshLiveActivitiesAfterResponse([db.userId]),
  );
}

function instantOf(at: number | null): Date | null {
  return at === null ? null : new Date(at);
}

export const putLater = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  { id, subject, remindAt }: LaterPutRequest,
) {
  const stored = yield* storedSubject(db, subject);

  if (id !== undefined) {
    yield* ownRowOfClientId(
      hostedStoreOrUnavailable(readLaterItemHolder(id)),
      (holder) => holder.userId === db.userId && holder.messageId === stored.messageId,
    );
  }

  const put = yield* writtenWithReceipt(db, putLaterItem(db, stored, instantOf(remindAt), id));

  return yield* reachedRow(db, put.id, put.txid);
});

const changedRow = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  id: string,
  change: LaterChangeRequest,
) {
  const reminded =
    change.remindAt === undefined
      ? undefined
      : yield* remindLaterItem(db, id, instantOf(change.remindAt));

  const completed =
    change.completed === undefined
      ? undefined
      : yield* change.completed ? completeLaterItem(db, id) : uncompleteLaterItem(db, id);

  return completed ?? reminded;
});

export const changeLater = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  id: string,
  change: LaterChangeRequest,
) {
  yield* reachedRow(db, id);

  const txid = yield* writtenWithReceipt(db, changedRow(db, id, change));

  return yield* reachedRow(db, id, txid);
});

export const removeLater = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  id: string,
) {
  yield* reachedRow(db, id);
  const txid = yield* writtenWithReceipt(db, removeLaterItem(db, id));

  return { id, ...(txid === undefined ? undefined : { txid }) } satisfies LaterRemoved;
});

export const laterRowOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  subject: LaterSubject,
) {
  const stored = yield* storedSubject(db, subject);

  return yield* hostedStoreOrUnavailable(readLaterRowOf(db, stored));
});
