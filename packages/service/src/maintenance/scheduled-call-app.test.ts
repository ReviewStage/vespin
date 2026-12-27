import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { noDatabase } from "@repo/database/testing/no-database";
import { memorySandbox, memoryVercelSnapshots } from "@repo/sandbox/testing";
import { noNetwork } from "@repo/wire/testing";
import { Effect, Layer, Redacted } from "effect";
import { HttpRouter } from "effect/http";
import { AgentImage } from "../agents/coder-host/agent-image.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import { fixtureAgentImage } from "../testing/agent-image-fake.js";
import { fixtureGitHubApp, overNoGitHub } from "../testing/github-app-fake.js";
import { noHostedEnvironment } from "../testing/hosted-environment.js";
import {
  MAINTENANCE_RECONCILE_PATH,
  WORKSPACE_DRIVE_RECONCILE_PATH,
} from "./maintenance-bounds.js";
import { maintenanceReconcileApp } from "./maintenance-reconcile.js";
import { scheduledCallApp } from "./scheduled-call-app.js";
import { workspaceDriveReconcileApp } from "./workspace-drive-reconcile-app.js";

const CRON_SECRET = "cron-secret-1";

function environment(cronSecret: string | undefined): HostedEnvironmentValues {
  return {
    ...noHostedEnvironment,
    cronSecret: cronSecret === undefined ? undefined : Redacted.make(cronSecret),
  };
}

const SCHEDULED_CALLS = [
  {
    name: "workspace drive reconcile",
    path: WORKSPACE_DRIVE_RECONCILE_PATH,
    app: workspaceDriveReconcileApp,
  },
  {
    name: "maintenance reconcile",
    path: MAINTENANCE_RECONCILE_PATH,
    app: () => maintenanceReconcileApp(Layer.succeed(AgentImage, fixtureAgentImage())),
  },
] as const;

type ScheduledCall = Pick<(typeof SCHEDULED_CALLS)[number], "app"> & { readonly path: string };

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

it.effect(
  "a cron call runs its job on the system handle that names it, once its secret holds",
  () =>
    Effect.gen(function* () {
      const jobs: unknown[] = [];

      const call = {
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
