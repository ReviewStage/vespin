import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  PROVIDER_KEY_ENCRYPTION_ENVIRONMENT,
  parseKeyRing,
} from "@repo/database/models/provider-key-seal";
import {
  linkSlackInstallation,
  saveSlackBotToken,
} from "@repo/database/models/slack-installation-store";
import {
  createSlackManagerApp,
  installSlackManagerApp,
} from "@repo/database/models/slack-manager-app-store";
import { member, organization, user } from "@repo/database/schemas/auth";
import { getTestDB, openManagerAgent, openWorkspace } from "@repo/database/testing";
import { HOSTED_API_ERROR } from "@repo/features";
import {
  ConfigProvider,
  DateTime,
  Effect,
  Layer,
  Option,
  Predicate,
  Redacted,
  Result,
} from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { expect } from "vitest";
import { HostedEnvironment } from "../environment.js";
import { NO_GITHUB } from "../testing/github-app-fake.js";
import { noHostedEnvironment } from "../testing/hosted-environment.js";
import { CONNECTOR_ASKED_NOTHING, integrationConnectOf } from "../testing/integration-connect.js";
import { slackFileTransferFake } from "../testing/slack-file-transfer-fake.js";
import { SlackApp, slackAppService } from "./slack-app.js";
import {
  SlackBot,
  SlackBotFailure,
  SlackFileFailure,
  type SlackWebApi,
  slackBotFromEnvironment,
  slackBotOver,
} from "./slack-bot.js";
import {
  connectedSlackBot,
  disconnectSlackBot,
  listWorkspaceSlackChannels,
  readSlackBot,
  setSlackNotifications,
} from "./slack-bot-operations.js";
import { slackWorkspaceBotOver } from "./slack-workspace-bot.js";

const KNOWN_EMAIL = "known@app.test";
const POSTED = { channel: "D0001", ts: "1700000000.000100" };
const CONTENT = { text: "A thread needs you", blocks: [] };

const RING_VARIABLE = `1:${randomBytes(32).toString("base64")}`;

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

const joinWorkspace = (organizationId: string, userId: string) =>
  Effect.gen(function* () {
    yield* (yield* Database).insert(member).values({
      id: randomUUID(),
      organizationId,
      userId,
      createdAt: yield* DateTime.nowAsDate,
    });
  });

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
    yield* linkSlackInstallation({
      organizationId: id,
      teamId: "T0001",
      teamName: "Team",
      teamUrl: "https://team.slack.com/",
      userId,
    });

    return id;
  });

const recordingSlack = (bearers: (string | undefined)[], bodies: URLSearchParams[]) =>
  slackBotFromEnvironment.pipe(
    Layer.provide(
      Layer.mergeAll(
        Layer.succeed(
          HttpClient.HttpClient,
          HttpClient.make((request) =>
            Effect.sync(() => {
              bearers.push(request.headers.authorization);

              if (Predicate.isTagged(request.body, "Uint8Array")) {
                bodies.push(new URLSearchParams(new TextDecoder().decode(request.body.body)));
              }

              return HttpClientResponse.fromWeb(request, Response.json({ ok: true, ...POSTED }));
            }),
          ),
        ),
        integrationConnectOf(() => CONNECTOR_ASKED_NOTHING),
        Layer.succeed(HostedEnvironment, {
          ...noHostedEnvironment,
          deploymentOrigin: "https://app.test",
        }),
        ConfigProvider.layer(
          ConfigProvider.fromUnknown({ [PROVIDER_KEY_ENCRYPTION_ENVIRONMENT.KEYS]: RING_VARIABLE }),
        ),
      ),
    ),
  );

const saveWorkspaceBot = (organizationId: string, token: string, scopes: readonly string[]) =>
  saveSlackBotToken(Result.getOrThrow(parseKeyRing(Redacted.make(RING_VARIABLE))), {
    organizationId,
    teamId: "T0001",
    token: Redacted.make(token),
    botUserId: "U0BOT",
    botId: "B0BOT",
    appId: "A0APP",
    scopes,
    enterpriseId: null,
    isEnterpriseInstall: false,
  });

it.layer(getTestDB())("the Slack bot", (it) => {
  it.effect(
    "sends a Manager's message only on its own app's token, under that app's name with the Manager's face, and not at all before that app is installed, while the shared bot names no face",
    () => {
      const bearers: (string | undefined)[] = [];
      const bodies: URLSearchParams[] = [];

      return Effect.gen(function* () {
        const owner = yield* openAccount(`${randomUUID()}@app.test`);
        const workspace = yield* openConnectedWorkspace(owner);
        yield* joinWorkspace(workspace, owner);
        yield* saveWorkspaceBot(workspace, "xoxb-shared", ["chat:write"]);
        const opened = yield* openManagerAgent(owner, workspace);
        const manager = { ...opened, face: { character: "cat", color: "blue" } as const };
        const ring = Result.getOrThrow(parseKeyRing(Redacted.make(RING_VARIABLE)));
        const app = { organizationId: workspace, agentId: manager.id, appId: "A0MANAGER" };

        yield* createSlackManagerApp(ring, yield* memberDb(owner), {
          ...app,
          teamId: "T0001",
          clientId: "1.2",
          clientSecret: Redacted.make("client-secret-fixture"),
          signingSecret: Redacted.make("signing-secret-fixture"),
        });

        const { forAgent, forWorkspace } = yield* SlackBot;
        const unconnected = yield* forAgent(manager);
        assert.deepEqual(yield* unconnected.reply("C0001", "1.0", CONTENT), Option.none());

        yield* installSlackManagerApp(ring, {
          ...app,
          botToken: Redacted.make("xoxb-manager"),
          botUserId: "U0MANAGER",
          botId: "B0MANAGER",
          scopes: ["chat:write"],
        });

        const own = yield* forAgent(manager);
        yield* own.reply("C0001", "1.0", CONTENT);

        const hidden = yield* forAgent({ ...manager, isPrivate: true });
        yield* hidden.reply("C0001", "1.0", CONTENT);

        const shared = yield* forWorkspace(workspace);
        yield* shared.reply("C0001", "1.0", CONTENT);

        const emoji = yield* forAgent({
          ...manager,
          face: { character: "cat", color: "blue", emoji: "🚀" },
        });

        yield* emoji.reply("C0001", "1.0", CONTENT);

        assert.deepEqual(bearers, [
          "Bearer xoxb-manager",
          "Bearer xoxb-manager",
          "Bearer xoxb-shared",
          "Bearer xoxb-manager",
        ]);
        assert.deepEqual(
          [bodies[0], bodies[2], bodies[3]].map((body) => [
            body?.get("username"),
            body?.get("icon_url"),
            body?.get("icon_emoji"),
          ]),
          [
            [null, "https://app.test/api/slack/manager-face?character=cat&color=blue&v=5", null],
            [null, null, null],
            [null, null, ":rocket:"],
          ],
        );
      }).pipe(Effect.provide(recordingSlack(bearers, bodies)));
    },
  );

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
            Layer.succeed(HostedEnvironment, noHostedEnvironment),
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

  it.effect.each([
    { answer: "Slack's answer", shareLost: false },
    { answer: "a lost answer to the share", shareLost: true },
  ])("sends a message's files in that one message, on $answer", ({ shareLost }) => {
    const messages: Readonly<Record<string, string>>[] = [];
    const sharedTs = "1700000000.000200";

    const slack: SlackWebApi = (method, args) => {
      switch (method) {
        case "files.getUploadURLExternal":
          return Effect.succeed({
            ok: true,
            upload_url: "https://files.slack.test/upload",
            file_id: "F0001",
          });
        case "files.info":
          return Effect.succeed({
            ok: true,
            file: { shares: { public: { C0001: [{ ts: sharedTs }] } } },
          });
        case "files.completeUploadExternal":
          messages.push(args);

          return shareLost
            ? Effect.fail(new SlackBotFailure({ method }))
            : Effect.succeed({ ok: true, files: [{ id: "F0001" }] });
        case "chat.postMessage":
          messages.push(args);

          return Effect.succeed({ ok: true, channel: "C0001", ts: POSTED.ts });
        default:
          return Effect.succeed({ ok: true });
      }
    };

    const transfer = slackFileTransferFake();

    return Effect.gen(function* () {
      const face = { icon_emoji: ":rocket:" };
      const bot = slackWorkspaceBotOver(randomUUID(), slack, transfer, face);

      const sent = yield* bot.reply("C0001", "1.0", {
        ...CONTENT,
        files: [{ name: "shot.png", bytes: new Uint8Array([1, 2, 3]) }],
      });

      assert.deepEqual(sent, Option.some({ channel: "C0001", ts: sharedTs }));
      assert.deepEqual(
        messages.map((message) => ({
          words: message.initial_comment ?? message.text,
          files: message.files,
          thread: message.thread_ts,
          icon: message.icon_emoji,
        })),
        [
          {
            words: CONTENT.text,
            files: JSON.stringify([{ id: "F0001", title: "shot.png" }]),
            thread: "1.0",
            icon: ":rocket:",
          },
        ],
      );
    });
  });

  it.effect(
    "disconnects the bot for an owner alone, never a member or a stranger, who reaches nothing of it",
    () =>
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
          teamUrl: "https://team.slack.com/",
          userId: owner,
        });
        const before = yield* readSlackBot(yield* memberDb(owner), workspace);

        for (const [userId, error] of [
          [teammate, HOSTED_API_ERROR.NOT_PERMITTED],
          [stranger, HOSTED_API_ERROR.NOT_FOUND],
        ] as const) {
          assert.deepEqual(
            yield* Effect.flip(disconnectSlackBot(yield* memberDb(userId), workspace)),
            { error },
          );
        }

        const outside = yield* memberDb(stranger);

        const asked = yield* Effect.all([
          Effect.flip(readSlackBot(outside, workspace)),
          Effect.flip(listWorkspaceSlackChannels(outside, workspace)),
          Effect.flip(connectedSlackBot(outside, workspace)),
          Effect.flip(setSlackNotifications(outside, workspace, false)),
        ]);

        assert.deepEqual(
          asked,
          asked.map(() => ({ error: HOSTED_API_ERROR.NOT_FOUND })),
        );

        assert.deepEqual(yield* readSlackBot(yield* memberDb(owner), workspace), before);
      }).pipe(
        Effect.provideService(SlackBot, slackBotOver(fakeSlack)),
        Effect.provideService(SlackApp, slackAppService(undefined, [])),
        Effect.provide(NO_GITHUB),
      ),
  );

  it.effect("answers an owner an empty channel list, and the connected bot as it stands", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount(`${randomUUID()}@app.test`);
      const workspace = yield* openWorkspace(owner);
      yield* linkSlackInstallation({
        organizationId: workspace,
        teamId: "T0001",
        teamName: "Team",
        teamUrl: "https://team.slack.com/",
        userId: owner,
      });
      const before = yield* readSlackBot(yield* memberDb(owner), workspace);

      assert.deepEqual(before.channels, []);
      assert.deepEqual(yield* connectedSlackBot(yield* memberDb(owner), workspace), before);
      assert.deepEqual(yield* readSlackBot(yield* memberDb(owner), workspace), before);
    }).pipe(
      Effect.provideService(SlackBot, slackBotOver(fakeSlack)),
      Effect.provideService(SlackApp, slackAppService(undefined, [])),
      Effect.provide(NO_GITHUB),
    ),
  );

  it.effect(
    "hands a call Slack refuses to its caller with Slack's code, answers no link where Slack refuses one, and posts a message whose file Slack would not take saying so",
    () => {
      const posted: Readonly<Record<string, string>>[] = [];

      const slack: SlackWebApi = (method, args) => {
        if (method === "chat.postMessage" && args.channel === "C0001") {
          posted.push(args);

          return Effect.succeed({ ok: true, channel: "C0001", ts: POSTED.ts });
        }

        return Effect.fail(new SlackBotFailure({ method, code: "ratelimited" }));
      };

      const transfer = {
        ...slackFileTransferFake(),
        read: () => Effect.fail(new SlackFileFailure()),
      };

      return Effect.gen(function* () {
        const face = { icon_emoji: ":rocket:" };
        const bot = slackWorkspaceBotOver(randomUUID(), slack, transfer, face);

        const refused = yield* Effect.all([
          Effect.flip(bot.post("C0002", CONTENT)),
          Effect.flip(bot.userName("U0001")),
          Effect.flip(bot.channels),
          Effect.flip(bot.message("C0001", "1.0")),
        ]);

        expect(refused.map((failure) => failure.message)).toEqual([
          "Slack answered chat.postMessage with ratelimited",
          "Slack answered users.info with ratelimited",
          "Slack answered conversations.list with ratelimited",
          "Slack answered conversations.replies with ratelimited",
        ]);
        expect(yield* bot.permalink("C0001", "1.0")).toEqual(Option.none());
        expect(yield* Effect.flip(bot.download("https://files.slack.com/a.png", 10))).toEqual(
          new SlackFileFailure(),
        );

        const sent = yield* bot.reply("C0001", "1.0", {
          ...CONTENT,
          files: [{ name: "shot.png", bytes: new Uint8Array([1, 2, 3]) }],
          withUnsent: (unsent) => ({
            text: `${CONTENT.text}; ${unsent.map((file) => file.name).join()} was not sent`,
            blocks: [],
          }),
        });

        expect(sent).toEqual(Option.some({ channel: "C0001", ts: POSTED.ts }));
        expect(posted.map((args) => args.text)).toEqual([`${CONTENT.text}; shot.png was not sent`]);
      });
    },
  );

  it.effect(
    "treats already_reacted and no_reaction as settled and degrades cleanly on missing_scope",
    () => {
      const codes = new Map<string, ReadonlyMap<string, string>>([
        [
          "reactions.add",
          new Map([
            ["already", "already_reacted"],
            ["missing", "missing_scope"],
          ]),
        ],
        [
          "reactions.remove",
          new Map([
            ["none", "no_reaction"],
            ["missing", "missing_scope"],
          ]),
        ],
      ]);

      const slack: SlackWebApi = (method, args) => {
        const code = codes.get(method)?.get(args.name ?? "");

        return code === undefined
          ? Effect.succeed({ ok: true })
          : Effect.fail(new SlackBotFailure({ method, code }));
      };

      return Effect.gen(function* () {
        const bot = yield* slackBotOver(slack).forWorkspace(randomUUID());

        expect(yield* bot.react("C0001", "1.0", "already")).toBe(true);
        expect(yield* bot.react("C0001", "1.0", "missing")).toBe(false);
        expect(yield* bot.unreact("C0001", "1.0", "none")).toBe(true);
        expect(yield* bot.unreact("C0001", "1.0", "missing")).toBe(false);
      });
    },
  );
});
