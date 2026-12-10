import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { it } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Effect, Option, Redacted, Result } from "effect";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { slackManagerApp } from "../../schemas/slack-manager-app.js";
import { SLACK_MANAGER_APP_STATE } from "../../storage-vocabulary.js";
import {
  getTestDB,
  openAccount,
  openAgentOnOwnTask,
  openManagerAgent,
  openWorkspace,
} from "../../testing/index.js";
import { parseKeyRing } from "../provider-key-seal.js";
import {
  createSlackManagerApp,
  installSlackManagerApp,
  type SlackManagerApp,
  slackManagerAppByAppId,
  slackManagerAppOfAgent,
  slackManagerAppStandings,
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
          createdByUserId: userId,
          handle: "release-bot",
        };

        assert.equal(yield* createSlackManagerApp(ring, app), true);
        assert.equal(yield* createSlackManagerApp(ring, { ...app, appId: "A0002" }), false);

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
        };

        assert.deepEqual(
          plainOf(yield* slackManagerAppOfAgent(ring, organizationId, agentId)),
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
          plainOf(yield* slackManagerAppByAppId(ring, "A0001")),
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
          plainOf(yield* slackManagerAppOfAgent(ring, organizationId, agentId)),
          Option.some(created),
        );

        yield* db.delete(agentTable).where(eq(agentTable.id, agentId));
        assert.equal(Option.isNone(yield* slackManagerAppByAppId(ring, "A0001")), true);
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
        createdByUserId: ours.userId,
      });

      assert.equal(
        yield* createSlackManagerApp(ring, appOf(theirs.organizationId, ours.agentId, "A0004")),
        false,
      );
      assert.equal(
        yield* createSlackManagerApp(ring, appOf(ours.organizationId, coderId, "A0005")),
        false,
      );
      assert.equal(
        yield* createSlackManagerApp(ring, appOf(ours.organizationId, ours.agentId, "A0003")),
        true,
      );

      assert.equal(
        Option.isNone(yield* slackManagerAppOfAgent(ring, theirs.organizationId, ours.agentId)),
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
          yield* slackManagerAppOfAgent(ring, ours.organizationId, ours.agentId),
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

      yield* createSlackManagerApp(ring, {
        organizationId: ours.organizationId,
        agentId: second.id,
        appId: "A0006",
        teamId: "T0001",
        clientId: "5.6",
        clientSecret: Redacted.make(CLIENT_SECRET),
        signingSecret: Redacted.make(SIGNING_SECRET),
        createdByUserId: ours.userId,
      });

      const stateOf = (standings: readonly { agentId: string; state: string | null }[]) =>
        new Map(standings.map(({ agentId, state }) => [agentId, state]));

      assert.deepEqual(
        stateOf(yield* slackManagerAppStandings(ours.userId, ours.organizationId)),
        new Map([
          [ours.agentId, null],
          [second.id, SLACK_MANAGER_APP_STATE.CREATED],
        ]),
      );
      assert.deepEqual(yield* slackManagerAppStandings(theirs.userId, ours.organizationId), []);
    }),
  );
});
