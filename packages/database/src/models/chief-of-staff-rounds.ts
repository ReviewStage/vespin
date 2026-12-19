import { MANAGER_ROLE } from "@repo/features/agent-wire";
import { isRoundsMode, ROUNDS_MODE, type RoundsMode } from "@repo/features/chief-of-staff-rounds";
import { INBOX_STATUS } from "@repo/features/inbox-wire";
import { and, asc, eq, exists, gt, gte, isNotNull, lte, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, queryBuilder, type StoreFailure } from "../core/query.js";
import { literal } from "../schemas/_helpers.js";
import { agentTable } from "../schemas/agent.js";
import { agentPullRequest } from "../schemas/agent-pull-request.js";
import { chiefOfStaffRound } from "../schemas/chief-of-staff-round.js";
import { githubPullRequestMove } from "../schemas/github-pull-request-move.js";
import { githubRepository } from "../schemas/github-repository.js";
import { inboxItem } from "../schemas/inbox.js";
import { memberPresence } from "../schemas/presence.js";
import { turns } from "../schemas/storage.js";
import { task } from "../schemas/task.js";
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

const findRoundOfAgent = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: StoredRoundSchema,
  execute: (agentId) =>
    Database.use((db) =>
      db
        .select(ROUND_COLUMNS)
        .from(chiefOfStaffRound)
        .where(eq(chiefOfStaffRound.agentId, agentId))
        .limit(1),
    ),
});

const findRoundsOfMember = SqlSchema.findAll({
  Request: Schema.String,
  Result: StoredRoundSchema,
  execute: (userId) =>
    Database.use((db) =>
      db.select(ROUND_COLUMNS).from(chiefOfStaffRound).where(eq(chiefOfStaffRound.userId, userId)),
    ),
});

const advanceBooked = SqlSchema.findOneOption({
  Request: Schema.Struct({ agentId: Schema.String, dueAt: Schema.Date, change: ChangeSchema }),
  Result: StoredRoundSchema,
  execute: ({ agentId, dueAt, change }) =>
    Database.use((db) =>
      db
        .update(chiefOfStaffRound)
        .set({ ...change, updatedAt: sql`now()` })
        .where(
          and(eq(chiefOfStaffRound.agentId, agentId), eq(chiefOfStaffRound.nextRoundAt, dueAt)),
        )
        .returning(ROUND_COLUMNS),
    ),
});

const movedAgent = alias(agentTable, "moved_agent");

const ChangeProbeSchema = Schema.Struct({
  userId: Schema.String,
  agentId: Schema.String,
  since: Schema.Date,
});

const turnEndedSince = (since: Date) =>
  exists(
    queryBuilder
      .select({ one: sql`1` })
      .from(turns)
      .innerJoin(movedAgent, eq(movedAgent.conversationId, turns.conversationId))
      .where(
        and(
          eq(turns.userId, agentTable.servesUserId),
          eq(movedAgent.organizationId, agentTable.organizationId),
          ne(movedAgent.id, agentTable.id),
          gt(turns.settledAt, since),
        ),
      ),
  );

const pullRequestMovedSince = (since: Date) =>
  exists(
    queryBuilder
      .select({ one: sql`1` })
      .from(agentPullRequest)
      .innerJoin(movedAgent, eq(movedAgent.id, agentPullRequest.agentId))
      .innerJoin(
        githubRepository,
        sql`lower(${githubRepository.fullName}) = lower(${agentPullRequest.repository})`,
      )
      .innerJoin(
        githubPullRequestMove,
        and(
          eq(githubPullRequestMove.repositoryId, githubRepository.id),
          eq(githubPullRequestMove.number, agentPullRequest.number),
        ),
      )
      .where(
        and(
          eq(movedAgent.userId, agentTable.servesUserId),
          eq(movedAgent.organizationId, agentTable.organizationId),
          gt(githubPullRequestMove.movedAt, since),
        ),
      ),
  );

const inboxMovedSince = (since: Date) =>
  exists(
    queryBuilder
      .select({ one: sql`1` })
      .from(inboxItem)
      .where(
        and(
          eq(inboxItem.organizationId, agentTable.organizationId),
          or(
            eq(inboxItem.userId, agentTable.servesUserId),
            eq(inboxItem.addresseeId, agentTable.servesUserId),
          ),
          or(
            and(
              gt(inboxItem.postedAt, since),
              sql`${inboxItem.agentId} is distinct from ${agentTable.id}`,
            ),
            and(eq(inboxItem.status, INBOX_STATUS.ANSWERED), gt(inboxItem.settledAt, since)),
          ),
        ),
      ),
  );

const memberMessagedSince = (since: Date) =>
  exists(
    queryBuilder
      .select({ one: sql`1` })
      .from(memberPresence)
      .where(
        and(
          eq(memberPresence.userId, agentTable.servesUserId),
          gt(memberPresence.lastMessagedAt, since),
        ),
      ),
  );

const taskMovedSince = (since: Date) =>
  exists(
    queryBuilder
      .select({ one: sql`1` })
      .from(task)
      .where(
        and(
          eq(task.organizationId, agentTable.organizationId),
          sql`coalesce(${task.assigneeId}, ${task.userId}) = ${agentTable.servesUserId}`,
          or(gt(task.createdAt, since), gt(task.completedAt, since)),
        ),
      ),
  );

const findChangeSince = SqlSchema.findOneOption({
  Request: ChangeProbeSchema,
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, agentId, since }) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(
          and(
            eq(agentTable.id, agentId),
            eq(agentTable.servesUserId, userId),
            or(
              turnEndedSince(since),
              pullRequestMovedSince(since),
              inboxMovedSince(since),
              memberMessagedSince(since),
              taskMovedSince(since),
            ),
          ),
        )
        .limit(1),
    ),
});

const findActiveSince = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, since: Schema.Date }),
  Result: Schema.Struct({ userId: Schema.String }),
  execute: ({ userId, since }) =>
    Database.use((db) =>
      db
        .select({ userId: memberPresence.userId })
        .from(memberPresence)
        .where(
          and(
            eq(memberPresence.userId, userId),
            or(gte(memberPresence.lastActiveAt, since), gte(memberPresence.lastMessagedAt, since)),
          ),
        )
        .limit(1),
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

const armedFor = (agentId: string, change: RoundStateChange, written: RoundState) =>
  change.nextRoundAt !== undefined && written.nextRoundAt !== null
    ? armDueCheck({
        kind: DUE_CHECK_KIND.CHIEF_OF_STAFF_ROUND,
        id: agentId,
        dueAt: written.nextRoundAt.getTime(),
      })
    : Effect.void;

export function roundOfAgent(agentId: string): RoundsEffect<Option.Option<RoundState>> {
  return Effect.map(findRoundOfAgent(agentId), Option.map(roundStateOf));
}

export function roundsOfMember(userId: string): RoundsEffect<readonly RoundState[]> {
  return Effect.map(findRoundsOfMember(userId), (rows) => rows.map(roundStateOf));
}

export const advanceBookedRound = /* @__PURE__ */ Effect.fnUntraced(function* (
  agentId: string,
  bookedAt: Date,
  change: RoundStateChange,
): Effect.fn.Return<Option.Option<RoundState>, StoreFailure, DatabaseServices> {
  const advanced = yield* advanceBooked({ agentId, dueAt: bookedAt, change });

  if (Option.isNone(advanced)) return Option.none();
  const written = roundStateOf(advanced.value);
  yield* armedFor(agentId, change, written);

  return Option.some(written);
});

export const writeRoundState = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agentId: string,
  change: RoundStateChange,
): Effect.fn.Return<Option.Option<RoundState>, StoreFailure, DatabaseServices> {
  if (Option.isNone(yield* findOwnChiefOfStaff({ userId, agentId }))) return Option.none();
  const upserted = yield* upsertRound({ userId, agentId, change });

  if (Option.isNone(upserted)) return Option.none();
  const written = roundStateOf(upserted.value);
  yield* armedFor(agentId, change, written);

  return Option.some(written);
});

export function roundsDueBy(dueBy: Date, limit: number): RoundsEffect<readonly DueRound[]> {
  return findDue({ dueBy, limit });
}

export function roundChangedSince(
  userId: string,
  agentId: string,
  since: Date,
): RoundsEffect<boolean> {
  return Effect.map(findChangeSince({ userId, agentId, since }), Option.isSome);
}

export function memberActiveSince(userId: string, since: Date): RoundsEffect<boolean> {
  return Effect.map(findActiveSince({ userId, since }), Option.isSome);
}
