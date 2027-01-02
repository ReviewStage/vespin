import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { noDatabase } from "@repo/database/testing/no-database";
import type { SandboxRegistry, VercelSnapshots } from "@repo/sandbox";
import { memorySandbox, memoryVercelSnapshots } from "@repo/sandbox/testing";
import { noNetwork } from "@repo/wire/testing";
import { Effect, Layer, Redacted, Schema } from "effect";
import { HttpRouter } from "effect/http";
import { AgentImage } from "../agents/coder-host/agent-image.js";
import type { DueCheckServices } from "../due-checks/due-check-handler.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import type { GitHubApp } from "../github/github-app.js";
import type { WebRoutes } from "../route.js";
import { fixtureAgentImage } from "../testing/agent-image-fake.js";
import { fixtureGitHubApp, overNoGitHub } from "../testing/github-app-fake.js";
import { noHostedEnvironment } from "../testing/hosted-environment.js";
import { cronRunOf, sentCronRun } from "../testing/sent-cron-runs.js";
import { recordingSentry } from "../testing/sentry-transport.js";
import { maintenanceApp } from "./maintenance-app.js";
import {
  CRON_JOB,
  MAINTENANCE_RECONCILE_PATH,
  MAINTENANCE_RED_PULL_REQUESTS_PATH,
  MAINTENANCE_SWEEP_PATH,
  WORKSPACE_DRIVE_RECONCILE_PATH,
} from "./maintenance-bounds.js";
import { maintenanceReconcileApp } from "./maintenance-reconcile.js";
import { redPullRequestSweepApp } from "./red-pull-request-sweep-app.js";
import { scheduledCallApp } from "./scheduled-call-app.js";
import { workspaceDriveReconcileApp } from "./workspace-drive-reconcile-app.js";

const CRON_SECRET = "cron-secret-1";

function environment(cronSecret: string | undefined): HostedEnvironmentValues {
  return {
    ...noHostedEnvironment,
    cronSecret: cronSecret === undefined ? undefined : Redacted.make(cronSecret),
  };
}

interface ScheduledCall {
  readonly path: HttpRouter.PathInput;
  readonly app: () => WebRoutes<
    DueCheckServices | GitHubApp | HostedEnvironment | SandboxRegistry | VercelSnapshots
  >;
}

interface VercelCron extends ScheduledCall {
  readonly name: string;
  readonly slug: string;
}

const SCHEDULED_CALLS: readonly VercelCron[] = [
  {
    name: "maintenance sweep",
    slug: CRON_JOB.SWEEP,
    path: MAINTENANCE_SWEEP_PATH,
    app: maintenanceApp,
  },
  {
    name: "red pull request sweep",
    slug: CRON_JOB.RED_PULL_REQUESTS,
    path: MAINTENANCE_RED_PULL_REQUESTS_PATH,
    app: redPullRequestSweepApp,
  },
  {
    name: "workspace drive reconcile",
    slug: CRON_JOB.WORKSPACE_DRIVES,
    path: WORKSPACE_DRIVE_RECONCILE_PATH,
    app: workspaceDriveReconcileApp,
  },
  {
    name: "maintenance reconcile",
    slug: CRON_JOB.RECONCILE,
    path: MAINTENANCE_RECONCILE_PATH,
    app: () => maintenanceReconcileApp(Layer.succeed(AgentImage, fixtureAgentImage())),
  },
];

const VercelSchedulesSchema = Schema.Struct({
  schedules: Schema.Record(
    Schema.String,
    Schema.Struct({ path: Schema.String, schedule: Schema.String }),
  ),
});

const vercelSchedules = Object.values(
  Schema.decodeUnknownSync(Schema.fromJsonString(VercelSchedulesSchema))(
    readFileSync(new URL("../../../../vercel.json", import.meta.url), "utf8"),
  ).schedules,
);

const called = (call: ScheduledCall, cronSecret: string | undefined, bearer: string) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      noDatabase,
      noNetwork,
      overNoGitHub(fixtureGitHubApp(undefined)),
      memorySandbox().layer,
      memoryVercelSnapshots().layer,
      Layer.succeed(HostedEnvironment, environment(cronSecret)),
    );

    const { handler, dispose } = HttpRouter.toWebHandler(
      call.app().pipe(HttpRouter.provideRequest(services)),
      { disableLogger: true },
    );

    const request = new Request(`https://app.test${call.path}`, {
      headers: { authorization: `Bearer ${bearer}` },
    });

    const response = yield* Effect.promise(() => handler(request));
    yield* Effect.promise(() => dispose());

    return response.status;
  });

it.effect.each(SCHEDULED_CALLS)(
  "the $name, called on a deployment without its cron secret, runs nothing",
  (call) =>
    Effect.gen(function* () {
      assert.equal(yield* called(call, undefined, "anything"), 503);
    }),
);

it.effect.each(SCHEDULED_CALLS)("the $name, called by other than the cron, runs nothing", (call) =>
  Effect.gen(function* () {
    assert.equal(yield* called(call, CRON_SECRET, "not-the-secret"), 401);
  }),
);

it("every cron Vercel schedules is one of these calls", () => {
  assert.deepEqual(
    vercelSchedules.map(({ path }) => path).sort(),
    SCHEDULED_CALLS.map(({ path }) => path).sort(),
  );
});

it.effect.each(SCHEDULED_CALLS)(
  "the $name, failing, checks in to Sentry on its Vercel schedule as an error with its duration",
  (call) =>
    Effect.gen(function* () {
      const sentry = recordingSentry();
      const scheduled = vercelSchedules.find(({ path }) => path === call.path);
      yield* Effect.provide(called(call, CRON_SECRET, CRON_SECRET), sentry.layer);

      assert.deepEqual(
        sentCronRun(sentry),
        cronRunOf(call.slug, scheduled?.schedule ?? "unscheduled", "error"),
      );
    }),
);

it.effect(
  "a cron call runs its job on the system handle that names it, once its secret holds",
  () =>
    Effect.gen(function* () {
      const jobs: unknown[] = [];

      const call: ScheduledCall = {
        path: "/api/test/scheduled",
        app: () =>
          scheduledCallApp("/api/test/scheduled", "test-job", () =>
            Effect.map(Database, (db) => ({ heard: jobs.push("job" in db && db.job) })),
          ),
      };

      assert.equal(yield* called(call, CRON_SECRET, "not-the-secret"), 401);
      assert.deepEqual(jobs, []);
      assert.equal(yield* called(call, CRON_SECRET, CRON_SECRET), 200);
      assert.deepEqual(jobs, ["test-job"]);
    }),
);
