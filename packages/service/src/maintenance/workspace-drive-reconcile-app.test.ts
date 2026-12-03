import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { noDatabase } from "@repo/database/testing/no-database";
import { memorySandbox } from "@repo/sandbox/testing";
import { noNetwork } from "@repo/wire/testing";
import { Effect, Layer, Redacted } from "effect";
import { HttpRouter } from "effect/http";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import { fixtureGitHubApp, overNoGitHub } from "../testing/github-app-fake.js";
import { WORKSPACE_DRIVE_RECONCILE_PATH } from "./maintenance-bounds.js";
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
    previewApiKeys: {},
  };
}

const reconcile = (cronSecret: string | undefined, bearer: string) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      noDatabase,
      noNetwork,
      overNoGitHub(fixtureGitHubApp(undefined)),
      memorySandbox().layer,
      Layer.succeed(HostedEnvironment, environment(cronSecret)),
    );

    const { handler, dispose } = HttpRouter.toWebHandler(
      workspaceDriveReconcileApp().pipe(HttpRouter.provideRequest(services)),
      { disableLogger: true },
    );

    const request = new Request(`https://app.test${WORKSPACE_DRIVE_RECONCILE_PATH}`, {
      headers: { authorization: `Bearer ${bearer}` },
    });

    const response = yield* Effect.promise(() => handler(request));
    yield* Effect.promise(() => dispose());

    return response.status;
  });

it.effect("a call to a deployment without its cron secret asks for no build", () =>
  Effect.gen(function* () {
    assert.equal(yield* reconcile(undefined, "anything"), 503);
  }),
);

it.effect("a call that is not the cron's asks for no build", () =>
  Effect.gen(function* () {
    assert.equal(yield* reconcile(CRON_SECRET, "not-the-secret"), 401);
  }),
);
