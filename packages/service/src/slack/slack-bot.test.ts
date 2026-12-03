import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import {
  PROVIDER_KEY_ENCRYPTION_ENVIRONMENT,
  parseKeyRing,
} from "@repo/database/models/provider-key-seal";
import {
  linkSlackInstallation,
  saveSlackBotToken,
} from "@repo/database/models/slack-installation-store";
import { member, organization, user } from "@repo/database/schemas/auth";
import { getTestDB, openWorkspace } from "@repo/database/testing";
import { HOSTED_API_ERROR } from "@repo/features";
import { ConfigProvider, DateTime, Effect, Layer, Option, Redacted, Result } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { NO_GITHUB } from "../testing/github-app-fake.js";
import { CONNECTOR_ASKED_NOTHING, integrationConnectOf } from "../testing/integration-connect.js";
import { SlackApp, slackAppService } from "./slack-app.js";
import {
  SlackBot,
  SlackBotFailure,
  type SlackWebApi,
  slackBotFromEnvironment,
  slackBotOver,
} from "./slack-bot.js";
import { disconnectSlackBot, readSlackBot, updateSlackBot } from "./slack-bot-operations.js";

/**
 * Our Slack bot, over a real store and a fake Slack: each workspace's calls
 * are made on the token its own install granted, and one that holds none
 * writes nothing. Only an owner or admin moves the bot or disconnects it.
 *
 * Synthetic accounts, workspaces, and Slack ids throughout.
 */

const KNOWN_EMAIL = "known@app.test";
const POSTED = { channel: "D0001", ts: "1700000000.000100" };
const CONTENT = { text: "A thread needs you", blocks: [] };

/** The deployment's key ring as its variable spells it: one fresh key. */
const RING_VARIABLE = `1:${randomBytes(32).toString("base64")}`;

/** A Slack that knows one member, by `KNOWN_EMAIL`, answers a member's own account as the user its subject names in the team, and posts every message it is handed. */
const fakeSlack: SlackWebApi = (method, args, memberSubject) => {
  switch (method) {
    case "auth.test":
      return Effect.succeed(
        memberSubject === undefined
          ? { ok: true, team_id: "T0001", team: "Team" }
          : { ok: true, team_id: "T0001", user_id: `U-${memberSubject}` },
      );
    case "users.lookupByEmail":
      return args.email === KNOWN_EMAIL
        ? Effect.succeed({ ok: true, user: { id: "U0001" } })
        : Effect.fail(new SlackBotFailure({ method, code: "users_not_found" }));
    case "conversations.open":
      return Effect.succeed({ ok: true, channel: { id: POSTED.channel } });
    case "chat.postMessage":
      return Effect.succeed({ ok: true, ...POSTED });
    default:
      return Effect.succeed({ ok: true });
  }
};

const openAccount = (email: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const id = `user-${randomUUID()}`;
    yield* db.insert(user).values({ id, name: "Test User", email });

    return id;
  });

/** The account made a member of the workspace. */
const joinWorkspace = (organizationId: string, userId: string) =>
  Effect.gen(function* () {
    yield* (yield* Database).insert(member).values({
      id: randomUUID(),
      organizationId,
      userId,
      createdAt: yield* DateTime.nowAsDate,
    });
  });

/** A workspace whose bot is connected, by the member given. */
const openConnectedWorkspace = (userId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const id = randomUUID();
    yield* db.insert(organization).values({
      id,
      name: "Test Workspace",
      slug: `workspace-${id}`,
      createdAt: yield* DateTime.nowAsDate,
    });
    yield* linkSlackInstallation({ organizationId: id, teamId: "T0001", teamName: "Team", userId });

    return id;
  });

it.layer(getTestDB())("the Slack bot", (it) => {
  it.effect(
    "calls Slack for each workspace on its own token, and for one holding none not at all",
    () => {
      const bearers: (string | undefined)[] = [];

      const slack = HttpClient.make((request) =>
        Effect.sync(() => {
          bearers.push(request.headers.authorization);

          return HttpClientResponse.fromWeb(request, Response.json({ ok: true, ...POSTED }));
        }),
      );

      const bot = slackBotFromEnvironment.pipe(
        Layer.provide(
          Layer.mergeAll(
            Layer.succeed(HttpClient.HttpClient, slack),
            integrationConnectOf(() => CONNECTOR_ASKED_NOTHING),
            ConfigProvider.layer(
              ConfigProvider.fromUnknown({
                [PROVIDER_KEY_ENCRYPTION_ENVIRONMENT.KEYS]: RING_VARIABLE,
              }),
            ),
          ),
        ),
      );

      return Effect.gen(function* () {
        const owner = yield* openAccount(`${randomUUID()}@app.test`);
        const ours = yield* openConnectedWorkspace(owner);
        const theirs = yield* openConnectedWorkspace(owner);
        const unsealed = yield* openConnectedWorkspace(owner);
        const ring = Result.getOrThrow(parseKeyRing(Redacted.make(RING_VARIABLE)));

        for (const [organizationId, token] of [
          [ours, "xoxb-ours"],
          [theirs, "xoxb-theirs"],
        ] as const) {
          yield* saveSlackBotToken(ring, {
            organizationId,
            teamId: "T0001",
            token: Redacted.make(token),
            botUserId: "U0BOT",
            botId: "B0BOT",
            appId: "A0APP",
            scopes: ["chat:write"],
            enterpriseId: null,
            isEnterpriseInstall: false,
          });
        }

        const { forWorkspace } = yield* SlackBot;

        const replies = yield* Effect.forEach([theirs, ours, unsealed], (organizationId) =>
          Effect.flatMap(forWorkspace(organizationId), (one) => one.reply("C0001", "1.0", CONTENT)),
        );

        assert.deepEqual(replies, [Option.some(POSTED), Option.some(POSTED), Option.none()]);
        assert.deepEqual(bearers, ["Bearer xoxb-theirs", "Bearer xoxb-ours"]);
      }).pipe(Effect.provide(bot));
    },
  );

  it.effect("moves or disconnects the bot for an owner alone, never a member or a stranger", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount(`${randomUUID()}@app.test`);
      const teammate = yield* openAccount(`${randomUUID()}@app.test`);
      const stranger = yield* openAccount(`${randomUUID()}@app.test`);
      const workspace = yield* openWorkspace(owner);
      yield* joinWorkspace(workspace, teammate);
      yield* linkSlackInstallation({
        organizationId: workspace,
        teamId: "T0001",
        teamName: "Team",
        userId: owner,
      });
      const before = yield* readSlackBot(owner, workspace);
      const moved = { channel: { channelId: "C0001", member: true } };

      for (const [userId, error] of [
        [teammate, HOSTED_API_ERROR.NOT_PERMITTED],
        [stranger, HOSTED_API_ERROR.NOT_FOUND],
      ] as const) {
        assert.deepEqual(yield* Effect.flip(updateSlackBot(userId, workspace, moved)), { error });
        assert.deepEqual(yield* Effect.flip(disconnectSlackBot(userId, workspace)), { error });
      }

      assert.deepEqual(yield* readSlackBot(owner, workspace), before);
    }).pipe(
      Effect.provideService(SlackBot, slackBotOver(fakeSlack)),
      Effect.provideService(SlackApp, slackAppService(undefined, [])),
      Effect.provide(NO_GITHUB),
    ),
  );
});
