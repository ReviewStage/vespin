import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { user } from "@repo/database/schemas/auth";
import { getTestDB, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import { MODEL_PROVIDER, modelsAnswerSchema } from "@repo/features/models-wire";
import { PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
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

const CATALOG: readonly OfferedModel[] = [
  {
    id: OPUS,
    name: "Claude Opus 5.5",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: ["high"],
  },
];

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
          Layer.succeed(Database, db),
          Layer.succeed(Clock.Clock, yield* Clock.Clock),
          Layer.succeed(HostedEnvironment, {
            ...RIG_ENVIRONMENT,
            providerKeyEncryptionKeys: AGENT_KEY_RING,
          }),
          modelCatalogOf(CATALOG),
        );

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
});
