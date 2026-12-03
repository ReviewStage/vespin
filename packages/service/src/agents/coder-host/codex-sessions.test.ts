import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import {
  type CodexConfig,
  INPUT_LINE,
  type InputLine,
  PERMISSION_MODE,
  RUNNER_ENV,
  RUNNER_HARNESS,
} from "@repo/agent-runner/protocol";
import { Database } from "@repo/database/core/query";
import {
  type Agent,
  createAgent,
  readAgentRouting,
  updateAgentPermissionModeCommitted,
} from "@repo/database/models/agent-store";
import { registerDevice } from "@repo/database/models/device-store";
import {
  type KeyRing,
  parseKeyRing,
  sealProviderKey,
} from "@repo/database/models/provider-key-seal";
import { removeProviderKey, saveProviderKey } from "@repo/database/models/provider-key-store";
import { storeWriter } from "@repo/database/models/writer";
import { user } from "@repo/database/schemas/auth";
import { deviceAgentLine } from "@repo/database/schemas/device-agent";
import { CONVERSATION_RUNTIME, MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { DEVICE_LAYOUT, getTestDB, startTask } from "@repo/database/testing";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { AGENT_MACHINE, AGENT_PAYER } from "@repo/features/agent-wire";
import {
  DEVICE_AGENT_LINE_KIND,
  DEVICE_CAPABILITY,
  deviceAgentLaunchSecretsSchema,
} from "@repo/features/device-agent-wire";
import { PROVIDER_KEY_KIND, PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import type { Sandbox } from "@repo/sandbox";
import { memorySandbox } from "@repo/sandbox/testing";
import { fixtureToken, vercelSandboxOver } from "@repo/sandbox/vercel/testing";
import type { WireRecord } from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { DateTime, Effect, Layer, Option, Redacted, Result, Schema } from "effect";
import type { HttpClient } from "effect/http";
import { vi } from "vitest";
import {
  CHATGPT_OAUTH,
  CODEX_DEVICE_OAUTH,
  sealCodexDeviceCredentials,
} from "../../accounts/chatgpt-credentials.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../../environment.js";
import { GITHUB_APP_WITH_TOKENS } from "../../testing/github-app-fake.js";
import {
  launchBearer,
  launchLines,
  launchRead,
  readCodexConfig,
  runnerSandboxApi,
  stdinRead,
} from "../../testing/runner-sandbox-fake.js";
import { claimedDeviceAgentLine } from "../device-agent.js";
import { agentMachinesLayer } from "../machine/agent-machines.js";
import { sandboxMachineLayer } from "../machine/sandbox-machine.js";
import { RUNTIME_REFUSAL, SESSION_SEND_OUTCOME } from "../sessions/agent-sessions.js";
import { runnerTokenDigest } from "../workspace-mcp/bearer.js";
import { AgentImage } from "./agent-image.js";
import { codexSessions } from "./codex-sessions.js";
import type { RunnerSessionsOptions } from "./runner-sessions.js";
import { CODER_TOOL_SET } from "./tool-set.js";

/** What every case runs over: the store, and sandboxes kept in memory. */
const SUITE = Layer.merge(getTestDB(), memorySandbox().layer);

/**
 * A coding agent's sessions on Codex, against a fake of Vercel Sandbox's
 * REST API and of OpenAI's token endpoint, over a real store: on the plan,
 * the runner launched naming our token route and handed no token, the
 * account's token renewed first where less than forty-five minutes are left;
 * a local agent's launch on its Mac, sealed in its line with no token in it,
 * on the plan's route or on the Mac's own Codex sign-in; a stop and a reset; a
 * relaunch on Codex's thread after the sandbox stopped; and a sign-in OpenAI
 * signed out, or none at all, failing the launch with that refusal and
 * opening nothing. Synthetic accounts, tokens, and snapshot ids throughout.
 */

const IMAGE = "agent-image:fixture";
const EVENTS_URL = "https://app.test/api/agents/runner-events";
const LINES_URL = "https://app.test/api/agents/runner-lines";
const TRANSCRIPTS_URL = "https://app.test/api/agents/runner-transcripts";
const PICTURES_URL = "https://app.test/api/agents/runner-pictures";
const MCP_URL = "https://app.test/api/agents/mcp";

/** The host every address the runner reaches us at names, which the firewall swaps its bearer in on. */
const SERVICE_HOST = "app.test";

/** The one integration the agent is handed, a server of its own. */
const LINEAR_SERVER = { name: "linear", url: `${MCP_URL}/integrations/linear` };
const INSTRUCTIONS = "You are a Vespin coding agent.";
const KEK = `1:${Buffer.alloc(32, 3).toString("base64")}`;
const TOKEN_URL = "https://app.test/api/agents/runner-token";

/** The query every URL a runner is handed names its launch by, here the agent's first. */
const FIRST_LAUNCH = "?runnerLaunch=1";
const MINUTE = 60 * 1000;

/** The ChatGPT workspace a device-code login's ID token names. */
const WORKSPACE = "chatgpt-workspace-fixture";

/** Codex's ChatGPT backend, where a sandbox's runner sends the plan's token itself. */
const CODEX_BACKEND_HOST = "chatgpt.com";

function ring(): KeyRing {
  const parsed = parseKeyRing(Redacted.make(KEK));

  if (Result.isFailure(parsed)) return assert.fail("not a ring");

  return parsed.success;
}

/**
 * OpenAI's token endpoint as a renewal reaches it, in Codex's JSON: each
 * renewal rotates the refresh token and answers the next access token, good
 * for an hour.
 */
function openAi() {
  const state = { renewals: 0 };

  const respond = async (url: string, init: RequestInit): Promise<Response> => {
    if (url !== CODEX_DEVICE_OAUTH.TOKEN_URL) assert.fail(`an unexpected call to OpenAI: ${url}`);
    const body = await new Response(init.body).text();
    const sent: { readonly refresh_token?: string } = JSON.parse(body);
    const refreshToken = sent.refresh_token;
    assert.equal(refreshToken, `refresh-${state.renewals}`);
    state.renewals += 1;

    return Response.json({
      access_token: `access-${state.renewals}`,
      refresh_token: `refresh-${state.renewals}`,
      expires_in: 3600,
    });
  };

  return { state, respond };
}

const NO_KEYS: HostedEnvironmentValues = {
  posthogPersonalApiKey: undefined,
  posthogProjectId: undefined,
  posthogApiHost: undefined,
  posthogProjectApiKey: undefined,
  posthogIngestHost: undefined,
  cronSecret: undefined,
  githubWebhookSecret: undefined,
  providerKeyEncryptionKeys: Redacted.make(KEK),
  titleAnthropicApiKey: undefined,
  previewApiKeys: {},
};

/** The agent's machine over the fake Vercel the client given answers as, its checkout run on this test's own runner. */
function machineOver<E, R>(http: Layer.Layer<HttpClient.HttpClient | Sandbox, E, R>) {
  return sandboxMachineLayer({
    run: (effect) => Effect.runPromise(effect),
  }).pipe(Layer.provide(http));
}

/** Everything but the store: Vercel and OpenAI behind one client, the agent's machine, and the image. */
function services(
  api: ReturnType<typeof runnerSandboxApi>,
  openai: ReturnType<typeof openAi> = openAi(),
) {
  const http = Layer.provideMerge(
    vercelSandboxOver(api.respond),
    fakeHttpClientLayer((url, init) =>
      new URL(url).origin === CHATGPT_OAUTH.ISSUER
        ? openai.respond(url, init)
        : api.respond(url, init),
    ),
  );

  return Layer.mergeAll(
    http,
    machineOver(http),
    GITHUB_APP_WITH_TOKENS.pipe(Layer.provide(http)),
    Layer.succeed(HostedEnvironment, NO_KEYS),
    Layer.succeed(AgentImage, {
      reference: Effect.succeed(IMAGE),
      runner: Effect.succeed([]),
    }),
  );
}

/** An account with one GPT agent on a task with no repository. */
const openAgent = Effect.gen(function* () {
  const userId = `user-${randomUUID()}`;
  yield* Effect.flatMap(Database, (db) =>
    db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
  );
  const task = yield* startTask(userId, { name: "Teammate invitations" });

  const started = yield* createAgent(userId, {
    taskId: task.id,
    idempotencyKey: "start-1",
    model: "openai/gpt-6.1-sol",
    effort: "xhigh",
    descriptionSnapshot: "# Teammate invitations\n",
    prompt: null,
    repository: null,
    runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
  });

  assert.ok(Option.isSome(started));

  return { userId, agent: started.value.agent };
});

/** The account's plan connected through Codex's device-code login, its access token `access-0` good for the minutes given. */
const signIn = (userId: string, minutesLeft: number) =>
  Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const accessExpiresAt = new Date(now.getTime() + minutesLeft * MINUTE);

    const { sealed, hint } = sealCodexDeviceCredentials(ring(), userId, {
      accessToken: "access-0",
      refreshToken: "refresh-0",
      idToken: "id-token-0",
      accountId: "chatgpt-subject",
      chatgptAccountId: WORKSPACE,
      accessExpiresAt,
    });

    return yield* saveProviderKey(
      userId,
      PROVIDER_KEY_PROVIDER.OPENAI,
      PROVIDER_KEY_KIND.CHATGPT_OAUTH,
      sealed,
      hint,
      null,
      now,
      accessExpiresAt,
    );
  });

function sessionsFor(userId: string, sequence: { next: number } = { next: 0 }) {
  const options: RunnerSessionsOptions = {
    userId,
    eventsUrl: EVENTS_URL,
    linesUrl: LINES_URL,
    mcpUrl: MCP_URL,
    mcpToolTimeoutSeconds: 800,
    transcriptsUrl: TRANSCRIPTS_URL,
    picturesUrl: PICTURES_URL,
    integrations: () => Effect.succeed([LINEAR_SERVER]),
    instructions: () => Effect.succeed(INSTRUCTIONS),
    nextSequence: () => Effect.sync(() => sequence.next),
    tokenUrl: TOKEN_URL,
  };

  return codexSessions(options);
}

/** What the newest policy the sandbox's firewall was sent sets on the host given: OpenAI's API, unless another is named. */
const openAiRules = (api: ReturnType<typeof runnerSandboxApi>, host = "api.openai.com") => {
  // SAFETY: the fake keeps each network policy as the service sent it, whose rules are listed by host under `allow`.
  const policy = api.policies.at(-1)?.policy as { readonly allow?: WireRecord } | undefined;

  return policy?.allow?.[host];
};

/** The swap the firewall carries for a credential: its bearer set where a request carries the placeholder's. */
const swapRule = (placeholder: string, credential: string) => ({
  match: {
    headers: [{ key: { exact: "authorization" }, value: { exact: `Bearer ${placeholder}` } }],
  },
  transform: [{ headers: { authorization: `Bearer ${credential}` } }],
});

/** The developer's words of a message line: what follows the turn's own words, which lead every message (`turn-message.ts`). */
const developerContent = (line: InputLine | undefined) =>
  line?.type === INPUT_LINE.MESSAGE ? line.content.slice(1) : [];

const message = (agent: Agent, text: string, lineId?: string) => ({
  conversationId: agent.conversationId,
  turn: "typed" as const,
  message: text,
  ...(lineId === undefined ? undefined : { lineId }),
});

/** A message written as the line awaiting the turn its send queues, as a steer's is (`steer.ts`), and handed on under its line id. */
const writtenLine = (agent: Agent, text: string) =>
  Effect.gen(function* () {
    const clientKey = randomUUID();
    const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
    yield* writer.writeAwaitingLine(
      { userId: agent.userId, conversationId: agent.conversationId },
      { text, clientKey, sender: { kind: MESSAGE_SENDER.APP } },
      Effect.succeed(true),
    );

    return message(agent, text, sentLineId(clientKey));
  });

/**
 * A Start's open of its agent's session on the message given, whose line its
 * Start wrote awaiting the turn it queues (`writtenLine`), and that turn
 * delivered where the open took it, as the agent-turns consumer hands it
 * over (`turn-delivery.ts`), which opens the place and launches the runner.
 */
const deliveredOpen = (
  sessions: Effect.Success<ReturnType<typeof sessionsFor>>,
  sent: Parameters<Effect.Success<ReturnType<typeof sessionsFor>>["open"]>[0],
) =>
  Effect.gen(function* () {
    const opened = yield* sessions.open(sent);

    if (opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED) {
      yield* sessions.deliverTurn(opened.sessionId, sent.conversationId);
    }

    return opened;
  });

it.layer(SUITE)("a coding agent's sessions on Codex", (it) => {
  it.effect(
    "a local agent's launch on its machine runs the Codex the machine checked in its folder, on the machine's own login: no credential of the account's, none saved needed, and its payer recorded as that login",
    () =>
      Effect.gen(function* () {
        const userId = `user-${randomUUID()}`;
        yield* Effect.flatMap(Database, (db) =>
          db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
        );
        const deviceId = randomUUID();
        const codexExecutable = "/Users/fixture/Library/Application Support/Vespin/codex/bin/codex";
        yield* registerDevice(userId, {
          id: deviceId,
          name: "Studio",
          ...DEVICE_LAYOUT,
          codexExecutable,
        });
        const task = yield* startTask(userId, { name: "Teammate invitations" });

        const localAgent = (payer: (typeof AGENT_PAYER)[keyof typeof AGENT_PAYER]) =>
          Effect.map(
            createAgent(userId, {
              taskId: task.id,
              idempotencyKey: randomUUID(),
              model: "openai/gpt-6.1-sol",
              effort: "xhigh",
              descriptionSnapshot: "# Teammate invitations\n",
              prompt: null,
              repository: null,
              runtime: CONVERSATION_RUNTIME.CODEX,
              payer,
              machine: AGENT_MACHINE.DEVICE,
              deviceId,
            }),
            (started) => Option.getOrThrow(started).agent,
          );

        const http = fakeHttpClientLayer(() => assert.fail("a local launch reaches no network"));

        const machines = agentMachinesLayer({
          run: (effect) => Effect.runPromise(effect),
        }).pipe(Layer.provide(http));

        /** The agent's launch, its line's row as stored and its secrets as the Mac's claim opens them. */
        const launched = (agent: Agent) =>
          Effect.gen(function* () {
            // Note that the machines are provided innermost, so the Mac's machine answers rather than the fake sandbox's.
            const sessions = yield* sessionsFor(userId).pipe(
              Effect.provide(machines),
              Effect.provide(services(runnerSandboxApi())),
            );

            const opened = yield* deliveredOpen(
              sessions,
              yield* writtenLine(agent, "Fix the invitations."),
            );

            assert.equal(opened.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
            const db = yield* Database;

            const [row] = yield* db
              .select()
              .from(deviceAgentLine)
              .where(eq(deviceAgentLine.agentId, agent.id));

            assert.ok(row !== undefined);

            const claimed = Option.getOrThrow(
              yield* claimedDeviceAgentLine(userId, deviceId, row.id).pipe(
                Effect.provide(Layer.succeed(HostedEnvironment, NO_KEYS)),
              ),
            );

            assert.ok("secrets" in claimed);

            const secrets = Schema.decodeUnknownSync(deviceAgentLaunchSecretsSchema)(
              claimed.secrets,
            );

            const [config] = secrets.stdin
              .trimEnd()
              .split("\n")
              .map((line: string): CodexConfig => JSON.parse(line));

            assert.ok(config !== undefined);

            return { stored: JSON.stringify(row), secrets, config };
          });

        // An agent recorded on the plan, as one started before every local agent ran on its machine's login, launches on that login.
        const onPlan = yield* localAgent(AGENT_PAYER.CHATGPT_SUBSCRIPTION);
        const plan = yield* launched(onPlan);
        // The runner is handed its bearer alone.
        assert.deepEqual(plan.secrets.env, {
          [RUNNER_ENV.BEARER]: plan.secrets.env[RUNNER_ENV.BEARER],
        });
        assert.equal(
          Option.getOrThrow(yield* readAgentRouting(userId, onPlan.id)).payer,
          AGENT_PAYER.MAC_SIGN_IN,
        );
        assert.equal(plan.config.executable, codexExecutable);
        assert.equal(plan.config.tokenUrl, `${TOKEN_URL}${FIRST_LAUNCH}`);
        const bearer = plan.secrets.env[RUNNER_ENV.BEARER] ?? "";
        // A Mac has no firewall of ours, so its runner is handed the bearer itself.
        const routing = Option.getOrThrow(yield* readAgentRouting(userId, onPlan.id));
        assert.equal(routing.runnerTokenHash, runnerTokenDigest(bearer));
        // The bearer is sealed in the row.
        assert.equal(plan.stored.includes(bearer), false, "a secret in the row in the clear");
        // Nor does a Mac that never said its runner reads a mode run one that asks: it is refused by name rather than run with full access.
        const asking = yield* localAgent(AGENT_PAYER.CHATGPT_SUBSCRIPTION);
        yield* updateAgentPermissionModeCommitted(userId, asking.id, AGENT_PERMISSION_MODE.ASK);

        const unasked = yield* Effect.gen(function* () {
          const sessions = yield* sessionsFor(userId).pipe(
            Effect.provide(machines),
            Effect.provide(services(runnerSandboxApi())),
          );

          return yield* deliveredOpen(sessions, yield* writtenLine(asking, "Fix the invitations."));
        });

        assert.deepEqual(unasked, {
          outcome: SESSION_SEND_OUTCOME.FAILED,
          status: 422,
          runtimeRefusal: RUNTIME_REFUSAL.MODES_UNSUPPORTED,
        });

        const askingLines = yield* Effect.flatMap(Database, (db) =>
          db.select().from(deviceAgentLine).where(eq(deviceAgentLine.agentId, asking.id)),
        );

        assert.equal(
          askingLines.some((line) => line.kind === DEVICE_AGENT_LINE_KIND.LAUNCH),
          false,
          "a launch queued for a runner that would run the mode unasked",
        );

        // A Mac's threads are kept at the service, no Codex home named, since the runner mirrors them
        // from Codex's own default under the machine's home. A host that says its runner reads a mode
        // is handed one.
        yield* registerDevice(userId, {
          id: deviceId,
          name: "Studio",
          ...DEVICE_LAYOUT,
          codexExecutable,
          capabilities: [DEVICE_CAPABILITY.PERMISSION_MODES],
        });
        const onKept = yield* localAgent(AGENT_PAYER.CHATGPT_SUBSCRIPTION);
        yield* updateAgentPermissionModeCommitted(userId, onKept.id, AGENT_PERMISSION_MODE.ASK);
        const kept = yield* launched(onKept);
        // Its runner reads the mode, so it is handed one that asks.
        assert.equal(kept.config.permissionMode, PERMISSION_MODE.ASK);
        assert.deepEqual(
          [kept.config.transcriptsUrl, kept.secrets.env.CODEX_HOME],
          [`${TRANSCRIPTS_URL}${FIRST_LAUNCH}`, undefined],
        );
      }),
  );

  it.effect(
    "open launches the runner in its Codex mode on the account's plan, which it asks our token route for, with no token of the plan's at the firewall or in the sandbox and the bearer's placeholder in its environment alone",
    () =>
      Effect.gen(function* () {
        vi.stubEnv("VERCEL_OIDC_TOKEN", fixtureToken());
        const api = runnerSandboxApi();
        const openai = openAi();
        const { userId, agent } = yield* openAgent;
        yield* signIn(userId, 60);
        yield* updateAgentPermissionModeCommitted(userId, agent.id, AGENT_PERMISSION_MODE.AUTO);
        const sessions = yield* sessionsFor(userId).pipe(Effect.provide(services(api, openai)));
        const line = yield* writtenLine(agent, "Fix the invitations.");
        const { lineId } = line;
        assert.ok(lineId !== undefined);

        const opened = yield* deliveredOpen(sessions, line);

        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        assert.match(opened.sessionId, /^codex-[0-9a-f]{12}-[0-9a-f-]{36}$/u);
        const [sandbox] = api.sandboxes;
        assert.equal(sandbox?.tags.sessionId, opened.sessionId);
        // A token with an hour left is launched on as it stands.
        assert.equal(openai.state.renewals, 0);

        const [command] = api.commands;
        assert.ok(command !== undefined);
        assert.equal(command.user, "agent");
        assert.equal(command.env.CODEX_HOME, "/home/agent/.codex");
        assert.equal(command.env[RUNNER_ENV.CLAUDE_TOKEN], undefined);
        // The runner holds the placeholder, which the firewall standing as it started swaps on our
        // host for the bearer whose digest the agent's row records.
        const placeholder = command.env[RUNNER_ENV.BEARER];
        const bearer = launchBearer(api, command, SERVICE_HOST);
        assert.ok(placeholder !== undefined && bearer !== undefined && bearer.length > 20);
        const routing = Option.getOrThrow(yield* readAgentRouting(userId, agent.id));
        assert.equal(routing.runnerTokenHash, runnerTokenDigest(bearer));
        // The runner asks our route for the plan's tokens itself, so none is set at the firewall.
        assert.equal(openAiRules(api, CODEX_BACKEND_HOST), undefined);
        assert.equal(openAiRules(api), undefined);

        const {
          config,
          lines: [first],
        } = yield* launchRead(command, readCodexConfig);

        assert.deepEqual(config, {
          harness: RUNNER_HARNESS.CODEX,
          cwd: "/workspace/repository",
          agentId: agent.id,
          executable: "/usr/local/bin/codex",
          model: "gpt-6.1-sol",
          effort: "xhigh",
          developerInstructions: INSTRUCTIONS,
          firstSequence: 0,
          eventsUrl: `${EVENTS_URL}${FIRST_LAUNCH}`,
          picturesUrl: `${PICTURES_URL}${FIRST_LAUNCH}`,
          linesUrl: `${LINES_URL}${FIRST_LAUNCH}`,
          mcpUrl: MCP_URL,
          mcpToolTimeoutSeconds: 800,
          transcriptsUrl: `${TRANSCRIPTS_URL}${FIRST_LAUNCH}`,
          integrations: [LINEAR_SERVER],
          tokenUrl: `${TOKEN_URL}${FIRST_LAUNCH}`,
          installedSkills: "/opt/agent/installed-skills",
          permissionMode: PERMISSION_MODE.AUTO,
          warm: true,
        });
        assert.ok(first?.type === INPUT_LINE.MESSAGE);
        assert.equal(first.uuid, lineId);
        assert.deepEqual(developerContent(first), [{ type: "text", text: "Fix the invitations." }]);
        // No token anywhere in the command, the placeholder only in its environment, and the bearer nowhere in the sandbox.
        assert.equal(JSON.stringify(command).includes("access-0"), false);

        const visible = JSON.stringify([
          command.args,
          yield* launchLines(command),
          api.sandboxes,
          api.uploads.flatMap((upload) => [...upload.values()]),
        ]);

        for (const secret of ["access-0", "refresh-0", "id-token-0", placeholder, bearer]) {
          assert.equal(visible.includes(secret), false, "a secret outside the environment");
        }

        assert.equal(JSON.stringify(command.env).includes(bearer), false);
      }),
  );

  it.effect(
    "an agent its starter's OpenAI API key pays for launches with a placeholder as OPENAI_API_KEY, the key held at the firewall, an Ultrafast version on the ultrafast tier, never asks the plan, and is refused once the key is gone",
    () =>
      Effect.gen(function* () {
        vi.stubEnv("VERCEL_OIDC_TOKEN", fixtureToken());
        const apiKey = "sk-proj-fixture-account-key";
        const userId = `user-${randomUUID()}`;
        yield* Effect.flatMap(Database, (db) =>
          db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
        );
        const task = yield* startTask(userId, { name: "Teammate invitations" });

        const started = yield* createAgent(userId, {
          taskId: task.id,
          idempotencyKey: "start-key",
          model: "openai/gpt-6.1-sol-ultrafast",
          effort: "xhigh",
          descriptionSnapshot: "# Teammate invitations\n",
          prompt: null,
          repository: null,
          runtime: CONVERSATION_RUNTIME.CODEX,
          payer: AGENT_PAYER.API_KEY,
        });

        assert.ok(Option.isSome(started));
        const agent = started.value.agent;

        const owner = {
          userId,
          provider: PROVIDER_KEY_PROVIDER.OPENAI,
          kind: PROVIDER_KEY_KIND.API_KEY,
        };

        yield* saveProviderKey(
          userId,
          owner.provider,
          owner.kind,
          sealProviderKey(ring(), owner, Redacted.make(apiKey)),
          "sk-proj…-key",
          null,
          new Date(0),
        );

        // No ChatGPT sign-in at all: an agent on its key never asks one, so OpenAI's token endpoint is never called.
        const api = runnerSandboxApi();
        const openai = openAi();
        const sessions = yield* sessionsFor(userId).pipe(Effect.provide(services(api, openai)));

        const opened = yield* deliveredOpen(
          sessions,
          yield* writtenLine(agent, "Fix the invitations."),
        );

        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        const [command] = api.commands;
        assert.ok(command !== undefined);
        const placeholder = command.env[RUNNER_ENV.OPENAI_API_KEY];
        assert.ok(placeholder !== undefined && placeholder.length > 20);
        assert.deepEqual(openAiRules(api), [swapRule(placeholder, apiKey)]);
        assert.equal(command.env.CODEX_HOME, "/home/agent/.codex");
        // An Ultrafast version runs its base model on Codex's ultrafast tier, and on its fast one where the runner predates it.
        const { config } = stdinRead(command, readCodexConfig);
        assert.equal(config.model, "gpt-6.1-sol");
        assert.deepEqual([config.fast, config.ultrafast], [true, true]);
        const visible = JSON.stringify([command, api.sandboxes]);
        assert.equal(visible.includes(apiKey), false);
        assert.equal(
          (yield* sessions.send(opened.sessionId, message(agent, "Also the emails."))).outcome,
          SESSION_SEND_OUTCOME.ACCEPTED,
        );
        assert.equal(openai.state.renewals, 0);

        yield* removeProviderKey(userId, owner.provider, owner.kind);
        const gone = runnerSandboxApi();
        const without = yield* sessionsFor(userId).pipe(Effect.provide(services(gone)));
        assert.equal(
          (yield* deliveredOpen(without, yield* writtenLine(agent, "Go."))).outcome,
          SESSION_SEND_OUTCOME.FAILED,
        );
        assert.deepEqual(gone.commands, []);
      }),
  );
});
