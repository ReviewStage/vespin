import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { noDatabase } from "@repo/database/testing/no-database";
import { memorySandbox } from "@repo/sandbox/testing";
import { Effect, Layer, Redacted } from "effect";
import { HOSTED_API_ERROR } from "../http/http.js";
import { MAINTENANCE_SWEEP_PATH } from "./maintenance-bounds.js";
import { handleMaintenanceSweep, type MaintenanceSweepOptions } from "./maintenance-sweep.js";

const CRON_SECRET = Redacted.make("cron-secret-1");

function sweepRequest(
  authorization: string | null = `Bearer ${Redacted.value(CRON_SECRET)}`,
): Request {
  return new Request(`https://app.test${MAINTENANCE_SWEEP_PATH}`, {
    method: "GET",
    headers: authorization === null ? {} : { authorization },
  });
}

interface Recorded {
  putAway: number[];
  awayHosts: number[];
  commandsAway: number[];
  deletedSandboxes: number[];
  sandboxRecords: number[];
  attachmentBlobs: number[];
  quietTasks: number[];
}

function sweepOptions(overrides: Partial<MaintenanceSweepOptions> = {}) {
  const recorded: Recorded = {
    putAway: [],
    awayHosts: [],
    commandsAway: [],
    deletedSandboxes: [],
    sandboxRecords: [],
    attachmentBlobs: [],
    quietTasks: [],
  };

  const options: MaintenanceSweepOptions = {
    request: sweepRequest(),
    cronSecret: CRON_SECRET,
    monitor: { run: (sweep) => sweep },
    putAwaySandboxes: (now) =>
      Effect.sync(() => {
        recorded.putAway.push(now);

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
    releaseDeletedSandboxes: (now) =>
      Effect.sync(() => {
        recorded.deletedSandboxes.push(now);

        return 0;
      }),
    pruneSandboxRecords: (now) =>
      Effect.sync(() => {
        recorded.sandboxRecords.push(now);

        return 0;
      }),
    purgeAttachmentBlobs: (now) =>
      Effect.sync(() => {
        recorded.attachmentBlobs.push(now);

        return 0;
      }),
    nudgeQuietTasks: (now) =>
      Effect.sync(() => {
        recorded.quietTasks.push(now);

        return 0;
      }),
    ...overrides,
  };

  return { options, recorded };
}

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
      putAway: [],
      awayHosts: [],
      commandsAway: [],
      deletedSandboxes: [],
      sandboxRecords: [],
      attachmentBlobs: [],
      quietTasks: [],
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
      putAway: [],
      awayHosts: [],
      commandsAway: [],
      deletedSandboxes: [],
      sandboxRecords: [],
      attachmentBlobs: [],
      quietTasks: [],
    });
    assert.deepEqual(missing.recorded, {
      putAway: [],
      awayHosts: [],
      commandsAway: [],
      deletedSandboxes: [],
      sandboxRecords: [],
      attachmentBlobs: [],
      quietTasks: [],
    });
  }),
);
