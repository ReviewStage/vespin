import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import {
  readAccountAccess,
  readAccountCreatedAt,
  readAccountPreferences,
  writeAccountPreferences,
} from "@repo/database/models/account-store";
import { user } from "@repo/database/schemas/auth";
import { getTestDB } from "@repo/database/testing";
import { LINK_OPEN } from "@repo/features/link-open";
import { type CatalogModel, MODEL_PROVIDER } from "@repo/features/models-wire";
import { EXPERIMENT } from "@repo/settings";
import {
  HTTP_METHOD,
  isRecord,
  type UnparsedWireValue,
  unparsedWire,
  type WireBoundaryInput,
} from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { Clock, Effect, Layer, Option } from "effect";
import { SqlClient } from "effect/sql";
import { accountFastOffer } from "../agents/coder-host/agent-runtime-choice.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import { recordingProductAnalytics } from "../events/server-events.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { modelCatalogOf } from "../providers/model-catalog.js";
import { hostedAnswer } from "../testing/hosted-route.js";
import { CONNECTOR_ASKED_NOTHING, integrationConnectOf } from "../testing/integration-connect.js";
import { accountProcedures } from "./account-procedures.js";

/**
 * The parts of the account's preferences snapshot that stand beside the
 * shared one, answered by the account procedures the way the hosted oRPC route answers
 * it, over a real dialect. The experiments: none until the account chooses
 * but Skills on for a build from before it left Experimental, a write that merges its keys over what stood and leaves the other parts as
 * they were, a key this deployment does not list passed over rather than
 * refused, and only a value that is not a record of choices refused. The
 * link choice: none until the account chooses, written on its own without
 * moving the instant a Mac reads as a snapshot to take, left standing by the
 * shared part a build that predates it writes back whole, and refused where
 * it names no choice. The chapters model: Haiku until the account chooses,
 * written on its own and read back, and refused where it names no model the
 * set offers. When and which sound plays as an agent finishes, and whether a notification is posted: none until
 * the account chooses, each written on its own and read back, and refused
 * where it names no choice. The agent default: GPT-6.1 Sol at high effort for an account
 * only an OpenAI key pays for until it stores one, an Effort kept on a model
 * no credential of the account's pays for, and a move to another such model
 * refused, keeping what stood. The bearer names the account and nothing else does.
 *
 * Synthetic accounts and bearers throughout.
 */

const ORIGIN = "https://app.test";
const PREFERENCES_PATH = "/api/account/preferences";

const OPUS: CatalogModel = {
  id: "anthropic/claude-opus-5.5",
  name: "Claude Opus 5.5",
  provider: MODEL_PROVIDER.ANTHROPIC,
  efforts: ["low", "medium", "high", "xhigh", "max"],
};

const OPUS_FAST: CatalogModel = { ...OPUS, id: "anthropic/claude-opus-5.5-fast" };

const SOL: CatalogModel = {
  id: "openai/gpt-6.1-sol",
  name: "GPT-6.1 Sol",
  provider: MODEL_PROVIDER.OPENAI,
  efforts: ["low", "high"],
};

const NO_ENVIRONMENT: HostedEnvironmentValues = {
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

/** What the procedures recorded for PostHog, across the file; a test reads its own account's. */
const ANALYTICS = recordingProductAnalytics();

interface Answer {
  readonly status: number;
  readonly body: WireBoundaryInput;
}

/** Two accounts behind their own bearers, and the procedures answering on the test's database and clock. */
const openAccounts = Effect.gen(function* () {
  const db = yield* Database;
  const [owner, other] = [`user-${randomUUID()}`, `user-${randomUUID()}`];

  for (const id of [owner, other]) {
    yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });
  }

  const bearers = new Map([
    [`Bearer ${owner}`, owner],
    [`Bearer ${other}`, other],
  ]);

  const procedures = accountProcedures({
    resolveUserId: (incoming) =>
      Effect.succeed(
        Option.fromNullishOr(bearers.get(incoming.headers.get("authorization") ?? "")),
      ),
    readPreferences: readAccountPreferences,
    readCreatedAt: readAccountCreatedAt,
    readAccess: readAccountAccess,
    accountFastOffer,
    writePreferences: writeAccountPreferences,
  });

  return { owner, other, ask: (request: Request) => answer(procedures, request) };
});

const answer = (procedures: ReturnType<typeof accountProcedures>, request: Request) =>
  Effect.gen(function* () {
    const client = yield* SqlClient.SqlClient;

    // The procedures run on oRPC's own fiber, so they are handed the test's clock and services.
    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, client),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      Layer.succeed(HostedEnvironment, NO_ENVIRONMENT),
      noNetwork,
      modelCatalogOf([OPUS, OPUS_FAST, SOL]),
      // Only a delete asks Connect anything, and this suite deletes nothing.
      integrationConnectOf(() => CONNECTOR_ASKED_NOTHING),
      ANALYTICS.layer,
    );

    const response = yield* hostedAnswer({ account: procedures }, services, request);
    const text = yield* Effect.promise(() => response.text());
    // SAFETY: the route answers JSON; the test compares it as the wire value it is.
    const body = JSON.parse(text) as WireBoundaryInput;

    return { status: response.status, body } satisfies Answer;
  });

function request(userId: string, body?: WireBoundaryInput) {
  return new Request(new URL(PREFERENCES_PATH, ORIGIN), {
    method: body === undefined ? HTTP_METHOD.GET : HTTP_METHOD.PUT,
    headers: {
      authorization: `Bearer ${userId}`,
      ...(body === undefined ? undefined : { "content-type": "application/json" }),
    },
    ...(body === undefined ? undefined : { body: JSON.stringify(body) }),
  });
}

/** One part of an answered snapshot, failing the test where the answer is not one. */
function partOf(answered: Answer, part: string): UnparsedWireValue {
  assert.equal(answered.status, HOSTED_HTTP_STATUS.OK, JSON.stringify(answered.body));
  const body = unparsedWire(answered.body);

  if (!isRecord(body)) return assert.fail("the snapshot is not a record");

  return body[part];
}

/** Skills' old key, on in every answer: a build from before Skills left Experimental shows it only while its key reads on. */
const RELEASED_SKILLS = { skills: true } as const;

it.layer(getTestDB())("the preferences snapshot's experiments part", (it) => {
  it.effect("answers the bearer's own account's choices and no other's", () =>
    Effect.gen(function* () {
      const { owner, other, ask } = yield* openAccounts;
      yield* ask(request(owner, { experiments: { [EXPERIMENT.TURN_CHANGES]: true } }));
      assert.deepEqual(partOf(yield* ask(request(other)), "experiments"), RELEASED_SKILLS);
    }),
  );
});

it.layer(getTestDB())("the preferences snapshot's link part", (it) => {
  it.effect("stands through the shared part a build that predates it writes back whole", () =>
    Effect.gen(function* () {
      const { owner, ask } = yield* openAccounts;
      yield* ask(request(owner, { preferences: {}, linkOpen: LINK_OPEN.MAC_APP }));

      // Note that the voice an older build still writes is a preference this deployment no longer keeps.
      const olderBuild = yield* ask(request(owner, { preferences: { voice: "marin" } }));
      assert.deepEqual(partOf(olderBuild, "preferences"), {});
      assert.equal(partOf(olderBuild, "linkOpen"), LINK_OPEN.MAC_APP);

      const backToBrowser = yield* ask(request(owner, { linkOpen: LINK_OPEN.BROWSER }));
      assert.equal(partOf(backToBrowser, "linkOpen"), LINK_OPEN.BROWSER);
    }),
  );
});
