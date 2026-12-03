import type { DatabaseServices } from "@repo/database/core/query";
import { causeKind } from "@repo/runtime/effect";
import type { Sandbox } from "@repo/sandbox";
import { Cause, Clock, Data, Effect, Predicate, type Redacted } from "effect";
import type { SandboxReleaseSweep } from "../agents/session-sandboxes.js";
import {
  bearerMatchesSecret,
  errorResponse,
  HOSTED_API_ERROR,
  HOSTED_HTTP_STATUS,
  jsonResponse,
} from "../http/http.js";
import { type LateCatches, lateCatches } from "./late-catch.js";

type SweepRead<A> = Effect.Effect<A, unknown, DatabaseServices | Sandbox>;

interface MaintenanceSweeps {
  pruneSyncLog: (now: number) => SweepRead<number>;
  reconcileAgents: (now: number, late: LateCatches) => SweepRead<number>;
  republishTurns: (now: number, late: LateCatches) => SweepRead<number>;
  keepSandboxesUp: (now: number, late: LateCatches) => SweepRead<number>;
  resumeWaitedTurns: (now: number, late: LateCatches) => SweepRead<number>;
  releaseHeldPushes: (now: number, late: LateCatches) => SweepRead<number>;
  refreshLiveActivities: (now: number) => SweepRead<number>;
  markAwayHosts: (now: number, late: LateCatches) => SweepRead<number>;
  markCommandsAway: (now: number, late: LateCatches) => SweepRead<number>;
  pruneMachineAsks: (now: number) => SweepRead<number>;
  releaseSandboxes: (now: number) => SweepRead<SandboxReleaseSweep>;
  purgeAttachmentBlobs: (now: number) => SweepRead<number>;
  moveAttachmentsToBlob: (now: number) => SweepRead<number>;
  moveJournalImages: (now: number) => SweepRead<number>;
  markTranscriptsForResume: (now: number) => SweepRead<number>;
}

interface SweepMonitor {
  readonly run: <A, E, R>(sweep: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>;
}

export interface MaintenanceSweepOptions extends MaintenanceSweeps {
  request: Request;
  cronSecret: Redacted.Redacted | undefined;
  monitor: SweepMonitor;
}

interface MaintenanceSweepAnswer {
  syncLog: Swept<number>;
  turns: Swept<number>;
  republished: Swept<number>;
  keptUp: Swept<number>;
  resumed: Swept<number>;
  heldPushes: Swept<number>;
  liveActivities: Swept<number>;
  awayHosts: Swept<number>;
  commandsAway: Swept<number>;
  machineAsks: Swept<number>;
  sandboxReleases: Swept<SandboxReleaseSweep>;
  attachmentBlobs: Swept<number>;
  attachmentsMoved: Swept<number>;
  journalImages: Swept<number>;
  transcriptMarks: Swept<number>;
}

const SWEEP_FAILED = { failed: true } as const;

type Swept<A> = A | typeof SWEEP_FAILED;

class SweepsFailed extends Data.TaggedError("SweepsFailed")<{
  readonly answer: MaintenanceSweepAnswer;
}> {}

const isolated = <A>(name: string, sweep: SweepRead<A>): SweepRead<Swept<A>> =>
  sweep.pipe(
    Effect.catchCause((cause) =>
      Cause.hasInterruptsOnly(cause)
        ? Effect.failCause(cause)
        : Effect.as(Effect.logError(`the ${name} sweep failed: ${causeKind(cause)}`), SWEEP_FAILED),
    ),
  );

const DUE_BASIS = {
  ROW: "row",
  NONE: "none",
} as const;

type DueBasis = (typeof DUE_BASIS)[keyof typeof DUE_BASIS];

const actedOf = (swept: number | SandboxReleaseSweep | typeof SWEEP_FAILED): number =>
  Predicate.isNumber(swept) ? swept : "published" in swept ? swept.published : 0;

// Note that one line is logged per job per run, for the shadow signal that tells a job's event or timer path has taken its work: `lateCaught` counts the items acted on whose due time passed more than `LATE_CATCH.GRACE_MS` before the read. A job with a `none` basis has no due time per item (an age-based cleanup), so its `lateCaught` is all it acted on.
const counted = <A extends number | SandboxReleaseSweep>(
  name: string,
  basis: DueBasis,
  run: (late: LateCatches) => SweepRead<A>,
): SweepRead<Swept<A>> =>
  Effect.gen(function* () {
    const late = lateCatches();
    const swept = yield* isolated(name, run(late));

    if (swept !== SWEEP_FAILED) {
      const acted = actedOf(swept);

      yield* Effect.logInfo("a maintenance sweep job ran").pipe(
        Effect.annotateLogs({
          sweepJob: name,
          acted,
          lateCaught: basis === DUE_BASIS.NONE ? acted : late.count(),
          dueBasis: basis,
        }),
      );
    }

    return swept;
  });

const sweepAll = /* @__PURE__ */ Effect.fn("web/sweepAll")(function* (
  sweeps: MaintenanceSweeps,
): Effect.fn.Return<MaintenanceSweepAnswer, unknown, DatabaseServices | Sandbox> {
  const now = yield* Clock.currentTimeMillis;

  return {
    syncLog: yield* counted("pruneSyncLog", DUE_BASIS.NONE, () => sweeps.pruneSyncLog(now)),
    turns: yield* counted("reconcileAgents", DUE_BASIS.ROW, (late) =>
      sweeps.reconcileAgents(now, late),
    ),
    republished: yield* counted("republishTurns", DUE_BASIS.ROW, (late) =>
      sweeps.republishTurns(now, late),
    ),
    keptUp: yield* counted("keepSandboxesUp", DUE_BASIS.ROW, (late) =>
      sweeps.keepSandboxesUp(now, late),
    ),
    resumed: yield* counted("resumeWaitedTurns", DUE_BASIS.ROW, (late) =>
      sweeps.resumeWaitedTurns(now, late),
    ),
    heldPushes: yield* counted("releaseHeldPushes", DUE_BASIS.ROW, (late) =>
      sweeps.releaseHeldPushes(now, late),
    ),
    liveActivities: yield* counted("refreshLiveActivities", DUE_BASIS.NONE, () =>
      sweeps.refreshLiveActivities(now),
    ),
    awayHosts: yield* counted("markAwayHosts", DUE_BASIS.ROW, (late) =>
      sweeps.markAwayHosts(now, late),
    ),
    commandsAway: yield* counted("markCommandsAway", DUE_BASIS.ROW, (late) =>
      sweeps.markCommandsAway(now, late),
    ),
    machineAsks: yield* counted("pruneMachineAsks", DUE_BASIS.NONE, () =>
      sweeps.pruneMachineAsks(now),
    ),
    sandboxReleases: yield* counted("releaseSandboxes", DUE_BASIS.NONE, () =>
      sweeps.releaseSandboxes(now),
    ),
    attachmentBlobs: yield* counted("purgeAttachmentBlobs", DUE_BASIS.NONE, () =>
      sweeps.purgeAttachmentBlobs(now),
    ),
    attachmentsMoved: yield* isolated("moveAttachmentsToBlob", sweeps.moveAttachmentsToBlob(now)),
    journalImages: yield* isolated("moveJournalImages", sweeps.moveJournalImages(now)),
    transcriptMarks: yield* isolated(
      "markTranscriptsForResume",
      sweeps.markTranscriptsForResume(now),
    ),
  };
});

export const handleMaintenanceSweep = /* @__PURE__ */ Effect.fn("web/handleMaintenanceSweep")(
  function* (
    options: MaintenanceSweepOptions,
  ): Effect.fn.Return<Response, unknown, DatabaseServices | Sandbox> {
    const { request } = options;

    if (request.method !== "GET") {
      return errorResponse(
        HOSTED_HTTP_STATUS.METHOD_NOT_ALLOWED,
        HOSTED_API_ERROR.METHOD_NOT_ALLOWED,
      );
    }

    const secret = options.cronSecret;

    if (secret === undefined) {
      return errorResponse(HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE, HOSTED_API_ERROR.UNAVAILABLE);
    }

    if (!bearerMatchesSecret(request, secret)) {
      return errorResponse(HOSTED_HTTP_STATUS.UNAUTHORIZED, HOSTED_API_ERROR.INVALID_TOKEN);
    }

    const ran: MaintenanceSweepAnswer | SweepsFailed = yield* options.monitor
      .run(
        Effect.flatMap(sweepAll(options), (answer) =>
          Object.values(answer).some((swept) => swept === SWEEP_FAILED)
            ? Effect.fail(new SweepsFailed({ answer }))
            : Effect.succeed(answer),
        ),
      )
      .pipe(
        Effect.catch((failure) =>
          failure instanceof SweepsFailed ? Effect.succeed(failure) : Effect.fail(failure),
        ),
      );

    return ran instanceof SweepsFailed
      ? jsonResponse(HOSTED_HTTP_STATUS.INTERNAL_ERROR, ran.answer)
      : jsonResponse(HOSTED_HTTP_STATUS.OK, ran);
  },
);
