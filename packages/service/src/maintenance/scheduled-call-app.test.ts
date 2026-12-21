import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { noDatabase } from "@repo/database/testing/no-database";
import { memorySandbox, memoryVercelSnapshots } from "@repo/sandbox/testing";
import { noNetwork } from "@repo/wire/testing";
import { Effect, Layer, Redacted } from "effect";
import { HttpRouter } from "effect/http";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import { fixtureGitHubApp, overNoGitHub } from "../testing/github-app-fake.js";
import {
  MAINTENANCE_RECONCILE_PATH,
  WORKSPACE_DRIVE_RECONCILE_PATH,
} from "./maintenance-bounds.js";
import { maintenanceReconcileApp } from "./maintenance-reconcile.js";
import { workspaceDriveReconcileApp } from "./workspace-drive-reconcile-app.js";

const CRON_SECRET = "cron-secret-1";

function environment(cronSecret: string | undefined): HostedEnvironmentValues {
  return {
    posthogPersonalApiKey: undefined,
    posthogProjectId: undefined,
    posthogApiHost: undefined,
    posthogProjectApiKey: undefined,
    posthogIngestHost: undefined,
    cronSecret: cronSecret === undefined ? undefined : Redacted.make(cronSecret),
    githubWebhookSecret: undefined,
    providerKeyEncryptionKeys: undefined,
    titleAnthropicApiKey: undefined,
    voiceOpenAiApiKey: undefined,
    suggestionsOpenAiApiKey: undefined,
    previewApiKeys: {},
    onPreview: false,
  };
}

const SCHEDULED_CALLS = [
  {
    name: "workspace drive reconcile",
    path: WORKSPACE_DRIVE_RECONCILE_PATH,
    app: workspaceDriveReconcileApp,
  },
  { name: "maintenance reconcile", path: MAINTENANCE_RECONCILE_PATH, app: maintenanceReconcileApp },
] as const;

type ScheduledCall = (typeof SCHEDULED_CALLS)[number];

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
