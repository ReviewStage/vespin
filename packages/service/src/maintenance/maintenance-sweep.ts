import type { DatabaseServices } from "@repo/database/core/query";
import { causeKind } from "@repo/runtime/effect";
import type { Sandbox } from "@repo/sandbox";
import { Cause, Clock, Data, Effect, type Redacted } from "effect";
import type { SandboxReleaseSweep } from "../agents/session-sandboxes.js";
import {
  bearerMatchesSecret,
  errorResponse,
  HOSTED_API_ERROR,
  HOSTED_HTTP_STATUS,
  jsonResponse,
} from "../http/http.js";

type SweepRead<A> = Effect.Effect<A, unknown, DatabaseServices | Sandbox>;

interface MaintenanceSweeps {
  pruneSyncLog: (now: number) => SweepRead<number>;
  reconcileAgents: (now: number) => SweepRead<number>;
  republishTurns: (now: number) => SweepRead<number>;
  keepSandboxesUp: (now: number) => SweepRead<number>;
  resumeWaitedTurns: (now: number) => SweepRead<number>;
  releaseHeldPushes: (now: number) => SweepRead<number>;
  refreshLiveActivities: (now: number) => SweepRead<number>;
  markAwayHosts: (now: number) => SweepRead<number>;
  markCommandsAway: (now: number) => SweepRead<number>;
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

export const SWEEP_FAILED = { failed: true } as const;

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

const sweepAll = /* @__PURE__ */ Effect.fn("web/sweepAll")(function* (
  sweeps: MaintenanceSweeps,
): Effect.fn.Return<MaintenanceSweepAnswer, unknown, DatabaseServices | Sandbox> {
  const now = yield* Clock.currentTimeMillis;

  return {
    syncLog: yield* isolated("pruneSyncLog", sweeps.pruneSyncLog(now)),
    turns: yield* isolated("reconcileAgents", sweeps.reconcileAgents(now)),
    republished: yield* isolated("republishTurns", sweeps.republishTurns(now)),
    keptUp: yield* isolated("keepSandboxesUp", sweeps.keepSandboxesUp(now)),
    resumed: yield* isolated("resumeWaitedTurns", sweeps.resumeWaitedTurns(now)),
    heldPushes: yield* isolated("releaseHeldPushes", sweeps.releaseHeldPushes(now)),
    liveActivities: yield* isolated("refreshLiveActivities", sweeps.refreshLiveActivities(now)),
    awayHosts: yield* isolated("markAwayHosts", sweeps.markAwayHosts(now)),
    commandsAway: yield* isolated("markCommandsAway", sweeps.markCommandsAway(now)),
    machineAsks: yield* isolated("pruneMachineAsks", sweeps.pruneMachineAsks(now)),
    sandboxReleases: yield* isolated("releaseSandboxes", sweeps.releaseSandboxes(now)),
    attachmentBlobs: yield* isolated("purgeAttachmentBlobs", sweeps.purgeAttachmentBlobs(now)),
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
