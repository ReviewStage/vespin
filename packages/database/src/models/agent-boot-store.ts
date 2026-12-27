import {
  BOOT_BOUNDS,
  BOOT_FAILURE,
  BOOT_PHASE,
  BOOT_STEP,
  BOOT_STEPS,
  BOOTING_PHASES,
  type BootFailure,
  type BootPhase,
  type BootStep,
} from "@repo/features/agent-boot";
import { QUEUE_PAUSE } from "@repo/features/agent-queue-wire";
import type { AgentAttachment } from "@repo/features/agent-wire";
import { literalsReadingUnknown } from "@repo/wire";
import { and, asc, eq, gt, inArray, lte, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { findRowOption, findRows, type RowOf } from "../core/rows.js";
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
  readonly step: BootStep | undefined;
}

const BOOT_ROW_DECODERS = {
  failure: Schema.NullOr(literalsReadingUnknown(FAILURES, BOOT_FAILURE.MACHINE_UNAVAILABLE)),
};

export const BootPhaseColumnSchema = Schema.NullOr(Schema.Literals(PHASES));

const BOOT_COLUMNS = {
  agentId: agentBootTable.agentId,
  attempt: agentBootTable.attempt,
  phase: agentBootTable.phase,
  phaseAt: agentBootTable.phaseAt,
  deadlineAt: agentBootTable.deadlineAt,
  failure: agentBootTable.failure,
  step: agentBootTable.step,
};

function bootOf(row: RowOf<typeof findBoots>): AgentBootRow {
  return {
    ...row,
    failure: row.failure ?? undefined,
    step: row.step ?? undefined,
  };
}

const deadlineFrom = (at: Date) => new Date(at.getTime() + BOOT_BOUNDS.DEADLINE_MS);

const armedBootDeadline = (agentId: string, deadlineAt: Date) =>
  armDueCheck({ kind: DUE_CHECK_KIND.AGENT_BOOT, id: agentId, dueAt: deadlineAt.getTime() });

const armedIfMoved = (moved: Option.Option<AgentBootRow>) =>
  Option.isSome(moved)
    ? armedBootDeadline(moved.value.agentId, moved.value.deadlineAt)
    : Effect.void;

const movedSince = (now: Date) => new Date(now.getTime() - BOOT_BOUNDS.DEADLINE_MS);

const findBoots = findRows({
  Request: Schema.Struct({ agentIds: Schema.Array(Schema.String) }),
  decode: BOOT_ROW_DECODERS,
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

const updatePhase = findRows({
  Request: Schema.Struct({
    agentId: Schema.String,
    attempt: Schema.NullOr(Schema.Number),
    from: Schema.Array(Schema.Literals(PHASES)),
    to: Schema.Literals(PHASES),
    at: Schema.Date,
    failure: Schema.NullOr(Schema.Literals(FAILURES)),
    nextAttempt: Schema.Boolean,
    keepsPhaseAt: Schema.Boolean,
  }),
  decode: BOOT_ROW_DECODERS,
  execute: ({ agentId, attempt, from, to, at, failure, nextAttempt, keepsPhaseAt }) =>
    Database.use((db) =>
      db
        .update(agentBootTable)
        .set({
          phase: to,
          ...(keepsPhaseAt ? undefined : { phaseAt: at }),
          deadlineAt: deadlineFrom(at),
          ...(failure === null ? undefined : { failure }),
          ...(nextAttempt
            ? { attempt: sql`${agentBootTable.attempt} + 1`, failure: null, step: null }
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

const updateStep = SqlSchema.void({
  Request: Schema.Struct({ agentId: Schema.String, step: Schema.Literals(BOOT_STEPS) }),
  execute: ({ agentId, step }) =>
    Database.use((db) =>
      db
        .update(agentBootTable)
        .set({ step })
        .where(
          and(eq(agentBootTable.agentId, agentId), inArray(agentBootTable.phase, BOOTING_PHASES)),
        ),
    ),
});

const updateAwaitingImage = findRows({
  Request: Schema.Struct({ agentId: Schema.String, attempt: Schema.Number, at: Schema.Date }),
  decode: BOOT_ROW_DECODERS,
  execute: ({ agentId, attempt, at }) =>
    Database.use((db) =>
      db
        .update(agentBootTable)
        .set({
          step: BOOT_STEP.IMAGE,
          deadlineAt: new Date(at.getTime() + BOOT_BOUNDS.IMAGE_RECHECK_MS),
        })
        .where(
          and(
            eq(agentBootTable.agentId, agentId),
            eq(agentBootTable.attempt, attempt),
            inArray(agentBootTable.phase, BOOTING_PHASES),
          ),
        )
        .returning(BOOT_COLUMNS),
    ),
});

const updateAwaitingStart = findRows({
  Request: Schema.Struct({
    agentId: Schema.String,
    attempt: Schema.Number,
    startAt: Schema.Date,
  }),
  decode: BOOT_ROW_DECODERS,
  execute: ({ agentId, attempt, startAt }) =>
    Database.use((db) =>
      db
        .update(agentBootTable)
        .set({ step: BOOT_STEP.SANDBOX_LIMIT, deadlineAt: startAt })
        .where(
          and(
            eq(agentBootTable.agentId, agentId),
            eq(agentBootTable.attempt, attempt),
            inArray(agentBootTable.phase, BOOTING_PHASES),
            gt(agentBootTable.phaseAt, movedSince(startAt)),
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

const findLapsed = findRows({
  Request: Schema.Struct({ now: Schema.Date, limit: Schema.Number }),
  decode: BOOT_ROW_DECODERS,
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

const findLapsedOf = findRowOption({
  Request: Schema.Struct({ agentId: Schema.String, now: Schema.Date }),
  decode: BOOT_ROW_DECODERS,
  execute: ({ agentId, now }) =>
    Database.use((db) =>
      db
        .select(BOOT_COLUMNS)
        .from(agentBootTable)
        .where(and(eq(agentBootTable.agentId, agentId), lapsedAt(now))),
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

export function agentBootStepped(agentId: string, step: BootStep): AgentBootEffect<void> {
  return updateStep({ agentId, step });
}

export function agentBootAwaitsImage(
  agentId: string,
  at: Date,
  attempt: number,
): AgentBootEffect<void> {
  return Effect.flatMap(updateAwaitingImage({ agentId, at, attempt }), ([row]) =>
    armedIfMoved(Option.map(Option.fromNullishOr(row), bootOf)),
  );
}

export function agentBootAwaitsStart(
  { agentId, attempt }: Pick<AgentBootRow, "agentId" | "attempt">,
  startAt: Date,
): AgentBootEffect<boolean> {
  return Effect.gen(function* () {
    const [row] = yield* updateAwaitingStart({ agentId, startAt, attempt });
    const waiting = Option.map(Option.fromNullishOr(row), bootOf);
    yield* armedIfMoved(waiting);

    return Option.isSome(waiting);
  });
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

export function agentBootHandedOff(
  agentId: string,
  at: Date,
  sentId: string,
): AgentBootEffect<boolean> {
  return underAgentQueueLock(
    agentId,
    Effect.gen(function* () {
      const boot = yield* agentBootOf(agentId);

      if (Option.getOrUndefined(boot)?.phase !== BOOT_PHASE.HANDING_OFF) return false;
      const queue = yield* agentQueueNow(agentId);
      const next = queue.messages.find((message) => message.id !== sentId);

      if (
        queue.paused === undefined &&
        next !== undefined &&
        !next.editing &&
        next.sendKey !== undefined
      ) {
        return true;
      }

      yield* moved(agentId, { from: [BOOT_PHASE.HANDING_OFF], to: BOOT_PHASE.READY, at });

      return false;
    }),
    () => false,
  );
}

export function agentBootReady(agentId: string, at: Date): AgentBootEffect<void> {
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
): AgentBootEffect<{ readonly failed: Option.Option<AgentBootRow>; readonly paused: boolean }> {
  return Effect.gen(function* () {
    const failed = yield* moved(agentId, {
      attempt,
      from: UNSETTLED_PHASES,
      to: BOOT_PHASE.FAILED,
      at,
      failure,
    });

    if (Option.isNone(failed)) return { failed, paused: false };

    return { failed, paused: yield* pauseInLock(agentId, QUEUE_PAUSE.BOOT_FAILED) };
  });
}

export function failAgentBoot(
  agentId: string,
  failure: BootFailure,
  at: Date,
  attempt?: number,
): AgentBootEffect<Option.Option<AgentBootRow>> {
  return Effect.map(
    underAgentQueueLock(
      agentId,
      failedInLock(agentId, failure, at, attempt),
      (ended) => ended.paused,
    ),
    (ended) => ended.failed,
  );
}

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
          return { failed: Option.none<AgentBootRow>(), paused: false };
        }

        return yield* failedInLock(agentId, BOOT_FAILURE.NO_RESPONSE, at, attempt);
      }),
      (ended) => ended.paused,
    ),
    (ended) => Option.isSome(ended.failed),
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

export function resumeAgentBoot(
  agentId: string,
  at: Date,
  attempt: number,
): AgentBootEffect<Option.Option<AgentBootRow>> {
  return underAgentQueueLock(
    agentId,
    Effect.gen(function* () {
      if (Option.isNone(yield* findLapsedOf({ agentId, now: at }))) return Option.none();

      return yield* moved(agentId, {
        attempt,
        from: BOOTING_PHASES,
        to: BOOT_PHASE.STARTING,
        at,
        keepsPhaseAt: true,
      });
    }),
    () => false,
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
