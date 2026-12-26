import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { linkSlackInstallation } from "@repo/database/models/slack-installation-store";
import { getTestDB, openAccount, openWorkspace } from "@repo/database/testing";
import type { WireBoundaryInput } from "@repo/wire";
import { Clock, Effect, Layer, Logger, Option, Redacted } from "effect";
import { SqlClient } from "effect/sql";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { sentryLogger } from "../observability/sentry.js";
import { noHostedEnvironment } from "../testing/hosted-environment.js";
import { hostedAnswer } from "../testing/hosted-route.js";
import { recordingSentry } from "../testing/sentry-transport.js";
import { slackConfigTokenProcedures } from "./slack-config-token-procedures.js";

const ORIGIN = "https://app.test";
const RING = `1:${Buffer.alloc(32, 2).toString("base64")}`;
const ACCESS_TOKEN = "config-access-placeholder-0000000000";
const REFRESH_TOKEN = "config-refresh-placeholder-000000000";

const ENVIRONMENT: HostedEnvironmentValues = {
  ...noHostedEnvironment,
  providerKeyEncryptionKeys: Redacted.make(RING),
};

const procedures = slackConfigTokenProcedures({
  resolveUserId: (incoming) =>
    Effect.succeed(
      Option.fromNullishOr(
        incoming.headers.get("authorization")?.replace(/^Bearer /u, "") || undefined,
      ),
    ),
});

function tokenRequest(userId: string, method: string, path: string, body?: WireBoundaryInput) {
  return new Request(new URL(path, ORIGIN), {
    method,
    headers: {
      authorization: `Bearer ${userId}`,
      ...(body === undefined ? undefined : { "content-type": "application/json" }),
    },
    ...(body === undefined ? undefined : { body: JSON.stringify(body) }),
  });
}

const openSlackMember = Effect.gen(function* () {
  const db = yield* Database;
  const userId = yield* openAccount;
  const workspaceId = yield* openWorkspace(userId);
  yield* linkSlackInstallation({
    organizationId: workspaceId,
    teamId: "T0001",
    teamName: "Team",
    userId,
  });

  const services = Layer.mergeAll(
    Layer.succeedContext(yield* Effect.context<never>()),
    Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
    Layer.succeed(Database, db),
    Layer.succeed(Clock.Clock, yield* Clock.Clock),
    Layer.succeed(HostedEnvironment, ENVIRONMENT),
  );

  const send = (method: string, path: string, body?: WireBoundaryInput) =>
    Effect.gen(function* () {
      const response = yield* hostedAnswer(
        { slackConfigToken: procedures },
        services,
        tokenRequest(userId, method, path, body),
      );

      return { status: response.status, text: yield* Effect.promise(() => response.text()) };
    });

  return {
    userId,
    workspaceId,
    read: () => send("GET", `/api/workspaces/slack-config-token?workspaceId=${workspaceId}`),
    save: () =>
      send("PUT", "/api/workspaces/slack-config-token", {
        workspaceId,
        accessToken: ACCESS_TOKEN,
        refreshToken: REFRESH_TOKEN,
      }),
    remove: () => send("POST", "/api/workspaces/slack-config-token/remove", { workspaceId }),
  };
});

it.layer(getTestDB())("the Slack config token procedures", (it) => {
  it.effect("save, read, and remove a member's token without answering the tokens", () =>
    Effect.gen(function* () {
      const member = yield* openSlackMember;
      const before = yield* member.read();
      const saved = yield* member.save();
      const read = yield* member.read();
      const removed = yield* member.remove();
      const after = yield* member.read();

      assert.deepEqual(
        [before, saved, read, removed, after].map(({ status, text }) => [status, JSON.parse(text)]),
        [
          [HOSTED_HTTP_STATUS.OK, { saved: false }],
          [HOSTED_HTTP_STATUS.OK, { saved: true }],
          [HOSTED_HTTP_STATUS.OK, { saved: true }],
          [HOSTED_HTTP_STATUS.OK, { saved: false }],
          [HOSTED_HTTP_STATUS.OK, { saved: false }],
        ],
      );
      assert.ok(
        ![saved, read].some(
          ({ text }) => text.includes(ACCESS_TOKEN) || text.includes(REFRESH_TOKEN),
        ),
      );
    }),
  );

  it.effect("a save the store refuses names neither token in its answer, a log, or a report", () =>
    Effect.gen(function* () {
      const sentry = recordingSentry();
      const client = yield* SqlClient.SqlClient;

      const refused = yield* Effect.gen(function* () {
        const member = yield* openSlackMember;
        yield* client`alter table slack_config_token rename to slack_config_token_away`;

        return yield* member.save();
      }).pipe(
        Effect.ensuring(
          Effect.orDie(client`alter table slack_config_token_away rename to slack_config_token`),
        ),
        Effect.provide(Logger.layer([sentryLogger])),
        Effect.provide(sentry.layer),
      );

      const told = [refused.text, ...sentry.sent.map(({ text }) => text)].join("\n");

      assert.equal(refused.status, HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE);
      assert.ok(told.includes("Hosted store unavailable"));
      assert.ok(!told.includes(ACCESS_TOKEN) && !told.includes(REFRESH_TOKEN));
    }),
  );
});
