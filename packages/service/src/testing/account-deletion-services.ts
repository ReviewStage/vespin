import { memorySandbox } from "@repo/sandbox/testing";
import { noNetwork } from "@repo/wire/testing";
import { Effect, Layer } from "effect";
import { SignInRevocation } from "../auth/sign-in-revocation.js";
import { HostedEnvironment } from "../environment.js";
import { fixtureGitHubApp, overNoGitHub } from "./github-app-fake.js";
import { CONNECTOR_ASKED_NOTHING, integrationConnectOf } from "./integration-connect.js";

export const accountDeletionTestServices = Layer.mergeAll(
  Layer.succeed(HostedEnvironment, {
    posthogPersonalApiKey: undefined,
    posthogProjectId: undefined,
    posthogApiHost: undefined,
    posthogProjectApiKey: undefined,
    posthogIngestHost: undefined,
    cronSecret: undefined,
    githubWebhookSecret: undefined,
    providerKeyEncryptionKeys: undefined,
    titleAnthropicApiKey: undefined,
    voiceOpenAiApiKey: undefined,
    suggestionsOpenAiApiKey: undefined,
    previewApiKeys: {},
    onPreview: false,
  }),
  integrationConnectOf(() => ({ ...CONNECTOR_ASKED_NOTHING, revoke: () => Effect.void })),
  SignInRevocation.layer(undefined).pipe(Layer.provide(overNoGitHub(fixtureGitHubApp(undefined)))),
  memorySandbox().layer,
  noNetwork,
);
