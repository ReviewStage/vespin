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
  pathUuid,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted, writeReceiptMiddleware } from "../orpc/base.js";
import { reachedMessageId, readLaterRow } from "./later-store.js";

export interface LaterProcedureSeams {
  resolveUserId: UserIdResolver;
}

type SubjectOf<Kind extends LaterSubjectKind> = Extract<LaterSubject, { readonly kind: Kind }>;

type StoredSubjectOf = {
  readonly [Kind in LaterSubjectKind]: (
    userId: string,
    subject: SubjectOf<Kind>,
  ) => Effect.Effect<Option.Option<StoredSubject>, HostedRefusal, DatabaseServices>;
};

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

function writtenWithReceipt<A, R>(write: Effect.Effect<A, StoreFailure, R>) {
  return hostedStoreOrUnavailable(
    transactionArmingDueChecks(Effect.tap(write, () => writeReceiptKept)),
  );
}

function instantOf(at: number | null): Date | null {
  return at === null ? null : new Date(at);
}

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

const changed = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  id: string,
  change: LaterChangeRequest,
) {
  yield* reachedRow(userId, id);

  const txid = yield* writtenWithReceipt(changedRow(userId, id, change));

  return yield* reachedRow(userId, id, txid);
});

export function laterProcedures(seams: LaterProcedureSeams) {
  const later = hosted.later.use(accountMiddleware(seams.resolveUserId));

  return {
    put: later.put.use(writeReceiptMiddleware).effect(function* ({ input, context }) {
      const subject = yield* storedSubject(context.userId, input.subject);

      const put = yield* writtenWithReceipt(
        putLaterItem(context.userId, subject, instantOf(input.remindAt)),
      );

      return yield* reachedRow(context.userId, put.id, put.txid);
    }),
    change: later.change.use(writeReceiptMiddleware).effect(function* ({ input, context }) {
      const id = yield* pathUuid(input.params.id);

      return yield* changed(context.userId, id, input.body);
    }),
    remove: later.remove.use(writeReceiptMiddleware).effect(function* ({ input, context }) {
      const id = yield* pathUuid(input.id);
      yield* reachedRow(context.userId, id);
      const txid = yield* writtenWithReceipt(removeLaterItem(context.userId, id));

      return { id, ...(txid === undefined ? undefined : { txid }) };
    }),
  };
}
