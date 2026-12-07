import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { noDatabase } from "@repo/database/testing/no-database";
import { namespacedSandbox, Sandbox } from "@repo/sandbox";
import { memorySandbox } from "@repo/sandbox/testing";
import { noNetwork } from "@repo/wire/testing";
import { ConfigProvider, Effect, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { AgentImage } from "../agents/coder-host/agent-image.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import { modelCatalogOf } from "../providers/model-catalog.js";
import { fixtureGitHubApp, overNoGitHub } from "../testing/github-app-fake.js";
import { SANDBOX_PATH_CHECK, sandboxPathApp } from "./sandbox-path-app.js";

const SECRET = "sandbox-path-secret-1";

const PREVIEW_NAMESPACE = "preview-1-";

const environment: HostedEnvironmentValues = {
  posthogPersonalApiKey: undefined,
  posthogProjectId: undefined,
  posthogApiHost: undefined,
  posthogProjectApiKey: undefined,
  posthogIngestHost: undefined,
  cronSecret: undefined,
  githubWebhookSecret: undefined,
  providerKeyEncryptionKeys: undefined,
  titleAnthropicApiKey: undefined,
  previewApiKeys: {},
};

const unreached = Effect.die("the check reached the agents' image");

const idleImage = Layer.succeed(AgentImage, {
  runner: unreached,
  provision: unreached,
  base: () => unreached,
  baseGone: () => unreached,
  fromBase: () => () => unreached,
});

const sandboxIn = (namespace: string) =>
  Layer.effect(
    Sandbox,
    Effect.map(Effect.service(Sandbox), (sandbox) =>
      namespacedSandbox(sandbox, { namespace, holds: (id) => id.startsWith(namespace) }),
    ),
  ).pipe(Layer.provide(memorySandbox().layer));

const answered = (namespace: string, secret: string | undefined, bearer: string) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      noDatabase,
      noNetwork,
      overNoGitHub(fixtureGitHubApp(undefined)),
      sandboxIn(namespace),
      Layer.succeed(HostedEnvironment, environment),
      modelCatalogOf([]),
      ConfigProvider.layer(
        ConfigProvider.fromUnknown(
          secret === undefined ? {} : { [SANDBOX_PATH_CHECK.SECRET]: secret },
        ),
      ),
    );

    const { handler, dispose } = HttpRouter.toWebHandler(
      sandboxPathApp(idleImage, {}).pipe(HttpRouter.provideRequest(services)),
      { disableLogger: true },
    );

    const request = new Request(`https://app.test${SANDBOX_PATH_CHECK.PATH}`, {
      method: "POST",
      headers: { authorization: `Bearer ${bearer}` },
    });

    const response = yield* Effect.promise(() => handler(request));
    yield* Effect.promise(() => dispose());

    return { status: response.status, body: yield* Effect.promise(() => response.text()) };
  });

it.effect("the sandbox path check is not found on the production deployment", () =>
  Effect.gen(function* () {
    assert.equal((yield* answered("", SECRET, SECRET)).status, 404);
  }),
);

it.effect("the sandbox path check is unavailable where its secret is unset", () =>
  Effect.gen(function* () {
    assert.equal((yield* answered(PREVIEW_NAMESPACE, undefined, "anything")).status, 503);
  }),
);

it.effect("the sandbox path check refuses a caller without its secret", () =>
  Effect.gen(function* () {
    assert.equal((yield* answered(PREVIEW_NAMESPACE, SECRET, "not-the-secret")).status, 401);
  }),
);

it.effect("the sandbox path check answers a failure with the phase it failed in", () =>
  Effect.gen(function* () {
    const { status, body } = yield* answered(PREVIEW_NAMESPACE, SECRET, SECRET);

    assert.equal(status, 500);
    assert.equal(JSON.parse(body).phase, "preflight: report read");
  }),
);
