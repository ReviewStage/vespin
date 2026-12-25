import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { setWorkspaceExperiment } from "@repo/database/models/workspace-experiment-store";
import { user } from "@repo/database/schemas/auth";
import { getTestDB, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import { CLIENT_HEADER, CLIENT_PLATFORM, HOSTED_API_VERSION } from "@repo/features/client-identity";
import { MODEL_PROVIDER, modelsAnswerSchema, XAI_API_VERSION } from "@repo/features/models-wire";
import { PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import { EXPERIMENT } from "@repo/settings";
import { unparsedWire } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Clock, Effect, Layer, Option, Result } from "effect";
import { SqlClient } from "effect/sql";
import { expect } from "vitest";
import { HostedEnvironment } from "../environment.js";
import { modelCatalogOf, type OfferedModel } from "../providers/model-catalog.js";
import { AGENT_KEY_RING, connectAgentApiKeys } from "../testing/agent-credentials.js";
import { hostedAnswer } from "../testing/hosted-route.js";
import { RIG_ENVIRONMENT } from "../testing/runner-rig.js";
import { modelsProcedures } from "./models-procedures.js";

const MODELS_URL = "https://app.test/api/models";

const OPUS = "anthropic/claude-opus-5.5";

const GROK = "xai/grok-build";

const CATALOG: readonly OfferedModel[] = [
  {
    id: OPUS,
    name: "Claude Opus 5.5",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: ["high"],
  },
  {
    id: GROK,
    name: "Grok Build",
    provider: MODEL_PROVIDER.XAI,
    efforts: ["default"],
  },
];

const missingOf = (text: string) => {
  const read = readEither(modelsAnswerSchema)(unparsedWire(JSON.parse(text)));

  if (Result.isFailure(read)) throw new Error(`not the wire's: ${read.failure.refusal}`);

  return read.success.models
    .filter((model) => model.id === OPUS)
    .map((model) => [model.id, model.credentialMissing === true]);
};

const modelsAsked = Effect.gen(function* () {
  const procedures = modelsProcedures({
    resolveUserId: (incoming) =>
      Effect.succeed(
        Option.fromNullishOr(
          incoming.headers.get("authorization")?.replace("Bearer ", "") ?? undefined,
        ),
      ),
  });

  const services = Layer.mergeAll(
    Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
    Layer.succeed(Database, yield* Database),
    Layer.succeed(Clock.Clock, yield* Clock.Clock),
    Layer.succeed(HostedEnvironment, {
      ...RIG_ENVIRONMENT,
      providerKeyEncryptionKeys: AGENT_KEY_RING,
    }),
    modelCatalogOf(CATALOG),
  );

  const ask = (userId: string, workspaceId?: string, apiVersion = HOSTED_API_VERSION) =>
    Effect.gen(function* () {
      const url = new URL(MODELS_URL);

      if (workspaceId !== undefined) url.searchParams.set("workspaceId", workspaceId);

      const response = yield* hostedAnswer(
        { models: procedures },
        services,
        new Request(url, {
          headers: {
            authorization: `Bearer ${userId}`,
            [CLIENT_HEADER.CLIENT]: `${CLIENT_PLATFORM.DESKTOP}/1.0.0`,
            [CLIENT_HEADER.API_VERSION]: String(apiVersion),
          },
        }),
      );

      return {
        status: response.status,
        text: yield* Effect.promise(() => response.text()),
      };
    });

  return ask;
});

it.layer(getTestDB())("the models route", (it) => {
  it.effect(
    "marks a model runnable from the keys of the workspace it names, of the home workspace when it names none, and refuses a workspace the caller is not in",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const [owner, outsider] = [`user-${randomUUID()}`, `user-${randomUUID()}`];

        for (const id of [owner, outsider]) {
          yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });
        }

        const keyed = yield* openWorkspace(owner);
        yield* connectAgentApiKeys(owner, { providers: [PROVIDER_KEY_PROVIDER.ANTHROPIC] });
        const unkeyed = yield* openWorkspace(owner);
        yield* openAgentOnOwnTask(owner, unkeyed);
        yield* openWorkspace(outsider);

        const ask = yield* modelsAsked;

        const inKeyed = yield* ask(owner, keyed);
        const inUnkeyed = yield* ask(owner, unkeyed);

        expect(missingOf(inKeyed.text)).toEqual([[OPUS, false]]);
        expect(missingOf(inUnkeyed.text)).toEqual([[OPUS, true]]);
        expect(missingOf((yield* ask(owner)).text)).toEqual([[OPUS, true]]);
        expect((yield* ask(outsider, keyed)).status).toBe(400);
      }),
  );

  it.effect("offers xAI's models only where Grok Build is on, to a client that reads them", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const owner = `user-${randomUUID()}`;
      yield* db.insert(user).values({ id: owner, name: "Test User", email: `${owner}@app.test` });
      const on = yield* openWorkspace(owner);
      const off = yield* openWorkspace(owner);
      yield* setWorkspaceExperiment({
        organizationId: on,
        experiment: EXPERIMENT.GROK_BUILD,
        on: true,
        by: owner,
      });
      const ask = yield* modelsAsked;

      const offers = (workspaceId: string, apiVersion?: number) =>
        Effect.map(ask(owner, workspaceId, apiVersion), ({ text }) => text.includes(GROK));

      expect(yield* offers(on)).toBe(true);
      expect(yield* offers(on, XAI_API_VERSION - 1)).toBe(false);
      expect(yield* offers(off)).toBe(false);
    }),
  );
});
