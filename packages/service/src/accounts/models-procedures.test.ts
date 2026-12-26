import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { saveProviderKey, setPlanOfferedModels } from "@repo/database/models/provider-key-store";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import { MODEL_PROVIDER, modelsAnswerSchema } from "@repo/features/models-wire";
import { PROVIDER_KEY_KIND, PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import { unparsedWire } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Clock, Effect, Layer, Result } from "effect";
import { SqlClient } from "effect/sql";
import { expect } from "vitest";
import { HostedEnvironment } from "../environment.js";
import { modelCatalogOf, type OfferedModel } from "../providers/model-catalog.js";
import { AGENT_KEY_RING, connectAgentApiKeys } from "../testing/agent-credentials.js";
import { sessionOfBearer } from "../testing/bearer-session.js";
import { hostedAnswer } from "../testing/hosted-route.js";
import { RIG_ENVIRONMENT } from "../testing/runner-rig.js";
import { sealGeminiPlan } from "./gemini-plan-credential.js";
import { modelsProcedures } from "./models-procedures.js";

const MODELS_URL = "https://app.test/api/models";

const OPUS = "anthropic/claude-opus-5.5";

const CATALOG: readonly OfferedModel[] = [
  {
    id: OPUS,
    name: "Claude Opus 5.5",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: ["high"],
  },
];

const NEON = "google/gemini-4-neon";
const HYDROGEN = "google/gemini-4-hydrogen";

const GOOGLE_CATALOG: readonly OfferedModel[] = [NEON, HYDROGEN].map((id) => ({
  id,
  name: id,
  provider: MODEL_PROVIDER.GOOGLE,
  efforts: ["high"],
  credentials: [PROVIDER_KEY_KIND.GEMINI_PLAN, PROVIDER_KEY_KIND.API_KEY],
}));

const servicesOn = (catalog: readonly OfferedModel[]) =>
  Effect.gen(function* () {
    return Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      Layer.succeed(HostedEnvironment, {
        ...RIG_ENVIRONMENT,
        providerKeyEncryptionKeys: AGENT_KEY_RING,
      }),
      modelCatalogOf(catalog),
    );
  });

const missingOf = (text: string) => {
  const read = readEither(modelsAnswerSchema)(unparsedWire(JSON.parse(text)));

  if (Result.isFailure(read)) throw new Error(`not the wire's: ${read.failure.refusal}`);

  return read.success.models
    .filter((model) => model.id === OPUS)
    .map((model) => [model.id, model.credentialMissing === true]);
};

it.layer(getTestDB())("the models route", (it) => {
  it.effect(
    "marks a model runnable from the keys of the workspace it names, of the home workspace when it names none, and refuses a workspace the caller is not in, and a signed-out caller before reading what it asked",
    () =>
      Effect.gen(function* () {
        const [owner, outsider] = [yield* openAccount, yield* openAccount];

        const keyed = yield* openWorkspace(owner);
        yield* connectAgentApiKeys(owner, { providers: [PROVIDER_KEY_PROVIDER.ANTHROPIC] });
        const unkeyed = yield* openWorkspace(owner);
        yield* openAgentOnOwnTask(owner, unkeyed);
        yield* openWorkspace(outsider);

        const procedures = modelsProcedures({
          resolveUserId: sessionOfBearer,
        });

        const services = yield* servicesOn(CATALOG);

        const ask = (userId: string | undefined, workspaceId?: string) =>
          Effect.gen(function* () {
            const url = new URL(MODELS_URL);

            if (workspaceId !== undefined) url.searchParams.set("workspaceId", workspaceId);

            const response = yield* hostedAnswer(
              { models: procedures },
              services,
              new Request(url, {
                headers: userId === undefined ? {} : { authorization: `Bearer ${userId}` },
              }),
            );

            return {
              status: response.status,
              text: yield* Effect.promise(() => response.text()),
            };
          });

        const inKeyed = yield* ask(owner, keyed);
        const inUnkeyed = yield* ask(owner, unkeyed);

        expect(missingOf(inKeyed.text)).toEqual([[OPUS, false]]);
        expect(missingOf(inUnkeyed.text)).toEqual([[OPUS, true]]);
        expect(missingOf((yield* ask(owner)).text)).toEqual([[OPUS, true]]);
        expect((yield* ask(outsider, keyed)).status).toBe(400);
        expect((yield* ask(owner, "malformed")).status).toBe(400);
        expect((yield* ask(undefined, "malformed")).status).toBe(401);
      }),
  );

  it.effect(
    "hides a model the Google AI plan doesn't offer once agy has listed the plan's, until an API key pays for it",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);
        const provider = PROVIDER_KEY_PROVIDER.GOOGLE;
        const kind = PROVIDER_KEY_KIND.GEMINI_PLAN;
        const services = yield* servicesOn(GOOGLE_CATALOG);
        const procedures = modelsProcedures({ resolveUserId: sessionOfBearer });

        const listed = Effect.gen(function* () {
          const response = yield* hostedAnswer(
            { models: procedures },
            services,
            new Request(`${MODELS_URL}?workspaceId=${workspaceId}`, {
              headers: { authorization: `Bearer ${owner}` },
            }),
          );

          const text = yield* Effect.promise(() => response.text());
          const read = readEither(modelsAnswerSchema)(unparsedWire(JSON.parse(text)));

          return Result.getOrThrow(read)
            .models.filter((model) => model.provider === provider)
            .map((model) => [model.id, model.credentialMissing === true]);
        });

        const subscriptionId = yield* saveProviderKey({
          userId: owner,
          workspaceId,
          provider,
          kind,
          sealed: sealGeminiPlan(
            Result.getOrThrow(parseKeyRing(AGENT_KEY_RING)),
            owner,
            { token: "plan-token", authState: undefined },
            "1.6.1",
          ),
          hint: "Google AI",
          fastAccess: null,
          now: new Date(0),
        });

        const both = [
          [NEON, false],
          [HYDROGEN, false],
        ];

        expect(yield* listed).toEqual(both);

        yield* setPlanOfferedModels({
          userId: owner,
          provider,
          kind,
          models: ["gemini-helium", "gemini-4-hydrogen"],
          savedBy: new Date(0),
          subscriptionId,
        });
        expect(yield* listed).toEqual([[HYDROGEN, false]]);

        yield* connectAgentApiKeys(owner, { workspaceId, providers: [provider] });
        expect(yield* listed).toEqual(both);
      }),
  );
});
