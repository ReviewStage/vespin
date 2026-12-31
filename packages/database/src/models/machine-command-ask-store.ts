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
import { MemberDatabaseSchema } from "../core/member-database.js";
import { Database } from "../core/query.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { TXID_RETURNING } from "../core/txid.js";
import { COMMAND_FAMILY, commandTable } from "../schemas/command.js";
import { device } from "../schemas/device.js";
import { machineCommandAsk } from "../schemas/machine-command-ask.js";
import { changeMachine } from "./device-store.js";
import type { TaskStoreEffect } from "./task-store.js";

const AskKeySchema = Schema.Struct({ db: MemberDatabaseSchema, id: Schema.String });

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
  execute: ({ db, id, deviceId, subject, now, expiresAt }) =>
    Database.use((all) =>
      all
        .insert(machineCommandAsk)
        .select(
          db
            .selectCommands(
              COMMAND_FAMILY.MACHINE_COMMAND,
              {
                id: sql<string>`${commandTable.id}`.as("id"),
                userId: sql<string>`${commandTable.userId}`.as("user_id"),
                deviceId: sql<string>`${device.id}`.as("device_id"),
                agentId: sql<string | null>`${commandTable.agentId}`.as("agent_id"),
                subject: sql<MachineAskSubject>`${JSON.stringify(subject)}::jsonb`.as("subject"),
                askedAt: sql<Date>`${now}::timestamptz`.as("asked_at"),
                expiresAt: sql<Date>`${expiresAt}::timestamptz`.as("expires_at"),
              },
              and(
                eq(commandTable.id, id),
                isNotNull(commandTable.claimedAt),
                or(isNull(commandTable.deviceId), eq(commandTable.deviceId, device.id)),
                isNull(device.removedAt),
              ),
            )
            .innerJoin(
              device,
              and(eq(device.id, deviceId), eq(device.userId, commandTable.userId)),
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
  execute: ({ db, id, deviceId, agentId, subject, standsAfter }) =>
    db
      .deleteMachineAsks(
        inArray(
          machineCommandAsk.id,
          db
            .selectMachineAsks(
              { id: machineCommandAsk.id },
              and(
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
  execute: ({ db, id, decision, note, now, lateBefore, standsAfter }) =>
    db
      .updateMachineAsks(
        {
          decision,
          note,
          lapsedAt: sql`coalesce(${machineCommandAsk.lapsedAt}, case when ${machineCommandAsk.expiresAt} < ${lateBefore}::timestamptz then ${now}::timestamptz end)`,
        },
        and(
          eq(machineCommandAsk.id, id),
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
});

const writeLapse = SqlSchema.findAll({
  Request: Schema.Struct({ ...AskKeySchema.fields, now: Schema.Date }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ db, id, now }) =>
    db
      .updateMachineAsks(
        { lapsedAt: now },
        and(eq(machineCommandAsk.id, id), isNull(machineCommandAsk.decision)),
      )
      .returning({ id: machineCommandAsk.id }),
});

const StandingKeySchema = Schema.Struct({ ...AskKeySchema.fields, standsAfter: Schema.Date });

const ANSWER_COLUMNS = { decision: machineCommandAsk.decision, note: machineCommandAsk.note };

const findAnswer = SqlSchema.findOneOption({
  Request: StandingKeySchema,
  Result: Schema.Struct({ decision: DecisionSchema, note: Schema.NullOr(Schema.String) }),
  execute: ({ db, id, standsAfter }) =>
    db.selectMachineAsks(ANSWER_COLUMNS, and(eq(machineCommandAsk.id, id), standing(standsAfter))),
});

const findAnswerInTime = SqlSchema.findOneOption({
  Request: StandingKeySchema,
  Result: Schema.Struct({ decision: DecisionSchema, note: Schema.NullOr(Schema.String) }),
  execute: ({ db, id, standsAfter }) =>
    db.selectMachineAsks(
      ANSWER_COLUMNS,
      and(eq(machineCommandAsk.id, id), isNull(machineCommandAsk.lapsedAt), standing(standsAfter)),
    ),
});

const writeGranted = SqlSchema.void({
  Request: Schema.Struct({ ...AskKeySchema.fields, decision: machineAskDecisionSchema }),
  execute: ({ db, id, decision }) =>
    db.updateMachineAsks({ decision }, eq(machineCommandAsk.id, id)),
});

const deleteAsk = SqlSchema.void({
  Request: AskKeySchema,
  execute: ({ db, id }) => db.deleteMachineAsks(eq(machineCommandAsk.id, id)),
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

const standingAnswer = (db: MemberDatabase, id: string) =>
  Effect.flatMap(nowStandsAfter, (standsAfter) =>
    Effect.map(findAnswer({ db, id, standsAfter }), (found) =>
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
  db: MemberDatabase,
  ask: PostedMachineAsk,
): TaskStoreEffect<MachineAskStands> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const now = yield* DateTime.nowAsDate;
        const standsAfter = standsAfterOf(now);

        const [posted] = yield* insertAsk({
          db,
          id: ask.id,
          deviceId: ask.deviceId,
          subject: ask.subject,
          now,
          expiresAt: new Date(now.getTime() + ask.windowSeconds * 1000),
        });

        if (posted === undefined) {
          const found = yield* findAnswer({ db, id: ask.id, standsAfter });

          if (Option.isNone(found)) return { stands: false };
          const answer = standingOf(found.value);

          return answer === undefined ? { stands: true } : { stands: true, answer };
        }

        if (posted.agentId === null) return { stands: true };

        const taken = yield* takeGrant({
          db,
          id: ask.id,
          deviceId: ask.deviceId,
          agentId: posted.agentId,
          subject: ask.subject,
          standsAfter,
        });

        if (taken.length === 0) return { stands: true };
        const answer = { decision: MACHINE_ASK_DECISION.ALLOW_ONCE };
        yield* writeGranted({ db, id: ask.id, decision: answer.decision });

        return { stands: true, answer };
      }),
    ),
  );
}

export function lapseMachineAsk(
  db: MemberDatabase,
  id: string,
): TaskStoreEffect<MachineAskStandingAnswer | undefined> {
  return Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const [lapsed] = yield* writeLapse({ db, id, now });

    if (lapsed !== undefined) return undefined;

    const found = yield* findAnswerInTime({ db, id, standsAfter: standsAfterOf(now) });

    return Option.isNone(found) ? undefined : standingOf(found.value);
  });
}

export interface MachineAskStanding {
  readonly answer: MachineAskStandingAnswer;
  readonly txid?: string;
  readonly late?: { readonly agentId?: string; readonly subject: MachineAskSubject };
}

const allowedAlways = (db: MemberDatabase, deviceId: string, subject: MachineAskSubject) =>
  changeMachine(
    db,
    deviceId,
    "command" in subject
      ? { commandMode: MACHINE_COMMAND_MODE.ALWAYS }
      : { addApp: machineAskAppKey(subject.app) },
  );

const answered = (
  db: MemberDatabase,
  answer: { readonly id: string; readonly decision: MachineAskDecision; readonly note?: string },
) =>
  Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const note = answer.decision === MACHINE_ASK_DECISION.DENY ? (answer.note ?? null) : null;
    const lateBefore = new Date(now.getTime() - MACHINE_ASK_BOUNDS.LAPSE_GRACE_SECONDS * 1000);

    const [written] = yield* writeAnswer({
      db,
      id: answer.id,
      decision: answer.decision,
      note,
      now,
      lateBefore,
      standsAfter: standsAfterOf(now),
    });

    if (written === undefined) {
      const standing = yield* standingAnswer(db, answer.id);

      return standing === undefined ? undefined : { answer: standing };
    }

    const given = standingOf(written) ?? { decision: written.decision };

    if (!written.late) return { answer: given, txid: written.txid };

    if (written.decision === MACHINE_ASK_DECISION.ALLOW_ALWAYS) {
      yield* allowedAlways(db, written.deviceId, written.subject);
    }

    if (written.decision !== MACHINE_ASK_DECISION.ALLOW_ONCE) {
      yield* deleteAsk({ db, id: answer.id });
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
  db: MemberDatabase,
  answer: { readonly id: string; readonly decision: MachineAskDecision; readonly note?: string },
): TaskStoreEffect<MachineAskStanding | undefined> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(answered(db, answer)),
  );
}

export function closeMachineAsk(db: MemberDatabase, id: string): TaskStoreEffect<void> {
  return deleteAsk({ db, id });
}

export function pruneMachineAsks(now: number): TaskStoreEffect<number> {
  return Effect.map(
    deleteStale({ askedBefore: standsAfterOf(new Date(now)) }),
    (rows) => rows.length,
  );
}
