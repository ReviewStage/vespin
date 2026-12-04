import {
  BOOT_BOUNDS,
  BOOT_FAILURE,
  BOOT_PHASE,
  BOOTING_PHASES,
  type BootFailure,
  type BootPhase,
} from "@repo/features/agent-boot";
import { QUEUE_PAUSE } from "@repo/features/agent-queue-wire";
import type { AgentAttachment } from "@repo/features/agent-wire";
import { and, asc, eq, inArray, lte, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { agentBootTable } from "../schemas/agent-boot.js";
import { queuedMessage } from "../schemas/agent-queue.js";
import {
  agentQueueNow,
  claimedAt,
  pauseInLock,
  type QueuedLine,
  queueHandsOnInLock,
  queueLineInLock,
  resumeInLock,
  underAgentQueueLock,
} from "./agent-queue-store.js";
import { armDueCheck, DUE_CHECK_KIND } from "./due-checks.js";

type AgentBootEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const PHASES: readonly BootPhase[] = Object.values(BOOT_PHASE);
const FAILURES: readonly BootFailure[] = Object.values(BOOT_FAILURE);

const UNSETTLED_PHASES: readonly BootPhase[] = [
  ...BOOTING_PHASES,
  BOOT_PHASE.BUILDING,
  BOOT_PHASE.HANDING_OFF,
];

export interface AgentBootRow {
  readonly agentId: string;
  readonly attempt: number;
  readonly phase: BootPhase;
  readonly phaseAt: Date;
  readonly deadlineAt: Date;
  readonly failure: BootFailure | undefined;
}

const BootRowSchema = Schema.Struct({
  agentId: Schema.String,
  attempt: Schema.Number,
  phase: Schema.Literals(PHASES),
  phaseAt: Schema.Date,
  deadlineAt: Schema.Date,
  failure: Schema.NullOr(Schema.Literals(FAILURES)),
});

export const BootPhaseColumnSchema = Schema.NullOr(Schema.Literals(PHASES));

const BOOT_COLUMNS = {
  agentId: agentBootTable.agentId,
  attempt: agentBootTable.attempt,
  phase: agentBootTable.phase,
  phaseAt: agentBootTable.phaseAt,
  deadlineAt: agentBootTable.deadlineAt,
  failure: agentBootTable.failure,
};

function bootOf(row: typeof BootRowSchema.Type): AgentBootRow {
  return {
    ...row,
    failure: row.failure ?? undefined,
  };
}

const deadlineFrom = (at: Date, bound: number = BOOT_BOUNDS.DEADLINE_MS) =>
  new Date(at.getTime() + bound);

const armedBootDeadline = (agentId: string, deadlineAt: Date) =>
  armDueCheck({ kind: DUE_CHECK_KIND.AGENT_BOOT, id: agentId, dueAt: deadlineAt.getTime() });

const armedIfMoved = (moved: Option.Option<AgentBootRow>) =>
  Option.isSome(moved)
    ? armedBootDeadline(moved.value.agentId, moved.value.deadlineAt)
    : Effect.void;

const movedSince = (now: Date) => new Date(now.getTime() - BOOT_BOUNDS.DEADLINE_MS);

const findBoots = SqlSchema.findAll({
  Request: Schema.Struct({ agentIds: Schema.Array(Schema.String) }),
  Result: BootRowSchema,
  execute: ({ agentIds }) =>
    Database.use((db) =>
      db.select(BOOT_COLUMNS).from(agentBootTable).where(inArray(agentBootTable.agentId, agentIds)),
    ),
});

const upsertStarting = SqlSchema.void({
  Request: Schema.Struct({ agentId: Schema.String, at: Schema.Date }),
  execute: ({ agentId, at }) =>
    Database.use((db) =>
      db
        .insert(agentBootTable)
        .values({
          agentId,
          phase: BOOT_PHASE.STARTING,
          phaseAt: at,
          deadlineAt: deadlineFrom(at),
        })
        .onConflictDoNothing({ target: agentBootTable.agentId }),
    ),
});

const updatePhase = SqlSchema.findAll({
  Request: Schema.Struct({
    agentId: Schema.String,
    attempt: Schema.NullOr(Schema.Number),
    from: Schema.Array(Schema.Literals(PHASES)),
    to: Schema.Literals(PHASES),
    at: Schema.Date,
    failure: Schema.NullOr(Schema.Literals(FAILURES)),
    nextAttempt: Schema.Boolean,
    keepsPhaseAt: Schema.Boolean,
    deadlineMs: Schema.Number,
  }),
  Result: BootRowSchema,
  execute: ({ agentId, attempt, from, to, at, failure, nextAttempt, keepsPhaseAt, deadlineMs }) =>
    Database.use((db) =>
      db
        .update(agentBootTable)
        .set({
          phase: to,
          ...(keepsPhaseAt ? undefined : { phaseAt: at }),
          deadlineAt: deadlineFrom(at, deadlineMs),
          ...(failure === null ? undefined : { failure }),
          ...(nextAttempt
            ? { attempt: sql`${agentBootTable.attempt} + 1`, failure: null }
            : undefined),
        })
        .where(
          and(
            eq(agentBootTable.agentId, agentId),
            inArray(agentBootTable.phase, from),
            attempt === null ? undefined : eq(agentBootTable.attempt, attempt),
          ),
        )
        .returning(BOOT_COLUMNS),
    ),
});

const deleteReady = SqlSchema.void({
  Request: Schema.Struct({ agentId: Schema.String }),
  execute: ({ agentId }) =>
    Database.use((db) =>
      db
        .delete(agentBootTable)
        .where(
          and(eq(agentBootTable.agentId, agentId), eq(agentBootTable.phase, BOOT_PHASE.READY)),
        ),
    ),
});

function lapsedAt(now: Date) {
  return and(
    inArray(agentBootTable.phase, UNSETTLED_PHASES),
    lte(agentBootTable.deadlineAt, now),
    sql`not (${agentBootTable.phase} = ${BOOT_PHASE.HANDING_OFF} and coalesce((select ${queuedMessage.editing} or ${queuedMessage.updatedAt} > ${movedSince(now).toISOString()}::timestamptz from ${queuedMessage} where ${queuedMessage.agentId} = ${agentBootTable.agentId} order by ${queuedMessage.position} asc limit 1), false))`,
  );
}

const findLapsed = SqlSchema.findAll({
  Request: Schema.Struct({ now: Schema.Date, limit: Schema.Number }),
  Result: BootRowSchema,
  execute: ({ now, limit }) =>
    Database.use((db) =>
      db
        .select(BOOT_COLUMNS)
        .from(agentBootTable)
        .where(lapsedAt(now))
        .orderBy(asc(agentBootTable.deadlineAt))
        .limit(limit),
    ),
});

const findLapsedOf = SqlSchema.findOneOption({
  Request: Schema.Struct({ agentId: Schema.String, now: Schema.Date }),
  Result: BootRowSchema,
  execute: ({ agentId, now }) =>
    Database.use((db) =>
      db
        .select(BOOT_COLUMNS)
        .from(agentBootTable)
        .where(and(eq(agentBootTable.agentId, agentId), lapsedAt(now))),
    ),
});

export interface BuildingAgentBoot {
  readonly agentId: string;
  readonly userId: string;
  readonly attempt: number;
  readonly repository: string | null;
}

const BuildingBootSchema = Schema.Struct({
  agentId: Schema.String,
  userId: Schema.String,
  attempt: Schema.Number,
  repository: Schema.NullOr(Schema.String),
});

const findBuilding = SqlSchema.findAll({
  Request: Schema.String,
  Result: BuildingBootSchema,
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select({
          agentId: agentBootTable.agentId,
          userId: agentTable.userId,
          attempt: agentBootTable.attempt,
          repository: agentTable.repository,
        })
        .from(agentBootTable)
        .innerJoin(agentTable, eq(agentTable.id, agentBootTable.agentId))
        .where(
          and(
            eq(agentTable.organizationId, organizationId),
            eq(agentBootTable.phase, BOOT_PHASE.BUILDING),
          ),
        )
        .orderBy(asc(agentBootTable.phaseAt)),
    ),
});

function moved(
  agentId: string,
  move: {
    readonly attempt?: number | undefined;
    readonly from: readonly BootPhase[];
    readonly to: BootPhase;
    readonly at: Date;
    readonly failure?: BootFailure | undefined;
    readonly nextAttempt?: boolean | undefined;
    readonly keepsPhaseAt?: boolean | undefined;
    readonly deadlineMs?: number | undefined;
  },
): AgentBootEffect<Option.Option<AgentBootRow>> {
  return Effect.map(
    updatePhase({
      agentId,
      attempt: move.attempt ?? null,
      from: move.from,
      to: move.to,
      at: move.at,
      failure: move.failure ?? null,
      nextAttempt: move.nextAttempt === true,
      keepsPhaseAt: move.keepsPhaseAt === true,
      deadlineMs: move.deadlineMs ?? BOOT_BOUNDS.DEADLINE_MS,
    }),
    ([row]) => Option.map(Option.fromNullishOr(row), bootOf),
  );
}

export function agentBootsOf(
  agentIds: readonly string[],
): AgentBootEffect<ReadonlyMap<string, AgentBootRow>> {
  if (agentIds.length === 0) return Effect.succeed(new Map());

  return Effect.map(
    findBoots({ agentIds }),
    (rows) => new Map(rows.map((row) => [row.agentId, bootOf(row)])),
  );
}

export function agentBootOf(agentId: string): AgentBootEffect<Option.Option<AgentBootRow>> {
  return Effect.map(agentBootsOf([agentId]), (boots) => Option.fromNullishOr(boots.get(agentId)));
}

export function beginAgentBoot(
  agentId: string,
  at: Date,
  first:
    | {
        readonly userId: string;
        readonly id: string;
        readonly sendKey: string;
        readonly text: string;
        readonly attachments?: readonly AgentAttachment[] | undefined;
        readonly line: QueuedLine;
      }
    | undefined,
): AgentBootEffect<void> {
  let inserted = false;

  return Effect.andThen(
    underAgentQueueLock(
      agentId,
      Effect.gen(function* () {
        yield* upsertStarting({ agentId, at });

        if (first === undefined) return;
        const queued = yield* queueLineInLock(agentId, first.userId, first);
        inserted = queued.inserted;
      }),
      () => inserted,
    ),
    armedBootDeadline(agentId, deadlineFrom(at)),
  );
}

export function agentBootRunnerUp(
  agentId: string,
  at: Date,
  attempt: number,
): AgentBootEffect<Option.Option<AgentBootRow>> {
  return underAgentQueueLock(
    agentId,
    Effect.gen(function* () {
      const holds = yield* queueHandsOnInLock(agentId);

      return yield* moved(agentId, {
        attempt,
        from: BOOTING_PHASES,
        to: holds ? BOOT_PHASE.HANDING_OFF : BOOT_PHASE.READY,
        at,
        keepsPhaseAt: holds,
      });
    }),
    () => false,
  );
}

export function agentBootBuilding(
  agentId: string,
  at: Date,
  attempt?: number,
): AgentBootEffect<Option.Option<AgentBootRow>> {
  return underAgentQueueLock(
    agentId,
    moved(agentId, {
      attempt,
      from: [BOOT_PHASE.STARTING],
      to: BOOT_PHASE.BUILDING,
      at,
      keepsPhaseAt: true,
      deadlineMs: BOOT_BOUNDS.BUILDING_DEADLINE_MS,
    }),
    () => false,
  );
}

export function agentBootBuilt(
  agentId: string,
  at: Date,
  attempt?: number,
): AgentBootEffect<Option.Option<AgentBootRow>> {
  return underAgentQueueLock(
    agentId,
    moved(agentId, {
      attempt,
      from: [BOOT_PHASE.BUILDING],
      to: BOOT_PHASE.STARTING,
      at,
      keepsPhaseAt: true,
    }),
    () => false,
  ).pipe(Effect.tap(armedIfMoved));
}

export function buildingAgentBootsOf(
  organizationId: string,
): AgentBootEffect<readonly BuildingAgentBoot[]> {
  return findBuilding(organizationId);
}

export function agentBootHandedOff(agentId: string, at: Date): AgentBootEffect<void> {
  return Effect.asVoid(
    underAgentQueueLock(
      agentId,
      moved(agentId, { from: [BOOT_PHASE.HANDING_OFF], to: BOOT_PHASE.READY, at }),
      () => false,
    ),
  );
}

export function pauseQueueForStop(agentId: string, at: Date): AgentBootEffect<void> {
  return Effect.asVoid(
    underAgentQueueLock(
      agentId,
      Effect.gen(function* () {
        const paused = yield* pauseInLock(agentId, QUEUE_PAUSE.STOPPED);

        const sending = (yield* agentQueueNow(agentId)).messages.some((message) =>
          claimedAt(message, at),
        );

        if (!sending) {
          yield* moved(agentId, { from: [BOOT_PHASE.HANDING_OFF], to: BOOT_PHASE.READY, at });
        }

        return paused;
      }),
      (paused) => paused,
    ),
  );
}

function failedInLock(
  agentId: string,
  failure: BootFailure,
  at: Date,
  attempt: number | undefined,
): AgentBootEffect<{ readonly failed: boolean; readonly paused: boolean }> {
  return Effect.gen(function* () {
    const failed = yield* moved(agentId, {
      attempt,
      from: UNSETTLED_PHASES,
      to: BOOT_PHASE.FAILED,
      at,
      failure,
    });

    if (Option.isNone(failed)) return { failed: false, paused: false };

    return { failed: true, paused: yield* pauseInLock(agentId, QUEUE_PAUSE.BOOT_FAILED) };
  });
}

export function failAgentBoot(
  agentId: string,
  failure: BootFailure,
  at: Date,
  attempt?: number,
): AgentBootEffect<boolean> {
  return Effect.map(
    underAgentQueueLock(
      agentId,
      failedInLock(agentId, failure, at, attempt),
      (ended) => ended.paused,
    ),
    (ended) => ended.failed,
  );
}

/** Fails the attempt of a first launch for no response, only while it still stands lapsed at `at`, read again under the queue's lock. */
export function failLapsedAgentBoot(
  agentId: string,
  at: Date,
  attempt: number,
): AgentBootEffect<boolean> {
  return Effect.map(
    underAgentQueueLock(
      agentId,
      Effect.gen(function* () {
        const lapsed = yield* findLapsedOf({ agentId, now: at });

        if (Option.isNone(lapsed) || lapsed.value.attempt !== attempt) {
          return { failed: false, paused: false };
        }

        return yield* failedInLock(agentId, BOOT_FAILURE.NO_RESPONSE, at, attempt);
      }),
      (ended) => ended.paused,
    ),
    (ended) => ended.failed,
  );
}

export function rebootAgent(
  agentId: string,
  at: Date,
): AgentBootEffect<Option.Option<AgentBootRow>> {
  let resumed = false;

  return underAgentQueueLock(
    agentId,
    Effect.gen(function* () {
      const boot = yield* moved(agentId, {
        from: [BOOT_PHASE.FAILED],
        to: BOOT_PHASE.STARTING,
        at,
        nextAttempt: true,
      });

      if (Option.isSome(boot)) resumed = yield* resumeInLock(agentId, QUEUE_PAUSE.BOOT_FAILED);

      return boot;
    }),
    () => resumed,
  ).pipe(Effect.tap(armedIfMoved));
}

export function lapsedAgentBoots(
  now: Date,
  limit: number,
): AgentBootEffect<readonly AgentBootRow[]> {
  return Effect.map(findLapsed({ now, limit }), (rows) => rows.map(bootOf));
}

export function lapsedAgentBoot(
  agentId: string,
  now: Date,
): AgentBootEffect<Option.Option<AgentBootRow>> {
  return Effect.map(findLapsedOf({ agentId, now }), Option.map(bootOf));
}

export function agentBootSettled(boot: Pick<AgentBootRow, "phase">): boolean {
  return !UNSETTLED_PHASES.includes(boot.phase);
}

export function endAgentBoot(agentId: string): AgentBootEffect<void> {
  return deleteReady({ agentId });
}
