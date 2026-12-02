/**
 * models-procedures.test.ts -- the models route, byte for byte, over a real dialect.
 *
 * The models route, answered by the hosted oRPC router the way the web
 * route answers it, over a real dialect: the signed-in desktop reads the offered models as
 * the catalog holds them, but for Anthropic's fast versions where the key
 * its agents run on, its own or ours, belongs to an organization never
 * granted fast mode, and nobody else reads anything.
 *
 * Synthetic accounts, bearers, and sealed keys throughout.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import { writeAccountPreferences } from "@repo/database/models/account-store";
import { registerDevice } from "@repo/database/models/device-store";
import { saveProviderKey } from "@repo/database/models/provider-key-store";
import { setWorkspaceExperiment } from "@repo/database/models/workspace-experiment-store";
import { user } from "@repo/database/schemas/auth";
import { DEVICE_LAYOUT, getTestDB, openWorkspace } from "@repo/database/testing";
import { CLIENT_HEADER, CLIENT_PLATFORM, clientHeaders } from "@repo/features/client-identity";
import { type CatalogModel, MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  FAST_ACCESS,
  type FastAccess,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
} from "@repo/features/provider-key-wire";
import { EXPERIMENT } from "@repo/settings";
import type { WireBoundaryInput } from "@repo/wire";
import { eq } from "drizzle-orm";
import { type Context, Effect, Layer, Option, Redacted } from "effect";
import { SqlClient } from "effect/sql";
import { USER_ROLE } from "../admin/admin-access.js";
import { HostedEnvironment } from "../environment.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { type ModelCatalog, modelCatalogOf } from "../providers/model-catalog.js";
import type { WebServices } from "../runtime.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import { modelsProcedures } from "./models-procedures.js";

const ORIGIN = "https://app.test";
const MODELS = "/api/models";
const USER_ID = "user-1";

const OPUS: CatalogModel = {
  id: "anthropic/claude-opus-5.5",
  name: "Claude Opus 5.5",
  provider: MODEL_PROVIDER.ANTHROPIC,
  efforts: ["low", "medium", "high", "xhigh", "max"],
};

const SOL: CatalogModel = {
  id: "openai/gpt-6.1-sol",
  name: "GPT-6.1 Sol",
  provider: MODEL_PROVIDER.OPENAI,
  efforts: ["low", "medium", "high"],
};

const CATALOG: readonly CatalogModel[] = [OPUS, SOL];

const OPUS_FAST: CatalogModel = { ...OPUS, id: "anthropic/claude-opus-5.5-fast" };

/** The catalog with Opus's fast version listed beside it. */
const FAST_CATALOG: readonly CatalogModel[] = [OPUS, OPUS_FAST, SOL];

/** An account holding an Anthropic key of its own, as a save left it, with the fast access its save found. */
const accountWithAnthropicKey = (userId: string, fastAccess: FastAccess | null) =>
  Effect.gen(function* () {
    const db = yield* Database;
    yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });

    const sealed = {
      keyVersion: 1,
      sealedDataKey: "sealed-data-key",
      sealedKey: `sealed-${userId}`,
    };

    yield* saveProviderKey(
      userId,
      PROVIDER_KEY_PROVIDER.ANTHROPIC,
      PROVIDER_KEY_KIND.API_KEY,
      sealed,
      "sk-ant-…test",
      fastAccess,
      new Date(0),
    );
  });

/** The ids the account reads, and the base models it is told have fast mode withheld. */
const offeredTo = (catalog: Layer.Layer<ModelCatalog>, userId: string) =>
  Effect.map(answer(catalog, request(MODELS, { userId })), (answered) => {
    // SAFETY: the group answers the wire's models answer; the test reads the two fields it compares.
    const { models } = answered.body as {
      models: readonly { id: string; fastNotEnabled?: boolean }[];
    };

    return {
      ids: models.map((model) => model.id),
      notEnabled: models.filter((model) => model.fastNotEnabled === true).map((model) => model.id),
    };
  });

interface Answer {
  readonly status: number;
  readonly body: WireBoundaryInput;
}

/** The answer as it left the handler: its status, the two headers a caller reads, and its bytes. */
interface Bytes {
  readonly status: number;
  readonly contentType: string | null;
  readonly cacheControl: string | null;
  readonly text: string;
}

/** The hosted router over the catalog handed in and the test's database, with a resolver that reads the test's own bearers. */
const fetchOver = (catalog: Layer.Layer<ModelCatalog>) =>
  Effect.gen(function* () {
    const services = yield* Effect.context<ModelCatalog | DatabaseServices>().pipe(
      Effect.provide(
        Layer.mergeAll(
          catalog,
          Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
          Layer.succeed(Database, yield* Database),
        ),
      ),
    );

    const handle = hostedFetchAsClient({
      models: modelsProcedures({
        resolveUserId: (incoming) =>
          Effect.succeed(
            Option.fromNullishOr(
              incoming.headers.get("authorization")?.match(/^Bearer (user-.+)$/u)?.[1],
            ),
          ),
      }),
    });

    // SAFETY: the models procedure yields the catalog and the database alone, which is all a test provides of the web runtime's services.
    const webServices = services as Context.Context<WebServices>;

    return (request: Request) => Effect.promise(() => handle(request, webServices));
  });

/** One request's bytes, as the route answers it. */
const bytes = (catalog: Layer.Layer<ModelCatalog>, request: Request) =>
  Effect.gen(function* () {
    const response = yield* (yield* fetchOver(catalog))(request);

    return {
      status: response.status,
      contentType: response.headers.get("content-type"),
      cacheControl: response.headers.get("cache-control"),
      text: yield* Effect.promise(() => response.text()),
    } satisfies Bytes;
  });

/** One request answered, its body read as JSON. */
const answer = (catalog: Layer.Layer<ModelCatalog>, request: Request) =>
  Effect.map(bytes(catalog, request), (answered): Answer => {
    // SAFETY: the route answers JSON; the test compares it as the wire value it is.
    const body = JSON.parse(answered.text) as WireBoundaryInput;

    return { status: answered.status, body };
  });

function request(
  path: string,
  init: {
    method?: string;
    signedIn?: boolean;
    userId?: string;
    /** The headers the client names itself by; none, as a build from before them sends. */
    client?: Readonly<Record<string, string>> | undefined;
  } = {},
): Request {
  return new Request(new URL(path, ORIGIN), {
    method: init.method ?? "GET",
    headers: {
      ...init.client,
      ...(init.signedIn === false
        ? undefined
        : { authorization: `Bearer ${init.userId ?? USER_ID}` }),
    },
  });
}

/** The models as the wire carries them, each list a fresh array as JSON reads it back. */
const wire = (models: readonly CatalogModel[]) =>
  models.map((model) => ({ ...model, efforts: [...model.efforts] }));

it.layer(getTestDB())("the models route", (it) => {
  it.effect(
    "the signed-in desktop reads the offered models, each with its efforts, every one marked unconnected while the account connects nothing, and a provider whose API key it saved, or for an admin of ours a Preview's stand-in key, unmarked",
    () =>
      Effect.gen(function* () {
        assert.deepEqual(yield* answer(modelCatalogOf(CATALOG), request(MODELS)), {
          status: HOSTED_HTTP_STATUS.OK,
          body: { models: wire(CATALOG).map((model) => ({ ...model, credentialMissing: true })) },
        });
        yield* accountWithAnthropicKey("user-keyed", null);
        assert.deepEqual(
          yield* answer(modelCatalogOf(CATALOG), request(MODELS, { userId: "user-keyed" })),
          {
            status: HOSTED_HTTP_STATUS.OK,
            body: { models: [...wire([OPUS]), { ...wire([SOL])[0], credentialMissing: true }] },
          },
        );

        // A Preview holding an OpenAI stand-in key pays for no GPT agent of a member who saved no OpenAI key.
        const onPreview = Layer.merge(
          modelCatalogOf(CATALOG),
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
            previewApiKeys: { [MODEL_PROVIDER.OPENAI]: Redacted.make("sk-proj-preview-stand-in") },
          }),
        );

        assert.deepEqual(yield* answer(onPreview, request(MODELS, { userId: "user-keyed" })), {
          status: HOSTED_HTTP_STATUS.OK,
          body: { models: [...wire([OPUS]), { ...wire([SOL])[0], credentialMissing: true }] },
        });
        // Only an admin of ours spends it, since every member who can sign in to a Preview would otherwise run on it.
        yield* Effect.flatMap(Database, (db) =>
          db.update(user).set({ role: USER_ROLE.ADMIN }).where(eq(user.id, "user-keyed")),
        );
        assert.deepEqual(yield* answer(onPreview, request(MODELS, { userId: "user-keyed" })), {
          status: HOSTED_HTTP_STATUS.OK,
          body: { models: wire(CATALOG) },
        });
      }),
  );

  it.effect(
    "the answers are byte for byte the old group's: the read under private, no-store, and each refusal bare",
    () =>
      Effect.gen(function* () {
        const catalog = modelCatalogOf([OPUS]);
        const json = "application/json";
        // An account whose Anthropic key pays reads the catalog's models unmarked, as before.
        yield* accountWithAnthropicKey("user-bytes", null);
        assert.deepEqual(yield* bytes(catalog, request(MODELS, { userId: "user-bytes" })), {
          status: HOSTED_HTTP_STATUS.OK,
          contentType: json,
          cacheControl: "private, no-store",
          text: '{"models":[{"id":"anthropic/claude-opus-5.5","name":"Claude Opus 5.5","provider":"anthropic","efforts":["low","medium","high","xhigh","max"]}]}',
        });
        assert.deepEqual(yield* bytes(catalog, request(MODELS, { signedIn: false })), {
          status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
          contentType: json,
          cacheControl: null,
          text: '{"error":"invalid-token"}',
        });

        for (const method of ["POST", "PUT", "DELETE", "OPTIONS"]) {
          assert.deepEqual(yield* bytes(catalog, request(MODELS, { method })), {
            status: HOSTED_HTTP_STATUS.METHOD_NOT_ALLOWED,
            contentType: json,
            cacheControl: null,
            text: '{"error":"method-not-allowed"}',
          });
        }

        assert.deepEqual(yield* bytes(catalog, request(MODELS, { method: "HEAD" })), {
          status: HOSTED_HTTP_STATUS.METHOD_NOT_ALLOWED,
          contentType: json,
          cacheControl: null,
          text: "",
        });
        assert.deepEqual(yield* bytes(catalog, request(`${MODELS}/other`)), {
          status: HOSTED_HTTP_STATUS.NOT_FOUND,
          contentType: json,
          cacheControl: null,
          text: '{"error":"not-found"}',
        });
      }),
  );

  it.effect(
    "an account reads Anthropic's fast versions by its own Anthropic key: withheld, its base model saying so, where Anthropic said that key's organization was never granted fast mode; offered where it ran one or none has answered, and where the account saved no Anthropic key, whose fast access Vespin's own key never stands in for",
    () =>
      Effect.gen(function* () {
        yield* accountWithAnthropicKey("user-own-not-enabled", FAST_ACCESS.NOT_ENABLED);
        yield* accountWithAnthropicKey("user-own-enabled", FAST_ACCESS.ENABLED);
        yield* accountWithAnthropicKey("user-own-unasked", null);
        const catalog = modelCatalogOf(FAST_CATALOG);
        const withheld = { ids: [OPUS.id, SOL.id], notEnabled: [OPUS.id] };
        const offered = { ids: [OPUS.id, OPUS_FAST.id, SOL.id], notEnabled: [] };

        assert.deepEqual(yield* offeredTo(catalog, "user-own-not-enabled"), withheld);
        assert.deepEqual(yield* offeredTo(catalog, "user-own-enabled"), offered);
        assert.deepEqual(yield* offeredTo(catalog, "user-own-unasked"), offered);
        assert.deepEqual(yield* offeredTo(catalog, "user-without-key"), offered);
      }),
  );

  it.effect(
    "Cursor's models follow the catalog's, each marked unconnected while no Cursor key pays, and a Mac that keeps Cursor's SDK lists Cursor, for an account with Cursor agents on, and never for an account with it off",
    () =>
      Effect.gen(function* () {
        const catalog = modelCatalogOf(CATALOG);
        const desktop = clientHeaders({ platform: CLIENT_PLATFORM.DESKTOP, version: "1.0.0" });

        const cursorOf = (userId: string, client: Readonly<Record<string, string>>) =>
          Effect.map(answer(catalog, request(MODELS, { userId, client })), (answered) => {
            // SAFETY: the group answers the wire's models answer; the test reads the two fields it compares.
            const { models } = answered.body as {
              models: readonly { id: string; provider: string; credentialMissing?: boolean }[];
            };

            return models
              .filter((model) => model.provider === MODEL_PROVIDER.CURSOR)
              .map((model) => ({ id: model.id, unconnected: model.credentialMissing === true }));
          });

        yield* Effect.flatMap(Database, (db) =>
          db
            .insert(user)
            .values({ id: "user-cursor", name: "Test User", email: "user-cursor@app.test" }),
        );
        yield* writeAccountPreferences("user-cursor", {
          experiments: { [EXPERIMENT.CURSOR]: true },
        });

        yield* registerDevice("user-cursor", {
          id: randomUUID(),
          name: "Studio",
          ...DEVICE_LAYOUT,
          cursorSdk: "/Users/fixture/agent-tools/cursor-sdk/1.4.0/dist/esm/index.js",
        });

        const macProvidersOf = (client: Readonly<Record<string, string>>) =>
          Effect.map(
            answer(catalog, request(MODELS, { userId: "user-cursor", client })),
            (answered) =>
              // SAFETY: the group answers the wire's models answer; the test reads the Macs' providers alone.
              (answered.body as { macs?: readonly { providers: readonly string[] }[] }).macs?.map(
                (mac) => mac.providers,
              ),
          );

        assert.deepEqual(yield* cursorOf("user-cursor", desktop), [
          { id: "cursor/composer-2.5", unconnected: true },
          { id: "cursor/composer-2.5-fast", unconnected: true },
          { id: "cursor/auto", unconnected: true },
          { id: "cursor/grok-4.7", unconnected: true },
          { id: "cursor/grok-4.7-fast", unconnected: true },
        ]);
        assert.deepEqual(yield* macProvidersOf(desktop), [
          [MODEL_PROVIDER.ANTHROPIC, MODEL_PROVIDER.CURSOR],
        ]);
        assert.deepEqual(yield* cursorOf("user-without-cursor", desktop), []);
      }),
  );

  it.effect(
    "Gemini's three models follow the catalog's, each with its four efforts and marked unconnected while no Gemini key pays, for a member of a workspace with Gemini on asking from a build from 12 on, and for no one else",
    () =>
      Effect.gen(function* () {
        const catalog = modelCatalogOf(CATALOG);
        const desktop = clientHeaders({ platform: CLIENT_PLATFORM.DESKTOP, version: "1.0.0" });
        const olderBuild = { ...desktop, [CLIENT_HEADER.API_VERSION]: "11" };

        const geminiOf = (userId: string, client: Readonly<Record<string, string>>) =>
          Effect.map(answer(catalog, request(MODELS, { userId, client })), (answered) => {
            // SAFETY: the group answers the wire's models answer; the test reads the fields it compares.
            const { models } = answered.body as {
              models: readonly CatalogModel[];
            };

            return models
              .filter((model) => model.provider === MODEL_PROVIDER.GOOGLE)
              .map((model) => ({
                id: model.id,
                efforts: model.efforts,
                unconnected: model.credentialMissing === true,
              }));
          });

        const [member, outsider] = ["user-gemini", "user-not-gemini"];

        for (const id of [member, outsider]) {
          yield* Effect.flatMap(Database, (db) =>
            db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` }),
          );
        }

        const workspace = yield* openWorkspace(member);
        yield* openWorkspace(outsider);
        yield* setWorkspaceExperiment({
          organizationId: workspace,
          experiment: EXPERIMENT.GEMINI,
          on: true,
          by: member,
        });

        const efforts = ["low", "medium", "high", "xhigh"];

        assert.deepEqual(yield* geminiOf(member, desktop), [
          { id: "google/gemini-4-neon", efforts, unconnected: true },
          { id: "google/gemini-4-hydrogen", efforts, unconnected: true },
          { id: "google/gemini-4-carbon", efforts, unconnected: true },
        ]);
        assert.deepEqual(yield* geminiOf(member, olderBuild), []);
        assert.deepEqual(yield* geminiOf(outsider, desktop), []);
      }),
  );
});
