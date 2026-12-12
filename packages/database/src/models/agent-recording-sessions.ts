import {
  RECORDING_LIMITS,
  type RecordingMark,
  type RecordingMarkInput,
  recordingMarksReadSchema,
  recordingMarksSchema,
} from "@repo/features/recording-wire";
import { and, eq } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { agentRecordingSession } from "../schemas/agent-recording-session.js";
import { InstantColumnSchema } from "./columns.js";

type RecordingSessionEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const SessionRowSchema = Schema.Struct({
  machineId: Schema.NullOr(Schema.String),
  startedAt: InstantColumnSchema,
  marks: recordingMarksReadSchema,
});

const upsertSession = SqlSchema.void({
  Request: Schema.Struct({
    conversationId: Schema.String,
    machineId: Schema.NullOr(Schema.String),
    startedAt: Schema.Date,
  }),
  execute: ({ conversationId, machineId, startedAt }) =>
    Database.use((db) =>
      db
        .insert(agentRecordingSession)
        .values({ conversationId, machineId, startedAt, marks: [] })
        .onConflictDoUpdate({
          target: agentRecordingSession.conversationId,
          set: { machineId, startedAt, marks: [] },
        }),
    ),
});

const findSession = SqlSchema.findOneOption({
  Request: Schema.Struct({ conversationId: Schema.String }),
  Result: SessionRowSchema,
  execute: ({ conversationId }) =>
    Database.use((db) =>
      db
        .select({
          machineId: agentRecordingSession.machineId,
          startedAt: agentRecordingSession.startedAt,
          marks: agentRecordingSession.marks,
        })
        .from(agentRecordingSession)
        .where(eq(agentRecordingSession.conversationId, conversationId)),
    ),
});

const saveSessionMarks = SqlSchema.void({
  Request: Schema.Struct({
    conversationId: Schema.String,
    marks: recordingMarksSchema,
  }),
  execute: ({ conversationId, marks }) =>
    Database.use((db) =>
      db
        .update(agentRecordingSession)
        .set({ marks })
        .where(eq(agentRecordingSession.conversationId, conversationId)),
    ),
});

const deleteSession = SqlSchema.findOneOption({
  Request: Schema.Struct({ conversationId: Schema.String }),
  Result: SessionRowSchema,
  execute: ({ conversationId }) =>
    Database.use((db) =>
      db
        .delete(agentRecordingSession)
        .where(eq(agentRecordingSession.conversationId, conversationId))
        .returning({
          machineId: agentRecordingSession.machineId,
          startedAt: agentRecordingSession.startedAt,
          marks: agentRecordingSession.marks,
        }),
    ),
});

const deleteSessionForMachine = SqlSchema.findOneOption({
  Request: Schema.Struct({ conversationId: Schema.String, machineId: Schema.String }),
  Result: SessionRowSchema,
  execute: ({ conversationId, machineId }) =>
    Database.use((db) =>
      db
        .delete(agentRecordingSession)
        .where(
          and(
            eq(agentRecordingSession.conversationId, conversationId),
            eq(agentRecordingSession.machineId, machineId),
          ),
        )
        .returning({
          machineId: agentRecordingSession.machineId,
          startedAt: agentRecordingSession.startedAt,
          marks: agentRecordingSession.marks,
        }),
    ),
});

export function startRecordingSession(
  conversationId: string,
  machineId: string | undefined,
  startedAt: Date,
): RecordingSessionEffect<void> {
  return upsertSession({ conversationId, machineId: machineId ?? null, startedAt });
}

export function appendRecordingMark(
  conversationId: string,
  input: RecordingMarkInput,
  now: Date,
): RecordingSessionEffect<Option.Option<RecordingMark>> {
  return Effect.gen(function* () {
    const found = yield* findSession({ conversationId });

    if (Option.isNone(found)) return Option.none();
    const { startedAt, marks } = found.value;
    const timeMs = Math.max(0, now.getTime() - startedAt.getTime());
    const mark: RecordingMark = { ...input, timeMs };

    if (marks.length < RECORDING_LIMITS.MAX_MARKS) {
      yield* saveSessionMarks({ conversationId, marks: [...marks, mark] });
    }

    return Option.some(mark);
  });
}

export function takeRecordingSessionMarks(
  conversationId: string,
  machineId?: string,
): RecordingSessionEffect<readonly RecordingMark[]> {
  const deleted =
    machineId === undefined
      ? deleteSession({ conversationId })
      : deleteSessionForMachine({ conversationId, machineId });

  return Effect.map(deleted, (row) => (Option.isSome(row) ? row.value.marks : []));
}

export function clearRecordingSession(conversationId: string): RecordingSessionEffect<void> {
  return Effect.asVoid(deleteSession({ conversationId }));
}
