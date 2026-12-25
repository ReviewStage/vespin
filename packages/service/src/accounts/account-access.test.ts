import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { user } from "@repo/database/schemas/auth";
import { getTestDB } from "@repo/database/testing";
import { CLIENT_PLATFORM, clientHeaders } from "@repo/features/client-identity";
import { HTTP_METHOD, type WireBoundaryInput } from "@repo/wire";
import { fakeHttpClientLayer, jsonResponse, noNetwork } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { Clock, Effect, Layer, Option, Redacted } from "effect";
import { SqlClient } from "effect/sql";
import { USER_ROLE } from "../admin/admin-access.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "../http/http.js";
import { modelCatalogOf } from "../providers/model-catalog.js";
import { noHostedEnvironment } from "../testing/hosted-environment.js";
import { hostedAnswer } from "../testing/hosted-route.js";
import { CONNECTOR_ASKED_NOTHING, integrationConnectOf } from "../testing/integration-connect.js";
import { accountProcedures } from "./account-procedures.js";
import { accountProcedureSeams } from "./account-seams.js";

const ORIGIN = "https://app.test";
const ACCESS_PATH = "/api/account/access";

interface Answer {
  readonly status: number;
  readonly cacheControl: string | null;
  readonly body: WireBoundaryInput;
}

const openAccounts = () =>
  Effect.gen(function* () {
    const db = yield* Database;
    const [admin, member] = [`user-${randomUUID()}`, `user-${randomUUID()}`];

    for (const id of [admin, member]) {
      yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });
    }

    yield* db.update(user).set({ role: USER_ROLE.ADMIN }).where(eq(user.id, admin));

    const bearers = new Map([
      [`Bearer ${admin}`, admin],
      [`Bearer ${member}`, member],
    ]);

    const procedures = accountProcedures({
      ...accountProcedureSeams(),
      resolveUserId: (incoming) =>
        Effect.succeed(
          Option.fromNullishOr(bearers.get(incoming.headers.get("authorization") ?? "")),
        ),
    });

    return {
      admin,
      member,
      ask: (
        request: Request,
        environment: HostedEnvironmentValues = noHostedEnvironment,
        http: typeof noNetwork = noNetwork,
      ) => answer(procedures, request, environment, http),
    };
  });

const answer = (
  procedures: ReturnType<typeof accountProcedures>,
  request: Request,
  environment: HostedEnvironmentValues,
  http: typeof noNetwork,
) =>
  Effect.gen(function* () {
    const client = yield* SqlClient.SqlClient;

    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, client),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      Layer.succeed(HostedEnvironment, environment),
      http,
      modelCatalogOf([]),
      integrationConnectOf(() => CONNECTOR_ASKED_NOTHING),
    );

    const response = yield* hostedAnswer({ account: procedures }, services, request);
    const text = yield* Effect.promise(() => response.text());
    // SAFETY: the route answers JSON; the test compares it as the wire value it is.
    const body = JSON.parse(text) as WireBoundaryInput;

    return {
      status: response.status,
      cacheControl: response.headers.get("cache-control"),
      body,
    } satisfies Answer;
  });

function request(bearer: string | undefined, query = "") {
  return new Request(new URL(`${ACCESS_PATH}${query}`, ORIGIN), {
    method: HTTP_METHOD.GET,
    headers: bearer === undefined ? {} : { authorization: `Bearer ${bearer}` },
  });
}

const granted = (admin: boolean, supportAccessUntil: number | null = null): Answer => ({
  status: HOSTED_HTTP_STATUS.OK,
  cacheControl: "private, no-store",
  body: { admin, supportAccessUntil },
});

it.layer(getTestDB())("the account's access", (it) => {
  it.effect("names the bearer's own account, whatever the query names", () =>
    Effect.gen(function* () {
      const { admin, member, ask } = yield* openAccounts();
      assert.deepEqual(yield* ask(request(member, `?userId=${admin}`)), granted(false));
    }),
  );

  it.effect("a caller no bearer names is refused, and learns nothing", () =>
    Effect.gen(function* () {
      const { admin, ask } = yield* openAccounts();

      const refused: Answer = {
        status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
        cacheControl: null,
        body: { error: HOSTED_API_ERROR.INVALID_TOKEN },
      };

      assert.deepEqual(yield* ask(request(undefined)), refused);
      assert.deepEqual(yield* ask(request("stranger", `?userId=${admin}`)), refused);
    }),
  );

  it.effect("asks PostHog for the bearer's own rollouts, whatever the query names", () =>
    Effect.gen(function* () {
      const { admin, member, ask } = yield* openAccounts();
      const asked: WireBoundaryInput[] = [];

      const posthog = fakeHttpClientLayer((_url, init) => {
        asked.push(JSON.parse(String(init.body)));

        return jsonResponse({
          flags: { "desktop-renderer-client": { enabled: true } },
          errorsWhileComputingFlags: false,
        });
      });

      const rollouts = (bearer: string) =>
        new Request(new URL(`/api/account/rollouts?userId=${admin}`, ORIGIN), {
          headers: {
            authorization: `Bearer ${bearer}`,
            ...clientHeaders({ platform: CLIENT_PLATFORM.DESKTOP, version: "1.90.0" }),
          },
        });

      const environment = {
        ...noHostedEnvironment,
        posthogProjectApiKey: Redacted.make("phc_project"),
      };

      const answered = yield* ask(rollouts(member), environment, posthog);

      assert.deepEqual(answered.body, { rollouts: { "desktop-renderer-client": true } });
      assert.deepEqual(asked, [
        {
          api_key: "phc_project",
          distinct_id: member,
          person_properties: { platform: "desktop", app_version: "1.90.0" },
        },
      ]);

      const refused = yield* ask(rollouts("stranger"), environment, posthog);
      assert.equal(refused.status, HOSTED_HTTP_STATUS.UNAUTHORIZED);
      assert.equal(asked.length, 1);

      assert.deepEqual((yield* ask(rollouts(member))).body, {});
    }),
  );
});
