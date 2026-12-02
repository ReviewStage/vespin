import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { createAgent, updateAgentServers } from "@repo/database/models/agent-store";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, startTask } from "@repo/database/testing";
import { AGENT_PAYER } from "@repo/features/agent-wire";
import { INTEGRATION_PROVIDER, type IntegrationProvider } from "@repo/features/integration-wire";
import { noNetwork } from "@repo/wire/testing";
import { Effect, Layer, Option, Result } from "effect";
import {
  fixtureGitHubApp,
  GITHUB_APP_SETTINGS,
  openGithubUser,
  overNoGitHub,
} from "../../testing/github-app-fake.js";
import {
  CONNECTOR_ASKED_NOTHING,
  integrationConnectOf,
  integrationConnectOver,
} from "../../testing/integration-connect.js";
import type { ConversationAdmission } from "../sessions/admitted-conversation.js";
import { CONNECTION_POLICY } from "./role.js";
import { type ServerStanding, turnServers } from "./servers.js";

const codingSession = Effect.gen(function* () {
  const userId = yield* openGithubUser();

  const task = yield* startTask(userId, {
    name: "Teammate invitations",
    repository: "acme/relay",
  });

  const started = yield* createAgent(userId, {
    taskId: task.id,
    idempotencyKey: randomUUID(),
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    descriptionSnapshot: "# Teammate invitations\n",
    prompt: null,
    repository: "acme/relay",
    runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
    payer: AGENT_PAYER.CLAUDE_SUBSCRIPTION,
  });

  assert.ok(Option.isSome(started));
  const agent = started.value.agent;

  const admitted: ConversationAdmission = Result.succeed({
    caller: userId,
    target: { userId, conversationId: agent.conversationId },
    runtimeSessionId: undefined,
    timeZone: undefined,
  });

  return {
    userId,
    agentId: agent.id,
    conversationId: agent.conversationId,
    admission: Effect.succeed(admitted),
  };
});

const GITHUB = INTEGRATION_PROVIDER.GITHUB;
const LINEAR = INTEGRATION_PROVIDER.LINEAR;
const SLACK = INTEGRATION_PROVIDER.SLACK;
const { ALWAYS_ON, AGENT_SWITCHES } = CONNECTION_POLICY;

function bare(account: string, providers: readonly IntegrationProvider[]): ServerStanding {
  return {
    on: true,
    account,
    connections: providers.map((provider) => ({
      provider,
      connectionName: provider,
      instanceKey: account,
    })),
  };
}

const EVERY_CONNECTOR = integrationConnectOf(() => CONNECTOR_ASKED_NOTHING);

const GITHUB_APP = overNoGitHub(fixtureGitHubApp(GITHUB_APP_SETTINGS));

it.layer(Layer.mergeAll(getTestDB(), noNetwork, EVERY_CONNECTOR, GITHUB_APP))(
  "an agent's MCP servers",
  (it) => {
    it.effect(
      "a turn is handed no server the deployment does not offer the account: one its allowlist withholds from the account, or one not set up, reaches none of its agents",
      () =>
        Effect.gen(function* () {
          const agent = yield* codingSession;
          yield* updateAgentServers(agent.userId, agent.agentId, [LINEAR]);

          const deployment = (allowed: string) =>
            integrationConnectOver({
              LINEAR_CONNECTOR_UID: "oauth/linear",
              SLACK_CONNECTOR_UID: "oauth/slack",
              SLACK_ALLOWED_ACCOUNTS: allowed,
            });

          const handed = (allowed: string) =>
            Effect.all([
              turnServers(agent.admission, ALWAYS_ON),
              turnServers(agent.admission, ALWAYS_ON),
              turnServers(agent.admission, AGENT_SWITCHES),
            ]).pipe(Effect.provide(deployment(allowed)));

          const standing = (providers: readonly IntegrationProvider[]): ServerStanding =>
            bare(agent.userId, providers);

          assert.deepEqual(yield* handed("@stagereview.example"), [
            standing([GITHUB, LINEAR]),
            standing([GITHUB, LINEAR]),
            standing([GITHUB]),
          ]);
          assert.deepEqual(yield* handed(`${agent.userId}@app.test`), [
            standing([GITHUB, LINEAR, SLACK]),
            standing([GITHUB, LINEAR, SLACK]),
            standing([GITHUB, SLACK]),
          ]);
        }),
    );
  },
);
