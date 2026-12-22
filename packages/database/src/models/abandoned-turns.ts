import { RUN_EVENT, RUN_STATUS, TURN_FAILURE } from "@repo/features/turn-run";
import { sessionKey } from "@repo/runtime/vocabulary";
import { TURN_OPEN, TURN_STATUS } from "@repo/wire";
import { and, asc, eq, inArray } from "drizzle-orm";
import { Effect, Result, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { conversations, turns } from "../schemas/storage.js";
import { CONVERSATION_KIND } from "../storage-vocabulary.js";
import { dropNativeProjectionTurns } from "./native-projection-store.js";
import { STORE_WRITE_EFFECT, type StoreWriter } from "./writer.js";

const LostTurnSchema = Schema.Struct({
  id: Schema.String,
  userId: Schema.String,
  conversationId: Schema.String,
  attempt: Schema.Number,
});

const AbandonedTurnRowSchema = Schema.Struct({
  ...LostTurnSchema.fields,
  status: Schema.String,
  cancelRequestedAt: Schema.NullOr(Schema.Date),
  waitsOnDevice: Schema.Boolean,
  leaseUntil: Schema.NullOr(Schema.Date),
});

const ABANDONED_TURN_COLUMNS = {
  id: turns.id,
  userId: turns.userId,
  conversationId: turns.conversationId,
  attempt: turns.attempt,
  status: turns.status,
  cancelRequestedAt: turns.cancelRequestedAt,
  waitsOnDevice: turns.waitsOnDevice,
  leaseUntil: turns.leaseUntil,
};

const TURN_CONVERSATION = eq(conversations.id, turns.conversationId);

export type LostTurn = typeof LostTurnSchema.Type;

export type LostTurnEnd =
  | { readonly status: typeof RUN_STATUS.CANCELED }
  | { readonly status: typeof RUN_STATUS.SUCCEEDED }
  | {
      readonly status: typeof RUN_STATUS.FAILED;
      readonly failure: typeof TURN_FAILURE.SESSION_ENDED;
      readonly failureDetail?: string;
    }
  | {
      readonly status: typeof RUN_STATUS.FAILED;
      readonly failure: LostRunnerFailure;
      readonly failureDetail: string;
    };

export type LostRunnerFailure =
  | typeof TURN_FAILURE.MODEL
  | typeof TURN_FAILURE.LINE_UNTAKEN
  | typeof TURN_FAILURE.NO_PROGRESS
  | typeof TURN_FAILURE.RUNNER_LOST
  | typeof TURN_FAILURE.DEADLINE
  | typeof TURN_FAILURE.PLAN_LIMIT
  | typeof TURN_FAILURE.SANDBOX;

export const RUNNER_LOST_DETAIL = "the agent's runner stopped before its turn ended";

const agentRunningTurns = SqlSchema.findAll({
  Request: Schema.Struct({ conversationId: Schema.String }),
  Result: AbandonedTurnRowSchema,
  execute: ({ conversationId }) =>
    Database.use((db) =>
      db
        .select(ABANDONED_TURN_COLUMNS)
        .from(turns)
        .innerJoin(conversations, TURN_CONVERSATION)
        .where(
          and(
            eq(turns.conversationId, conversationId),
            eq(conversations.kind, CONVERSATION_KIND.AGENT),
            inArray(turns.status, [...TURN_OPEN]),
          ),
        )
        .orderBy(asc(turns.queuedAt), asc(turns.id)),
    ),
});

const settledLost = (
  writer: Pick<StoreWriter, "consume">,
  turn: LostTurn,
  end: LostTurnEnd,
  now: number,
  lapsedAt?: number,
) =>
  Effect.gen(function* () {
    const written = yield* writer.consume(
      { userId: turn.userId, conversationId: turn.conversationId },
      {
        kind: RUN_EVENT.TURN_ENDED,
        conversationId: sessionKey(turn.conversationId),
        turnId: turn.id,
        sequence: 1,
        ...end,
        responseIds: [],
        at: now,
        attempt: turn.attempt,
        ...(lapsedAt === undefined ? undefined : { lapsedAt }),
      },
    );

    if (Result.isFailure(written)) {
      yield* Effect.logWarning(`a lost turn's settle was refused: ${written.failure.refusal}`).pipe(
        Effect.annotateLogs({ conversationId: turn.conversationId, turnId: turn.id }),
      );

      return false;
    }

    return written.success === STORE_WRITE_EFFECT.WRITTEN;
  });

export const settleEndedSessionTurn = /* @__PURE__ */ Effect.fn("web/settleEndedSessionTurn")(
  function* (
    writer: Pick<StoreWriter, "consume">,
    named: Omit<LostTurn, "attempt">,
    now: number,
  ): Effect.fn.Return<boolean, StoreFailure, DatabaseServices> {
    const open = (yield* agentRunningTurns({ conversationId: named.conversationId })).find(
      (turn) => turn.id === named.id,
    );

    if (open === undefined) return false;

    return yield* settledLost(
      writer,
      { ...named, attempt: open.attempt },
      { status: RUN_STATUS.FAILED, failure: TURN_FAILURE.SESSION_ENDED },
      now,
    );
  },
);

export const settleRunnerLostTurns = /* @__PURE__ */ Effect.fn("web/settleRunnerLostTurns")(
  function* (
    writer: Pick<StoreWriter, "consume">,
    conversationId: string,
    now: number,
    detail: string = RUNNER_LOST_DETAIL,
    only?: ReadonlySet<string>,
    failure: LostRunnerFailure | typeof TURN_FAILURE.SESSION_ENDED = TURN_FAILURE.MODEL,
  ): Effect.fn.Return<readonly string[], StoreFailure, DatabaseServices> {
    const running = yield* agentRunningTurns({ conversationId });
    const lost = only === undefined ? running : running.filter((turn) => only.has(turn.id));
    const failed: string[] = [];

    for (const { id, userId, attempt, cancelRequestedAt } of lost) {
      const turn = { id, userId, conversationId, attempt };

      const written = yield* settledLost(
        writer,
        turn,
        cancelRequestedAt === null
          ? { status: RUN_STATUS.FAILED, failure, failureDetail: detail }
          : { status: RUN_STATUS.CANCELED },
        now,
      );

      if (written && cancelRequestedAt === null) failed.push(turn.id);
    }

    yield* dropNativeProjectionTurns(
      conversationId,
      lost.map((turn) => turn.id),
    );

    return failed;
  },
);

export interface LapsedTurnEnd {
  readonly turn: LostTurn;
  readonly end: LostTurnEnd;
}

export const settleLapsedTurns = /* @__PURE__ */ Effect.fn("web/settleLapsedTurns")(function* (
  writer: Pick<StoreWriter, "consume">,
  conversationId: string,
  lapsed: readonly LapsedTurnEnd[],
  lapsedAt: number,
  now: number,
): Effect.fn.Return<readonly string[], StoreFailure, DatabaseServices> {
  const settled: string[] = [];

  for (const { turn, end } of lapsed) {
    if (yield* settledLost(writer, turn, end, now, lapsedAt)) settled.push(turn.id);
  }

  yield* dropNativeProjectionTurns(conversationId, settled);

  return settled;
});

export function turnRunningIn(
  conversationId: string,
): Effect.Effect<boolean, StoreFailure, DatabaseServices> {
  return Effect.map(agentRunningTurns({ conversationId }), (rows) =>
    rows.some((row) => row.status === TURN_STATUS.RUNNING),
  );
}

export function runningTurnIds(
  conversationId: string,
): Effect.Effect<readonly string[], StoreFailure, DatabaseServices> {
  return Effect.map(agentRunningTurns({ conversationId }), (rows) => rows.map((row) => row.id));
}

export function turnIdsLostWithDevice(
  conversationId: string,
  at: Date,
): Effect.Effect<readonly string[], StoreFailure, DatabaseServices> {
  return Effect.map(agentRunningTurns({ conversationId }), (rows) =>
    rows
      .filter((row) => !row.waitsOnDevice || (row.leaseUntil !== null && row.leaseUntil < at))
      .map((row) => row.id),
  );
}
