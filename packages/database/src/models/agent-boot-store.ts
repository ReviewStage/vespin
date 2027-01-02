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
  UNSETTLED_BOOT_PHASES,
} from "@repo/features/agent-boot";
import { QUEUE_PAUSE } from "@repo/features/agent-queue-wire";
import type { AgentAttachment } from "@repo/features/agent-wire";
import { and, asc, eq, gt, inArray, isNotNull, isNull, lte, type SQL, sql } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { type AgentBootState, AgentBootStateSchema } from "../agent-boot-state.js";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { findRowOption, findRows, type RowOf } from "../core/rows.js";
import { agentTable } from "../schemas/agent.js";
import { queuedMessage } from "../schemas/agent-queue.js";
import { AGENT_BOOT } from "./agent-boot-columns.js";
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

export interface AgentBootRow {
  readonly agentId: string;
  readonly attempt: number;
  readonly phase: BootPhase;
  readonly phaseAt: Date;
  readonly deadlineAt: Date;
  readonly failure: BootFailure | undefined;
  readonly step: BootStep | undefined;
}

const BOOT_ROW_DECODERS = { bootState: AgentBootStateSchema };

export const BootPhaseColumnSchema = Schema.NullOr(Schema.Literals(PHASES));

const BOOT_COLUMNS = { agentId: agentTable.id, bootState: agentTable.bootState };

function bootOf({ agentId, bootState }: RowOf<typeof findBoots>): AgentBootRow {
  return {
    agentId,
    attempt: bootState.attempt,
    phase: bootState.phase,
    phaseAt: bootState.phaseAt,
    deadlineAt: bootState.deadlineAt,
    failure: bootState.failure ?? undefined,
    step: bootState.step ?? undefined,
  };
}

const withBootState = (changed: Partial<AgentBootState>): SQL =>
  sql`${agentTable.bootState} || ${JSON.stringify(changed)}::jsonb`;

const withNextAttempt = (changed: Partial<AgentBootState>): SQL =>
  sql`${withBootState({ ...changed, failure: null, step: null })} || jsonb_build_object('attempt', ${AGENT_BOOT.ATTEMPT} + 1)`;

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
      db
        .select(BOOT_COLUMNS)
        .from(agentTable)
        .where(and(inArray(agentTable.id, agentIds), isNotNull(agentTable.bootState))),
    ),
});

const writeFirstBoot = SqlSchema.findAll({
  Request: Schema.Struct({ agentId: Schema.String, bootState: AgentBootStateSchema }),
  Result: Schema.Struct({ agentId: Schema.String }),
  execute: ({ agentId, bootState }) =>
    Database.use((db) =>
      db
        .update(agentTable)
        .set({ bootState })
        .where(and(eq(agentTable.id, agentId), isNull(agentTable.bootState)))
        .returning({ agentId: agentTable.id }),
    ),
});

const firstBootWritten = (
  agentId: string,
  phase: typeof BOOT_PHASE.STARTING | typeof BOOT_PHASE.READY,
  at: Date,
) =>
  Effect.gen(function* () {
    const written = yield* writeFirstBoot({
      agentId,
      bootState: {
        attempt: 1,
        phase,
        phaseAt: at,
        deadlineAt: deadlineFrom(at),
        failure: null,
        step: null,
        createdAt: yield* DateTime.nowAsDate,
      },
    });

    return written.length > 0;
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
  execute: ({ agentId, attempt, from, to, at, failure, nextAttempt, keepsPhaseAt }) => {
    const changed = {
      phase: to,
      ...(keepsPhaseAt ? undefined : { phaseAt: at.getTime() }),
      deadlineAt: deadlineFrom(at).getTime(),
      ...(failure === null ? undefined : { failure }),
    };

    return Database.use((db) =>
      db
        .update(agentTable)
        .set({ bootState: nextAttempt ? withNextAttempt(changed) : withBootState(changed) })
        .where(
          and(
            eq(agentTable.id, agentId),
            inArray(AGENT_BOOT.PHASE, from),
            attempt === null ? undefined : eq(AGENT_BOOT.ATTEMPT, attempt),
          ),
        )
        .returning(BOOT_COLUMNS),
    );
  },
});

const updateStep = SqlSchema.void({
  Request: Schema.Struct({ agentId: Schema.String, step: Schema.Literals(BOOT_STEPS) }),
  execute: ({ agentId, step }) =>
    Database.use((db) =>
      db
        .update(agentTable)
        .set({ bootState: withBootState({ step }) })
        .where(and(eq(agentTable.id, agentId), inArray(AGENT_BOOT.PHASE, BOOTING_PHASES))),
    ),
});

const updateAwaitingImage = findRows({
  Request: Schema.Struct({ agentId: Schema.String, attempt: Schema.Number, at: Schema.Date }),
  decode: BOOT_ROW_DECODERS,
  execute: ({ agentId, attempt, at }) =>
    Database.use((db) =>
      db
        .update(agentTable)
        .set({
          bootState: withBootState({
            step: BOOT_STEP.IMAGE,
            deadlineAt: at.getTime() + BOOT_BOUNDS.IMAGE_RECHECK_MS,
          }),
        })
        .where(
          and(
            eq(agentTable.id, agentId),
            eq(AGENT_BOOT.ATTEMPT, attempt),
            inArray(AGENT_BOOT.PHASE, BOOTING_PHASES),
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
        .update(agentTable)
        .set({
          bootState: withBootState({
            step: BOOT_STEP.SANDBOX_LIMIT,
            deadlineAt: startAt.getTime(),
          }),
        })
        .where(
          and(
            eq(agentTable.id, agentId),
            eq(AGENT_BOOT.ATTEMPT, attempt),
            inArray(AGENT_BOOT.PHASE, BOOTING_PHASES),
            gt(AGENT_BOOT.PHASE_AT, movedSince(startAt).getTime()),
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
        .update(agentTable)
        .set({ bootState: null })
        .where(and(eq(agentTable.id, agentId), eq(AGENT_BOOT.PHASE, BOOT_PHASE.READY))),
    ),
});

function lapsedAt(now: Date) {
  return and(
    isNotNull(agentTable.bootState),
    inArray(AGENT_BOOT.PHASE, UNSETTLED_BOOT_PHASES),
    lte(AGENT_BOOT.DEADLINE_AT, now.getTime()),
    sql`not (${AGENT_BOOT.PHASE} = ${BOOT_PHASE.HANDING_OFF} and coalesce((select ${queuedMessage.editing} or ${queuedMessage.updatedAt} > ${movedSince(now).toISOString()}::timestamptz from ${queuedMessage} where ${queuedMessage.agentId} = ${agentTable.id} order by ${queuedMessage.position} asc limit 1), false))`,
  );
}

const findLapsed = findRows({
  Request: Schema.Struct({ now: Schema.Date, limit: Schema.Number }),
  decode: BOOT_ROW_DECODERS,
  execute: ({ now, limit }) =>
    Database.use((db) =>
      db
        .select(BOOT_COLUMNS)
        .from(agentTable)
        .where(lapsedAt(now))
        .orderBy(asc(AGENT_BOOT.DEADLINE_AT))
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
        .from(agentTable)
        .where(and(eq(agentTable.id, agentId), lapsedAt(now))),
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
        yield* firstBootWritten(agentId, BOOT_PHASE.STARTING, at);

        if (first === undefined) return;
        const queued = yield* queueLineInLock(agentId, first.userId, first);
        inserted = queued.inserted;
        const boot = yield* agentBootOf(agentId);

        if (Option.getOrUndefined(boot)?.phase === BOOT_PHASE.READY) {
          yield* pauseInLock(agentId, QUEUE_PAUSE.STOPPED);
        }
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

export function pauseQueueForStop(
  agentId: string,
  at: Date,
  starting: boolean,
): AgentBootEffect<boolean> {
  return Effect.map(
    underAgentQueueLock(
      agentId,
      Effect.gen(function* () {
        const paused = yield* pauseInLock(agentId, QUEUE_PAUSE.STOPPED);

        const sending = (yield* agentQueueNow(agentId)).messages.some((message) =>
          claimedAt(message, at),
        );

        if (sending) return { paused, ended: false };

        const boot = yield* moved(agentId, {
          from: UNSETTLED_BOOT_PHASES,
          to: BOOT_PHASE.READY,
          at,
        });

        const ended =
          Option.isSome(boot) ||
          (starting && (yield* firstBootWritten(agentId, BOOT_PHASE.READY, at)));

        return { paused, ended };
      }),
      ({ paused }) => paused,
    ),
    ({ ended }) => ended,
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
      from: UNSETTLED_BOOT_PHASES,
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
        const lapsed = yield* lapsedAgentBoot(agentId, at);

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
  return !UNSETTLED_BOOT_PHASES.includes(boot.phase);
}

export function endAgentBoot(agentId: string): AgentBootEffect<void> {
  return deleteReady({ agentId });
}
