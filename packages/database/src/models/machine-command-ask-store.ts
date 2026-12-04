import {
  MACHINE_ASK_BOUNDS,
  MACHINE_ASK_DECISION,
  type MachineAskDecision,
  type MachineAskStandingAnswer,
  type MachineAskSubject,
  machineAskAppKey,
  machineAskDecisionSchema,
  machineAskSubjectSchema,
} from "@repo/features/machine-ask-wire";
import { MACHINE_COMMAND_MODE } from "@repo/features/machine-command-wire";
import {
  and,
  asc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { TXID_RETURNING } from "../core/txid.js";
import { device } from "../schemas/device.js";
import { machineCommand } from "../schemas/machine-command.js";
import { machineCommandAsk } from "../schemas/machine-command-ask.js";
import { changeMachine } from "./device-store.js";
import type { TaskStoreEffect } from "./task-store.js";

const AskKeySchema = Schema.Struct({ userId: Schema.String, id: Schema.String });

const DecisionSchema = Schema.NullOr(machineAskDecisionSchema);

const PostedRowSchema = Schema.Struct({
  ...AskKeySchema.fields,
  deviceId: Schema.String,
  subject: machineAskSubjectSchema,
  now: Schema.Date,
  expiresAt: Schema.Date,
});

const SUBJECT_APP = sql`coalesce(${machineCommandAsk.subject} -> 'app' ->> 'bundleId', ${machineCommandAsk.subject} -> 'app' ->> 'name')`;

function standing(standsAfter: Date): SQL {
  return gt(machineCommandAsk.askedAt, standsAfter);
}

const standsAfterOf = (now: Date) =>
  new Date(now.getTime() - MACHINE_ASK_BOUNDS.STANDS_SECONDS * 1000);

const nowStandsAfter = Effect.map(DateTime.nowAsDate, standsAfterOf);

function sameSubject(subject: MachineAskSubject): SQL {
  return "command" in subject
    ? sql`${machineCommandAsk.subject} ->> 'command' = ${subject.command}`
    : sql`${SUBJECT_APP} = ${machineAskAppKey(subject.app)}`;
}

const insertAsk = SqlSchema.findAll({
  Request: PostedRowSchema,
  Result: Schema.Struct({ agentId: Schema.NullOr(Schema.String) }),
  execute: (row) =>
    Database.use((db) =>
      db
        .insert(machineCommandAsk)
        .select((qb) =>
          qb
            .select({
              id: sql<string>`${machineCommand.id}`.as("id"),
              userId: sql<string>`${machineCommand.userId}`.as("user_id"),
              deviceId: sql<string>`${device.id}`.as("device_id"),
              agentId: sql<string | null>`${machineCommand.agentId}`.as("agent_id"),
              subject: sql<MachineAskSubject>`${JSON.stringify(row.subject)}::jsonb`.as("subject"),
              askedAt: sql<Date>`${row.now}::timestamptz`.as("asked_at"),
              expiresAt: sql<Date>`${row.expiresAt}::timestamptz`.as("expires_at"),
            })
            .from(machineCommand)
            .innerJoin(device, eq(device.id, row.deviceId))
            .where(
              and(
                eq(machineCommand.id, row.id),
                eq(machineCommand.userId, row.userId),
                isNotNull(machineCommand.claimedAt),
                or(isNull(machineCommand.deviceId), eq(machineCommand.deviceId, device.id)),
                eq(device.userId, row.userId),
                isNull(device.removedAt),
              ),
            ),
        )
        .onConflictDoNothing({ target: machineCommandAsk.id })
        .returning({ agentId: machineCommandAsk.agentId }),
    ),
});

const takeGrant = SqlSchema.findAll({
  Request: Schema.Struct({
    ...AskKeySchema.fields,
    deviceId: Schema.String,
    agentId: Schema.String,
    subject: machineAskSubjectSchema,
    standsAfter: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, id, deviceId, agentId, subject, standsAfter }) =>
    Database.use((db) =>
      db
        .delete(machineCommandAsk)
        .where(
          inArray(
            machineCommandAsk.id,
            db
              .select({ id: machineCommandAsk.id })
              .from(machineCommandAsk)
              .where(
                and(
                  eq(machineCommandAsk.userId, userId),
                  eq(machineCommandAsk.deviceId, deviceId),
                  eq(machineCommandAsk.agentId, agentId),
                  ne(machineCommandAsk.id, id),
                  isNotNull(machineCommandAsk.lapsedAt),
                  eq(machineCommandAsk.decision, MACHINE_ASK_DECISION.ALLOW_ONCE),
                  sameSubject(subject),
                  standing(standsAfter),
                ),
              )
              .orderBy(asc(machineCommandAsk.askedAt))
              .limit(1)
              .for("update", { skipLocked: true }),
          ),
        )
        .returning({ id: machineCommandAsk.id }),
    ),
});

const writeAnswer = SqlSchema.findAll({
  Request: Schema.Struct({
    ...AskKeySchema.fields,
    decision: machineAskDecisionSchema,
    note: Schema.NullOr(Schema.String),
    now: Schema.Date,
    lateBefore: Schema.Date,
    standsAfter: Schema.Date,
  }),
  Result: Schema.Struct({
    decision: machineAskDecisionSchema,
    note: Schema.NullOr(Schema.String),
    deviceId: Schema.String,
    agentId: Schema.NullOr(Schema.String),
    subject: machineAskSubjectSchema,
    late: Schema.Boolean,
    txid: Schema.String,
  }),
  execute: ({ userId, id, decision, note, now, lateBefore, standsAfter }) =>
    Database.use((db) =>
      db
        .update(machineCommandAsk)
        .set({
          decision,
          note,
          lapsedAt: sql`coalesce(${machineCommandAsk.lapsedAt}, case when ${machineCommandAsk.expiresAt} < ${lateBefore}::timestamptz then ${now}::timestamptz end)`,
        })
        .where(
          and(
            eq(machineCommandAsk.id, id),
            eq(machineCommandAsk.userId, userId),
            isNull(machineCommandAsk.decision),
            standing(standsAfter),
          ),
        )
        .returning({
          decision: machineCommandAsk.decision,
          note: machineCommandAsk.note,
          deviceId: machineCommandAsk.deviceId,
          agentId: machineCommandAsk.agentId,
          subject: machineCommandAsk.subject,
          late: sql<boolean>`${machineCommandAsk.lapsedAt} is not null`,
          ...TXID_RETURNING,
        }),
    ),
});

const writeLapse = SqlSchema.findAll({
  Request: Schema.Struct({ ...AskKeySchema.fields, now: Schema.Date }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, id, now }) =>
    Database.use((db) =>
      db
        .update(machineCommandAsk)
        .set({ lapsedAt: now })
        .where(
          and(
            eq(machineCommandAsk.id, id),
            eq(machineCommandAsk.userId, userId),
            isNull(machineCommandAsk.decision),
          ),
        )
        .returning({ id: machineCommandAsk.id }),
    ),
});

const StandingKeySchema = Schema.Struct({ ...AskKeySchema.fields, standsAfter: Schema.Date });

const findAnswer = SqlSchema.findOneOption({
  Request: StandingKeySchema,
  Result: Schema.Struct({ decision: DecisionSchema, note: Schema.NullOr(Schema.String) }),
  execute: ({ userId, id, standsAfter }) =>
    Database.use((db) =>
      db
        .select({ decision: machineCommandAsk.decision, note: machineCommandAsk.note })
        .from(machineCommandAsk)
        .where(
          and(
            eq(machineCommandAsk.id, id),
            eq(machineCommandAsk.userId, userId),
            standing(standsAfter),
          ),
        ),
    ),
});

const findAnswerInTime = SqlSchema.findOneOption({
  Request: StandingKeySchema,
  Result: Schema.Struct({ decision: DecisionSchema, note: Schema.NullOr(Schema.String) }),
  execute: ({ userId, id, standsAfter }) =>
    Database.use((db) =>
      db
        .select({ decision: machineCommandAsk.decision, note: machineCommandAsk.note })
        .from(machineCommandAsk)
        .where(
          and(
            eq(machineCommandAsk.id, id),
            eq(machineCommandAsk.userId, userId),
            isNull(machineCommandAsk.lapsedAt),
            standing(standsAfter),
          ),
        ),
    ),
});

const writeGranted = SqlSchema.void({
  Request: Schema.Struct({ ...AskKeySchema.fields, decision: machineAskDecisionSchema }),
  execute: ({ userId, id, decision }) =>
    Database.use((db) =>
      db
        .update(machineCommandAsk)
        .set({ decision })
        .where(and(eq(machineCommandAsk.id, id), eq(machineCommandAsk.userId, userId))),
    ),
});

const deleteAsk = SqlSchema.void({
  Request: AskKeySchema,
  execute: ({ userId, id }) =>
    Database.use((db) =>
      db
        .delete(machineCommandAsk)
        .where(and(eq(machineCommandAsk.id, id), eq(machineCommandAsk.userId, userId))),
    ),
});

const deleteStale = SqlSchema.findAll({
  Request: Schema.Struct({ askedBefore: Schema.Date }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ askedBefore }) =>
    Database.use((db) =>
      db
        .delete(machineCommandAsk)
        .where(lt(machineCommandAsk.askedAt, askedBefore))
        .returning({ id: machineCommandAsk.id }),
    ),
});

function standingOf(row: {
  readonly decision: MachineAskDecision | null;
  readonly note: string | null;
}): MachineAskStandingAnswer | undefined {
  if (row.decision === null) return undefined;

  return row.note === null
    ? { decision: row.decision }
    : { decision: row.decision, note: row.note };
}

const standingAnswer = (userId: string, id: string) =>
  Effect.flatMap(nowStandsAfter, (standsAfter) =>
    Effect.map(findAnswer({ userId, id, standsAfter }), (found) =>
      Option.isNone(found) ? undefined : standingOf(found.value),
    ),
  );

export interface PostedMachineAsk {
  readonly id: string;
  readonly deviceId: string;
  readonly subject: MachineAskSubject;
  readonly windowSeconds: number;
}

export interface MachineAskStands {
  readonly stands: boolean;
  readonly answer?: MachineAskStandingAnswer;
}

export function postMachineAsk(
  userId: string,
  ask: PostedMachineAsk,
): TaskStoreEffect<MachineAskStands> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const now = yield* DateTime.nowAsDate;
        const standsAfter = standsAfterOf(now);

        const [posted] = yield* insertAsk({
          userId,
          id: ask.id,
          deviceId: ask.deviceId,
          subject: ask.subject,
          now,
          expiresAt: new Date(now.getTime() + ask.windowSeconds * 1000),
        });

        if (posted === undefined) {
          const found = yield* findAnswer({ userId, id: ask.id, standsAfter });

          if (Option.isNone(found)) return { stands: false };
          const answer = standingOf(found.value);

          return answer === undefined ? { stands: true } : { stands: true, answer };
        }

        if (posted.agentId === null) return { stands: true };

        const taken = yield* takeGrant({
          userId,
          id: ask.id,
          deviceId: ask.deviceId,
          agentId: posted.agentId,
          subject: ask.subject,
          standsAfter,
        });

        if (taken.length === 0) return { stands: true };
        const answer = { decision: MACHINE_ASK_DECISION.ALLOW_ONCE };
        yield* writeGranted({ userId, id: ask.id, decision: answer.decision });

        return { stands: true, answer };
      }),
    ),
  );
}

export function lapseMachineAsk(
  userId: string,
  id: string,
): TaskStoreEffect<MachineAskStandingAnswer | undefined> {
  return Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const [lapsed] = yield* writeLapse({ userId, id, now });

    if (lapsed !== undefined) return undefined;

    const found = yield* findAnswerInTime({ userId, id, standsAfter: standsAfterOf(now) });

    return Option.isNone(found) ? undefined : standingOf(found.value);
  });
}

export interface MachineAskStanding {
  readonly answer: MachineAskStandingAnswer;
  readonly txid?: string;
  readonly late?: { readonly agentId?: string; readonly subject: MachineAskSubject };
}

const allowedAlways = (userId: string, deviceId: string, subject: MachineAskSubject) =>
  changeMachine(
    userId,
    deviceId,
    "command" in subject
      ? { commandMode: MACHINE_COMMAND_MODE.ALWAYS }
      : { addApp: machineAskAppKey(subject.app) },
  );

const answered = (
  userId: string,
  answer: { readonly id: string; readonly decision: MachineAskDecision; readonly note?: string },
) =>
  Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const note = answer.decision === MACHINE_ASK_DECISION.DENY ? (answer.note ?? null) : null;
    const lateBefore = new Date(now.getTime() - MACHINE_ASK_BOUNDS.LAPSE_GRACE_SECONDS * 1000);

    const [written] = yield* writeAnswer({
      userId,
      id: answer.id,
      decision: answer.decision,
      note,
      now,
      lateBefore,
      standsAfter: standsAfterOf(now),
    });

    if (written === undefined) {
      const standing = yield* standingAnswer(userId, answer.id);

      return standing === undefined ? undefined : { answer: standing };
    }

    const given = standingOf(written) ?? { decision: written.decision };

    if (!written.late) return { answer: given, txid: written.txid };

    if (written.decision === MACHINE_ASK_DECISION.ALLOW_ALWAYS) {
      yield* allowedAlways(userId, written.deviceId, written.subject);
    }

    if (written.decision !== MACHINE_ASK_DECISION.ALLOW_ONCE) {
      yield* deleteAsk({ userId, id: answer.id });
    }

    return {
      answer: given,
      txid: written.txid,
      late: {
        subject: written.subject,
        ...(written.agentId === null ? undefined : { agentId: written.agentId }),
      },
    };
  });

export function answerMachineAsk(
  userId: string,
  answer: { readonly id: string; readonly decision: MachineAskDecision; readonly note?: string },
): TaskStoreEffect<MachineAskStanding | undefined> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(answered(userId, answer)),
  );
}

export function closeMachineAsk(userId: string, id: string): TaskStoreEffect<void> {
  return deleteAsk({ userId, id });
}

export function pruneMachineAsks(now: number): TaskStoreEffect<number> {
  return Effect.map(
    deleteStale({ askedBefore: standsAfterOf(new Date(now)) }),
    (rows) => rows.length,
  );
}
