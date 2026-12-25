import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { RUNNER_TOKEN_QUERY } from "@repo/agent-runner/protocol";
import { Database } from "@repo/database/core/query";
import { createAgent, recordAgentRunnerToken } from "@repo/database/models/agent-store";
import { registerDevice } from "@repo/database/models/device-store";
import { type KeyRing, parseKeyRing } from "@repo/database/models/provider-key-seal";
import { listProviderKeyRows, saveProviderKey } from "@repo/database/models/provider-key-store";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { CONVERSATION_RUNTIME, type ConversationRuntime } from "@repo/database/storage-vocabulary";
import { DEVICE_LAYOUT, getTestDB, startTask } from "@repo/database/testing";
import {
  AGENT_MACHINE,
  AGENT_PAYER,
  type AgentMachineKind,
  type AgentPayer,
} from "@repo/features/agent-wire";
import { DEVICE_CAPABILITY } from "@repo/features/device-agent-wire";
import { PROVIDER_KEY_KIND, PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import { SANDBOX_PROVIDER, type SandboxProviderKey } from "@repo/wire";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { Clock, DateTime, Effect, Layer, Logger, Option, Redacted, Result } from "effect";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import {
  CODEX_DEVICE_OAUTH,
  sealCodexDeviceCredentials,
} from "../../accounts/chatgpt-credentials.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../../environment.js";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "../../http/http.js";
import { noHostedEnvironment } from "../../testing/hosted-environment.js";
import { launchUrl, runnerTokenDigest } from "../workspace-mcp/bearer.js";
import { RUNNER_TOKEN_PATH, runnerTokenApp } from "./runner-token-app.js";

const ORIGIN = "https://app.test";
const RECORDED_LAUNCH = 1;
const KEK = `1:${Buffer.alloc(32, 7).toString("base64")}`;
const MINUTE = 60 * 1000;

function ring(): KeyRing {
  const parsed = parseKeyRing(Redacted.make(KEK));

  if (Result.isFailure(parsed)) return assert.fail("not a ring");

  return parsed.success;
}

const ENVIRONMENT: HostedEnvironmentValues = {
  ...noHostedEnvironment,
  providerKeyEncryptionKeys: Redacted.make(KEK),
};

function openAi() {
  const state = { renewals: 0 };

  const respond = async (url: string, init: RequestInit): Promise<Response> => {
    assert.equal(url, CODEX_DEVICE_OAUTH.TOKEN_URL);

    const body: { readonly refresh_token?: string } = JSON.parse(
      await new Response(init.body).text(),
    );

    assert.equal(body.refresh_token, `refresh-${state.renewals}`);
    state.renewals += 1;

    return Response.json({
      access_token: `access-${state.renewals}`,
      refresh_token: `refresh-${state.renewals}`,
      expires_in: 3600,
    });
  };

  return { state, respond };
}

const standing = Effect.gen(function* () {
  const openai = openAi();
  const logged: string[] = [];

  const services = Layer.mergeAll(
    Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
    Layer.succeed(Database, yield* Database),
    Layer.succeed(Clock.Clock, yield* Clock.Clock),
    Layer.succeed(HostedEnvironment, ENVIRONMENT),
    fakeHttpClientLayer(openai.respond),
    Logger.layer([Logger.make(({ message }) => logged.push(JSON.stringify(message)))]),
  );

  const web = HttpRouter.toWebHandler(runnerTokenApp().pipe(HttpRouter.provideRequest(services)), {
    disableLogger: true,
  });

  yield* Effect.addFinalizer(() => Effect.promise(() => web.dispose()));

  const ask = (bearer: string | undefined, method = "POST", renew = false) =>
    Effect.promise(async () => {
      const headers = new Headers();

      if (bearer !== undefined) headers.set("authorization", `Bearer ${bearer}`);
      const url = new URL(launchUrl(`${ORIGIN}${RUNNER_TOKEN_PATH}`, RECORDED_LAUNCH));

      if (renew) url.searchParams.set(RUNNER_TOKEN_QUERY.RENEW, "");

      const response = await web.handler(new Request(url, { method, headers }));

      return {
        status: response.status,
        cache: response.headers.get("cache-control"),
        body: await response.json(),
      };
    });

  return { ask, openai, logged };
});

const agentOn = (
  runtime: ConversationRuntime,
  payer: AgentPayer,
  model = "openai/gpt-5.5",
  machine: AgentMachineKind = AGENT_MACHINE.VERCEL,
  sandboxProvider?: SandboxProviderKey,
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const userId = `user-${randomUUID()}`;
    yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });
    const task = yield* startTask(userId, { name: "Teammate invitations" });
    const deviceId = randomUUID();

    if (machine === AGENT_MACHINE.DEVICE) {
      yield* registerDevice(userId, {
        id: deviceId,
        name: "rack-1",
        ...DEVICE_LAYOUT,
        ...(sandboxProvider === undefined
          ? undefined
          : { capabilities: [DEVICE_CAPABILITY.RUNS_VMS] }),
      });
    }

    const started = yield* createAgent(userId, {
      taskId: task.id,
      idempotencyKey: randomUUID(),
      model,
      effort: "high",
      repository: "acme/relay",
      descriptionSnapshot: "# Teammate invitations\n",
      prompt: null,
      runtime,
      payer,
      ...(machine === AGENT_MACHINE.DEVICE ? { machine, deviceId } : undefined),
      ...(sandboxProvider === undefined ? undefined : { sandboxProvider }),
    });

    const agent = Option.getOrThrow(started).agent;
    const bearer = randomBytes(32).toString("base64url");
    yield* recordAgentRunnerToken(userId, agent.id, runnerTokenDigest(bearer));

    return { userId, workspaceId: task.workspaceId, agentId: agent.id, bearer };
  });

const codexOnPlan = agentOn(CONVERSATION_RUNTIME.CODEX, AGENT_PAYER.CHATGPT_SUBSCRIPTION);

const WORKSPACE = "chatgpt-workspace-fixture";

const signIn = (userId: string, workspaceId: string, minutesLeft: number) =>
  Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const accessExpiresAt = new Date(now.getTime() + minutesLeft * 60_000);

    const { sealed, hint } = sealCodexDeviceCredentials(ring(), userId, {
      accessToken: "access-0",
      refreshToken: "refresh-0",
      idToken: "id-token-0",
      accountId: "chatgpt-subject",
      chatgptAccountId: WORKSPACE,
      accessExpiresAt,
    });

    yield* saveProviderKey({
      userId,
      workspaceId,
      provider: PROVIDER_KEY_PROVIDER.OPENAI,
      kind: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
      sealed,
      hint,
      fastAccess: null,
      now,
      accessExpiresAt,
    });
  });

it.layer(getTestDB())("the runner's token route", (it) => {
  it.effect(
    "hands a Codex agent on the plan its starter's access token and workspace, uncached, renewed first once less than forty-five minutes are left, and logs none of it",
    () =>
      Effect.gen(function* () {
        const { ask, openai, logged } = yield* standing;
        const agent = yield* codexOnPlan;
        yield* signIn(agent.userId, agent.workspaceId, 60);

        const fresh = yield* ask(agent.bearer);
        assert.deepEqual(fresh, {
          status: HOSTED_HTTP_STATUS.OK,
          cache: "private, no-store",
          body: { accessToken: "access-0", chatgptAccountId: WORKSPACE },
        });
        assert.equal(openai.state.renewals, 0);

        yield* TestClock.adjust("16 minutes");
        const renewed = yield* ask(agent.bearer);
        assert.deepEqual(renewed.body, { accessToken: "access-1", chatgptAccountId: WORKSPACE });
        assert.equal(openai.state.renewals, 1);

        const [row] = yield* listProviderKeyRows(
          agent.userId,
          agent.workspaceId,
          PROVIDER_KEY_KIND.CHATGPT_OAUTH,
        );

        const now = (yield* DateTime.nowAsDate).getTime();
        assert.equal(row?.accessExpiresAt?.getTime(), now + 60 * MINUTE);

        yield* TestClock.adjust("5 minutes");
        assert.deepEqual((yield* ask(agent.bearer)).body, {
          accessToken: "access-1",
          chatgptAccountId: WORKSPACE,
        });
        assert.equal(openai.state.renewals, 1);

        const inHostVm = yield* agentOn(
          CONVERSATION_RUNTIME.CODEX,
          AGENT_PAYER.CHATGPT_SUBSCRIPTION,
          "openai/gpt-5.5",
          AGENT_MACHINE.DEVICE,
          SANDBOX_PROVIDER.HOST,
        );

        yield* signIn(inHostVm.userId, inHostVm.workspaceId, 60);
        assert.equal((yield* ask(inHostVm.bearer)).status, HOSTED_HTTP_STATUS.OK);

        const log = logged.join("\n");

        for (const secret of ["access-0", "access-1", "refresh-1", agent.bearer]) {
          assert.equal(log.includes(secret), false, "a secret in the log");
        }
      }),
  );

  it.effect("renews a token Codex was refused, though it had most of its hour left", () =>
    Effect.gen(function* () {
      const { ask, openai } = yield* standing;
      const agent = yield* codexOnPlan;
      yield* signIn(agent.userId, agent.workspaceId, 60);

      const renewed = yield* ask(agent.bearer, "POST", true);
      assert.deepEqual(renewed.body, { accessToken: "access-1", chatgptAccountId: WORKSPACE });
      assert.equal(openai.state.renewals, 1);
    }),
  );

  it.effect("advances the agent's runnerLaunchedAt when handing a token to a warm runner", () =>
    Effect.gen(function* () {
      const { ask } = yield* standing;
      yield* TestClock.setTime(1_000);
      const agent = yield* codexOnPlan;
      yield* signIn(agent.userId, agent.workspaceId, 60);

      yield* TestClock.setTime(5_000);
      const answer = yield* ask(agent.bearer);
      assert.equal(answer.status, HOSTED_HTTP_STATUS.OK);

      const db = yield* Database;

      const [row] = yield* db
        .select({ runnerLaunchedAt: agentTable.runnerLaunchedAt })
        .from(agentTable)
        .where(eq(agentTable.id, agent.agentId));

      assert.equal(row?.runnerLaunchedAt?.getTime(), 5_000);
    }),
  );

  it.effect(
    "hands nothing to a missing, unknown or retired bearer, nor to an agent not on Codex on the plan in the cloud",
    () =>
      Effect.gen(function* () {
        const { ask, openai } = yield* standing;
        const agent = yield* codexOnPlan;
        yield* signIn(agent.userId, agent.workspaceId, 60);
        const invalid = { error: HOSTED_API_ERROR.INVALID_TOKEN };

        assert.deepEqual((yield* ask(undefined)).body, invalid);
        assert.equal((yield* ask(undefined)).status, HOSTED_HTTP_STATUS.UNAUTHORIZED);
        assert.deepEqual((yield* ask("not-a-runner-bearer")).body, invalid);
        assert.equal(
          (yield* ask(agent.bearer, "GET")).status,
          HOSTED_HTTP_STATUS.METHOD_NOT_ALLOWED,
        );

        const others = [
          agentOn(CONVERSATION_RUNTIME.CODEX, AGENT_PAYER.API_KEY),
          agentOn(
            CONVERSATION_RUNTIME.CLAUDE_CODE,
            AGENT_PAYER.CLAUDE_SUBSCRIPTION,
            "anthropic/claude-opus-5.5",
          ),
          agentOn(CONVERSATION_RUNTIME.CLAUDE_CODE, AGENT_PAYER.CHATGPT_SUBSCRIPTION),
          agentOn(
            CONVERSATION_RUNTIME.CODEX,
            AGENT_PAYER.CHATGPT_SUBSCRIPTION,
            "openai/gpt-5.5",
            AGENT_MACHINE.DEVICE,
          ),
        ];

        for (const other of others) {
          const { userId, workspaceId, bearer } = yield* other;
          yield* signIn(userId, workspaceId, 60);
          const refused = yield* ask(bearer);
          assert.equal(refused.status, HOSTED_HTTP_STATUS.FORBIDDEN);
          assert.deepEqual(refused.body, { error: HOSTED_API_ERROR.NOT_PERMITTED });
        }

        yield* recordAgentRunnerToken(agent.userId, agent.agentId, null);
        assert.deepEqual((yield* ask(agent.bearer)).body, invalid);
        assert.equal(openai.state.renewals, 0);
      }),
  );
});
