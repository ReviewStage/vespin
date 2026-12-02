import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { noDatabase } from "@repo/database/testing/no-database";
import { memorySandbox } from "@repo/sandbox/testing";
import { Effect, Layer, Redacted } from "effect";
import { HOSTED_API_ERROR } from "../http/http.js";
import { MAINTENANCE_SWEEP_PATH } from "./maintenance-bounds.js";
import { handleMaintenanceSweep, type MaintenanceSweepOptions } from "./maintenance-sweep.js";

const CRON_SECRET = Redacted.make("cron-secret-1");

/** The scheduler's call; `null` sends no bearer at all. */
function sweepRequest(
  authorization: string | null = `Bearer ${Redacted.value(CRON_SECRET)}`,
): Request {
  return new Request(`https://app.test${MAINTENANCE_SWEEP_PATH}`, {
    method: "GET",
    headers: authorization === null ? {} : { authorization },
  });
}

/** The instant each sweep was handed, recorded for the test to read back. */
interface Recorded {
  syncLog: number[];
  turns: number[];
  republished: number[];
  keptUp: number[];
  resumed: number[];
  heldPushes: number[];
  liveActivities: number[];
  awayHosts: number[];
  commandsAway: number[];
  machineAsks: number[];
  sandboxReleases: number[];
  attachmentBlobs: number[];
  attachmentsMoved: number[];
  journalImages: number[];
  transcriptMarks: number[];
}

function sweepOptions(overrides: Partial<MaintenanceSweepOptions> = {}) {
  const recorded: Recorded = {
    syncLog: [],
    turns: [],
    republished: [],
    keptUp: [],
    resumed: [],
    heldPushes: [],
    liveActivities: [],
    awayHosts: [],
    commandsAway: [],
    machineAsks: [],
    sandboxReleases: [],
    attachmentBlobs: [],
    attachmentsMoved: [],
    journalImages: [],
    transcriptMarks: [],
  };

  const options: MaintenanceSweepOptions = {
    request: sweepRequest(),
    cronSecret: CRON_SECRET,
    monitor: { run: (sweep) => sweep },
    pruneSyncLog: (now) =>
      Effect.sync(() => {
        recorded.syncLog.push(now);

        return 5;
      }),
    reconcileAgents: (now) =>
      Effect.sync(() => {
        recorded.turns.push(now);

        return 0;
      }),
    republishTurns: (now) =>
      Effect.sync(() => {
        recorded.republished.push(now);

        return 0;
      }),
    keepSandboxesUp: (now) =>
      Effect.sync(() => {
        recorded.keptUp.push(now);

        return 0;
      }),
    resumeWaitedTurns: (now) =>
      Effect.sync(() => {
        recorded.resumed.push(now);

        return 0;
      }),
    releaseHeldPushes: (now) =>
      Effect.sync(() => {
        recorded.heldPushes.push(now);

        return 0;
      }),
    refreshLiveActivities: (now) =>
      Effect.sync(() => {
        recorded.liveActivities.push(now);

        return 0;
      }),
    markAwayHosts: (now) =>
      Effect.sync(() => {
        recorded.awayHosts.push(now);

        return 0;
      }),
    markCommandsAway: (now) =>
      Effect.sync(() => {
        recorded.commandsAway.push(now);

        return 0;
      }),
    pruneMachineAsks: (now) =>
      Effect.sync(() => {
        recorded.machineAsks.push(now);

        return 0;
      }),
    releaseSandboxes: (now) =>
      Effect.sync(() => {
        recorded.sandboxReleases.push(now);

        return { due: 0, published: 0 };
      }),
    purgeAttachmentBlobs: (now) =>
      Effect.sync(() => {
        recorded.attachmentBlobs.push(now);

        return 0;
      }),
    moveAttachmentsToBlob: (now) =>
      Effect.sync(() => {
        recorded.attachmentsMoved.push(now);

        return 0;
      }),
    moveJournalImages: (now) =>
      Effect.sync(() => {
        recorded.journalImages.push(now);

        return 0;
      }),
    markTranscriptsForResume: (now) =>
      Effect.sync(() => {
        recorded.transcriptMarks.push(now);

        return 0;
      }),
    ...overrides,
  };

  return { options, recorded };
}

/** The sweep over a client that refuses every statement — the fakes above stand in for every query. */
function sweep(options: MaintenanceSweepOptions) {
  return Effect.flatMap(
    Effect.provide(handleMaintenanceSweep(options), Layer.merge(noDatabase, memorySandbox().layer)),
    (response) =>
      Effect.promise(async () => ({ status: response.status, body: await response.json() })),
  );
}

it.effect("a deployment without CRON_SECRET answers unavailable and sweeps nothing", () =>
  Effect.gen(function* () {
    const { options, recorded } = sweepOptions({ cronSecret: undefined });
    const answer = yield* sweep(options);

    assert.equal(answer.status, 503);
    assert.equal(answer.body.error, HOSTED_API_ERROR.UNAVAILABLE);
    assert.deepEqual(recorded, {
      syncLog: [],
      turns: [],
      republished: [],
      keptUp: [],
      resumed: [],
      heldPushes: [],
      liveActivities: [],
      awayHosts: [],
      commandsAway: [],
      machineAsks: [],
      sandboxReleases: [],
      attachmentBlobs: [],
      attachmentsMoved: [],
      journalImages: [],
      transcriptMarks: [],
    });
  }),
);

it.effect("a wrong or missing bearer is refused and sweeps nothing", () =>
  Effect.gen(function* () {
    const wrong = sweepOptions({ request: sweepRequest("Bearer other") });
    const wrongAnswer = yield* sweep(wrong.options);
    const missing = sweepOptions({ request: sweepRequest(null) });
    const missingAnswer = yield* sweep(missing.options);

    assert.equal(wrongAnswer.status, 401);
    assert.equal(wrongAnswer.body.error, HOSTED_API_ERROR.INVALID_TOKEN);
    assert.equal(missingAnswer.status, 401);
    assert.deepEqual(wrong.recorded, {
      syncLog: [],
      turns: [],
      republished: [],
      keptUp: [],
      resumed: [],
      heldPushes: [],
      liveActivities: [],
      awayHosts: [],
      commandsAway: [],
      machineAsks: [],
      sandboxReleases: [],
      attachmentBlobs: [],
      attachmentsMoved: [],
      journalImages: [],
      transcriptMarks: [],
    });
    assert.deepEqual(missing.recorded, {
      syncLog: [],
      turns: [],
      republished: [],
      keptUp: [],
      resumed: [],
      heldPushes: [],
      liveActivities: [],
      awayHosts: [],
      commandsAway: [],
      machineAsks: [],
      sandboxReleases: [],
      attachmentBlobs: [],
      attachmentsMoved: [],
      journalImages: [],
      transcriptMarks: [],
    });
  }),
);
