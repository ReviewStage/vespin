import { MANAGER_ROLE } from "@repo/features/agent-wire";
import { isRoundsMode, ROUNDS_MODE, type RoundsMode } from "@repo/features/chief-of-staff-rounds";
import { and, asc, eq, isNotNull, lte, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { literal } from "../schemas/_helpers.js";
import { agentTable } from "../schemas/agent.js";
import { chiefOfStaffRound } from "../schemas/chief-of-staff-round.js";
import { armDueCheck, DUE_CHECK_KIND } from "./due-checks.js";

type RoundsEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export interface RoundState {
  readonly agentId: string;
  readonly userId: string;
  readonly mode: RoundsMode;
  readonly nextRoundAt: Date | null;
  readonly lastRoundAt: Date | null;
  readonly quietStreak: number;
  readonly roundsToday: number;
  readonly roundsDay: string | null;
  readonly seenChangeAt: Date | null;
  readonly pausedUntil: Date | null;
}

export type RoundStateChange = Partial<Omit<RoundState, "agentId" | "userId">>;

export interface DueRound {
  readonly agentId: string;
  readonly userId: string;
  readonly dueAt: Date;
}

const StoredRoundSchema = Schema.Struct({
  agentId: Schema.String,
  userId: Schema.String,
  mode: Schema.String,
  nextRoundAt: Schema.NullOr(Schema.Date),
  lastRoundAt: Schema.NullOr(Schema.Date),
  quietStreak: Schema.Number,
  roundsToday: Schema.Number,
  roundsDay: Schema.NullOr(Schema.String),
  seenChangeAt: Schema.NullOr(Schema.Date),
  pausedUntil: Schema.NullOr(Schema.Date),
});

type StoredRound = typeof StoredRoundSchema.Type;

const ChangeSchema = Schema.Struct({
  mode: Schema.optionalKey(Schema.Literals(Object.values(ROUNDS_MODE))),
  nextRoundAt: Schema.optionalKey(Schema.NullOr(Schema.Date)),
  lastRoundAt: Schema.optionalKey(Schema.NullOr(Schema.Date)),
  quietStreak: Schema.optionalKey(Schema.Number),
  roundsToday: Schema.optionalKey(Schema.Number),
  roundsDay: Schema.optionalKey(Schema.NullOr(Schema.String)),
  seenChangeAt: Schema.optionalKey(Schema.NullOr(Schema.Date)),
  pausedUntil: Schema.optionalKey(Schema.NullOr(Schema.Date)),
});

const ROUND_COLUMNS = {
  agentId: chiefOfStaffRound.agentId,
  userId: chiefOfStaffRound.userId,
  mode: chiefOfStaffRound.mode,
  nextRoundAt: chiefOfStaffRound.nextRoundAt,
  lastRoundAt: chiefOfStaffRound.lastRoundAt,
  quietStreak: chiefOfStaffRound.quietStreak,
  roundsToday: chiefOfStaffRound.roundsToday,
  roundsDay: chiefOfStaffRound.roundsDay,
  seenChangeAt: chiefOfStaffRound.seenChangeAt,
  pausedUntil: chiefOfStaffRound.pausedUntil,
} as const;

const OwnRoundSchema = Schema.Struct({ userId: Schema.String, agentId: Schema.String });

const findOwnChiefOfStaff = SqlSchema.findOneOption({
  Request: OwnRoundSchema,
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(
          and(
            eq(agentTable.id, agentId),
            eq(agentTable.servesUserId, userId),
            sql`${agentTable.managerRole} = ${literal(MANAGER_ROLE.CHIEF_OF_STAFF)}`,
          ),
        )
        .limit(1),
    ),
});

const findRound = SqlSchema.findOneOption({
  Request: OwnRoundSchema,
  Result: StoredRoundSchema,
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .select(ROUND_COLUMNS)
        .from(chiefOfStaffRound)
        .where(and(eq(chiefOfStaffRound.agentId, agentId), eq(chiefOfStaffRound.userId, userId)))
        .limit(1),
    ),
});

const upsertRound = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...OwnRoundSchema.fields, change: ChangeSchema }),
  Result: StoredRoundSchema,
  execute: ({ userId, agentId, change }) =>
    Database.use((db) =>
      db
        .insert(chiefOfStaffRound)
        .values({ agentId, userId, ...change })
        .onConflictDoUpdate({
          target: chiefOfStaffRound.agentId,
          set: { ...change, updatedAt: sql`now()` },
          setWhere: eq(chiefOfStaffRound.userId, userId),
        })
        .returning(ROUND_COLUMNS),
    ),
});

const findDue = SqlSchema.findAll({
  Request: Schema.Struct({ dueBy: Schema.Date, limit: Schema.Number }),
  Result: Schema.Struct({ agentId: Schema.String, userId: Schema.String, dueAt: Schema.Date }),
  execute: ({ dueBy, limit }) =>
    Database.use((db) =>
      db
        .select({
          agentId: chiefOfStaffRound.agentId,
          userId: chiefOfStaffRound.userId,
          dueAt: chiefOfStaffRound.nextRoundAt,
        })
        .from(chiefOfStaffRound)
        .where(
          and(isNotNull(chiefOfStaffRound.nextRoundAt), lte(chiefOfStaffRound.nextRoundAt, dueBy)),
        )
        .orderBy(asc(chiefOfStaffRound.nextRoundAt))
        .limit(limit),
    ),
});

function roundStateOf(row: StoredRound): RoundState {
  return { ...row, mode: isRoundsMode(row.mode) ? row.mode : ROUNDS_MODE.DYNAMIC };
}

export function readRoundState(
  userId: string,
  agentId: string,
): RoundsEffect<Option.Option<RoundState>> {
  return Effect.map(findRound({ userId, agentId }), Option.map(roundStateOf));
}

export const writeRoundState = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agentId: string,
  change: RoundStateChange,
): Effect.fn.Return<Option.Option<RoundState>, StoreFailure, DatabaseServices> {
  if (Option.isNone(yield* findOwnChiefOfStaff({ userId, agentId }))) return Option.none();
  const upserted = yield* upsertRound({ userId, agentId, change });

  if (Option.isNone(upserted)) return Option.none();
  const written = roundStateOf(upserted.value);

  if (change.nextRoundAt !== undefined && written.nextRoundAt !== null) {
    yield* armDueCheck({
      kind: DUE_CHECK_KIND.CHIEF_OF_STAFF_ROUND,
      id: agentId,
      dueAt: written.nextRoundAt.getTime(),
    });
  }

  return Option.some(written);
});

export function roundsDueBy(dueBy: Date, limit: number): RoundsEffect<readonly DueRound[]> {
  return findDue({ dueBy, limit });
}
