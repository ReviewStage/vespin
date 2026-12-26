import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { it } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Effect, Option, Redacted, Result } from "effect";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { agentTable } from "../../schemas/agent.js";
import { slackManagerApp } from "../../schemas/slack-manager-app.js";
import { SLACK_MANAGER_APP_STATE } from "../../storage-vocabulary.js";
import {
  asMember,
  getTestDB,
  joinWorkspace,
  openAccount,
  openAgentOnOwnTask,
  openChiefOfStaff,
  openManagerAgent,
  openWorkspace,
} from "../../testing/index.js";
import { makeManagerPrivate } from "../manager-member-store.js";
import { parseKeyRing } from "../provider-key-seal.js";
import {
  createSlackManagerApp,
  installSlackManagerApp,
  renameSlackManagerApp,
  type SlackManagerApp,
  slackManagerAppByAgentId,
  slackManagerAppOfAgent,
  slackManagerAppStandings,
  slackManagerOfBotUser,
  uninstallSlackManagerApp,
} from "../slack-manager-app-store.js";

const CLIENT_SECRET = "client-secret-fixture";
const SIGNING_SECRET = "signing-secret-fixture";
const BOT_TOKEN = "bot-token-fixture";

const ring = Result.getOrThrow(
  parseKeyRing(Redacted.make(`1:${randomBytes(32).toString("base64")}`)),
);

const openManager = Effect.gen(function* () {
  const userId = yield* openAccount;
  const organizationId = yield* openWorkspace(userId);
  const agent = yield* openManagerAgent(userId, organizationId);

  return { userId, organizationId, agentId: agent.id };
});

function plainOf(app: Option.Option<SlackManagerApp>) {
  return Option.map(app, ({ clientSecret, signingSecret, bot, ...rest }) => ({
    ...rest,
    clientSecret: Redacted.value(clientSecret),
    signingSecret: Redacted.value(signingSecret),
    bot: Option.map(bot, ({ token, ...fields }) => ({ ...fields, token: Redacted.value(token) })),
  }));
}

it.layer(getTestDB())("a Manager's own Slack app", (it) => {
  it.effect(
    "is created, installed, and read back by its agent and its app id, sealed at rest",
    () =>
      Effect.gen(function* () {
        const { userId, organizationId, agentId } = yield* openManager;
        const owner = { organizationId, agentId, appId: "A0001" };

        const app = {
          ...owner,
          teamId: "T0001",
          clientId: "1.2",
          clientSecret: Redacted.make(CLIENT_SECRET),
          signingSecret: Redacted.make(SIGNING_SECRET),
          handle: "release-bot",
          handlePicked: true,
        };

        assert.equal(yield* createSlackManagerApp(ring, yield* memberDb(userId), app), true);
        assert.equal(
          yield* createSlackManagerApp(ring, yield* memberDb(userId), { ...app, appId: "A0002" }),
          false,
        );

        const created = {
          ...owner,
          teamId: "T0001",
          clientId: "1.2",
          clientSecret: CLIENT_SECRET,
          signingSecret: SIGNING_SECRET,
          state: SLACK_MANAGER_APP_STATE.CREATED,
          bot: Option.none(),
          createdByUserId: userId,
          handle: "release-bot",
          handlePicked: true,
        };

        assert.deepEqual(
          plainOf(
            yield* slackManagerAppOfAgent(ring, yield* memberDb(userId), {
              organizationId,
              agentId,
            }),
          ),
          Option.some(created),
        );

        const install = {
          ...owner,
          botToken: Redacted.make(BOT_TOKEN),
          botUserId: "U0001",
          botId: "B0001",
          scopes: ["chat:write", "app_mentions:read"],
        };

        assert.equal(yield* installSlackManagerApp(ring, { ...install, appId: "A0002" }), false);
        assert.equal(yield* installSlackManagerApp(ring, install), true);

        assert.deepEqual(
          plainOf(yield* slackManagerAppByAgentId(ring, agentId)),
          Option.some({
            ...created,
            state: SLACK_MANAGER_APP_STATE.INSTALLED,
            bot: Option.some({
              botUserId: "U0001",
              botId: "B0001",
              scopes: ["chat:write", "app_mentions:read"],
              token: BOT_TOKEN,
            }),
          }),
        );

        const theirs = yield* openManager;

        assert.deepEqual(
          Option.map(
            yield* slackManagerOfBotUser(yield* memberDb(userId), organizationId, "U0001"),
            (manager) => manager.agentId,
          ),
          Option.some(agentId),
        );
        assert.equal(
          Option.isNone(
            yield* slackManagerOfBotUser(
              yield* memberDb(theirs.userId),
              theirs.organizationId,
              "U0001",
            ),
          ),
          true,
        );

        const db = yield* Database;

        const [stored] = yield* db
          .select()
          .from(slackManagerApp)
          .where(eq(slackManagerApp.agentId, agentId));

        const atRest = JSON.stringify(stored);

        for (const secret of [CLIENT_SECRET, SIGNING_SECRET, BOT_TOKEN]) {
          assert.equal(atRest.includes(secret), false);
        }

        assert.equal(yield* uninstallSlackManagerApp(agentId, "A0002"), false);
        assert.equal(yield* uninstallSlackManagerApp(agentId, "A0001"), true);
        assert.deepEqual(
          plainOf(
            yield* slackManagerAppOfAgent(ring, yield* memberDb(userId), {
              organizationId,
              agentId,
            }),
          ),
          Option.some(created),
        );

        yield* db.delete(agentTable).where(eq(agentTable.id, agentId));
        assert.equal(Option.isNone(yield* slackManagerAppByAgentId(ring, agentId)), true);
      }),
  );

  it.effect("one workspace neither creates, reads, nor installs an app for another's agents", () =>
    Effect.gen(function* () {
      const ours = yield* openManager;
      const theirs = yield* openManager;
      const coderId = yield* openAgentOnOwnTask(ours.userId, ours.organizationId);

      const appOf = (organizationId: string, agentId: string, appId: string) => ({
        organizationId,
        agentId,
        appId,
        teamId: "T0001",
        clientId: "3.4",
        clientSecret: Redacted.make(CLIENT_SECRET),
        signingSecret: Redacted.make(SIGNING_SECRET),
      });

      assert.equal(
        yield* createSlackManagerApp(
          ring,
          yield* memberDb(ours.userId),
          appOf(theirs.organizationId, ours.agentId, "A0004"),
        ),
        false,
      );
      assert.equal(
        yield* createSlackManagerApp(
          ring,
          yield* memberDb(ours.userId),
          appOf(ours.organizationId, coderId, "A0005"),
        ),
        false,
      );
      assert.equal(
        yield* createSlackManagerApp(
          ring,
          yield* memberDb(ours.userId),
          appOf(ours.organizationId, ours.agentId, "A0003"),
        ),
        true,
      );

      assert.equal(
        Option.isNone(
          yield* slackManagerAppOfAgent(ring, yield* memberDb(ours.userId), {
            ...ours,
            organizationId: theirs.organizationId,
          }),
        ),
        true,
      );

      assert.equal(
        yield* installSlackManagerApp(ring, {
          organizationId: theirs.organizationId,
          agentId: ours.agentId,
          appId: "A0003",
          botToken: Redacted.make(BOT_TOKEN),
          botUserId: "U0002",
          botId: "B0002",
          scopes: [],
        }),
        false,
      );

      assert.deepEqual(
        Option.map(
          yield* slackManagerAppOfAgent(ring, yield* memberDb(ours.userId), ours),
          (app) => app.state,
        ),
        Option.some(SLACK_MANAGER_APP_STATE.CREATED),
      );
    }),
  );

  it.effect("lists a workspace's Managers with their app state to its own members alone", () =>
    Effect.gen(function* () {
      const ours = yield* openManager;
      const theirs = yield* openManager;
      yield* openAgentOnOwnTask(ours.userId, ours.organizationId);
      const second = yield* openManagerAgent(ours.userId, ours.organizationId);

      yield* createSlackManagerApp(ring, yield* memberDb(ours.userId), {
        organizationId: ours.organizationId,
        agentId: second.id,
        appId: "A0006",
        teamId: "T0001",
        clientId: "5.6",
        clientSecret: Redacted.make(CLIENT_SECRET),
        signingSecret: Redacted.make(SIGNING_SECRET),
      });

      const standings = yield* slackManagerAppStandings(
        yield* memberDb(ours.userId),
        ours.organizationId,
      );

      assert.deepEqual(
        new Map(
          standings.map(({ agentId, state, handle, appId, teamId }) => [
            agentId,
            { state, handle, appId, teamId },
          ]),
        ),
        new Map([
          [ours.agentId, { state: null, handle: null, appId: null, teamId: null }],
          [
            second.id,
            {
              state: SLACK_MANAGER_APP_STATE.CREATED,
              handle: null,
              appId: "A0006",
              teamId: "T0001",
            },
          ],
        ]),
      );
      assert.deepEqual(
        yield* slackManagerAppStandings(yield* memberDb(theirs.userId), ours.organizationId),
        [],
      );
    }),
  );

  it.effect(
    "names a Chief of Staff by its bot user to the member it serves alone, and a private Manager to its members alone",
    () =>
      Effect.gen(function* () {
        const { userId, organizationId, agentId } = yield* openManager;
        const colleague = yield* openAccount;
        yield* joinWorkspace(organizationId, colleague);
        const chief = yield* openChiefOfStaff(userId, organizationId);

        for (const [id, botUserId] of [
          [agentId, "U0TEAM"],
          [chief.id, "U0CHIEF"],
        ] as const) {
          const owner = { organizationId, agentId: id, appId: `A-${id}` };
          yield* createSlackManagerApp(ring, yield* memberDb(userId), {
            ...owner,
            teamId: "T0001",
            clientId: "1.2",
            clientSecret: Redacted.make(CLIENT_SECRET),
            signingSecret: Redacted.make(SIGNING_SECRET),
          });
          yield* installSlackManagerApp(ring, {
            ...owner,
            botToken: Redacted.make(BOT_TOKEN),
            botUserId,
            botId: "B0001",
            scopes: [],
          });
        }

        const found = (reader: string, botUserId: string) =>
          Effect.map(
            asMember(reader, (db) => slackManagerOfBotUser(db, organizationId, botUserId)),
            Option.isSome,
          );

        assert.equal(yield* found(colleague, "U0TEAM"), true);
        assert.equal(yield* found(userId, "U0CHIEF"), true);
        assert.equal(yield* found(colleague, "U0CHIEF"), false);

        yield* makeManagerPrivate(yield* memberDb(userId), agentId);
        assert.equal(yield* found(userId, "U0TEAM"), true);
        assert.equal(yield* found(colleague, "U0TEAM"), false);
      }),
  );

  it.effect("renames its own Manager's app alone", () =>
    Effect.gen(function* () {
      const ours = yield* openManager;
      const theirs = yield* openManager;
      const owner = { organizationId: ours.organizationId, agentId: ours.agentId, appId: "A0007" };

      yield* createSlackManagerApp(ring, yield* memberDb(ours.userId), {
        ...owner,
        teamId: "T0001",
        clientId: "7.8",
        clientSecret: Redacted.make(CLIENT_SECRET),
        signingSecret: Redacted.make(SIGNING_SECRET),
        handle: "release-bot",
      });

      assert.equal(
        yield* renameSlackManagerApp(
          yield* memberDb(ours.userId),
          { ...owner, organizationId: theirs.organizationId },
          { handle: "x", handlePicked: true },
        ),
        false,
      );
      assert.equal(
        yield* renameSlackManagerApp(
          yield* memberDb(ours.userId),
          { ...owner, appId: "A0008" },
          { handle: "x", handlePicked: true },
        ),
        false,
      );
      assert.equal(
        yield* renameSlackManagerApp(yield* memberDb(ours.userId), owner, {
          handle: "Ship captain",
          handlePicked: true,
        }),
        true,
      );

      const [standing] = yield* slackManagerAppStandings(
        yield* memberDb(ours.userId),
        ours.organizationId,
      );

      assert.equal(standing?.handle, "Ship captain");
    }),
  );
});
