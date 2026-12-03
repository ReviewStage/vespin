import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { RUNNER_UNIT } from "@repo/agent-runner/pins";
import {
  type ClaudeCodeConfig,
  INPUT_LINE,
  type InputLine,
  PERMISSION_MODE,
  RUNNER_ENV,
  RUNNER_HARNESS,
} from "@repo/agent-runner/protocol";
import { Database } from "@repo/database/core/query";
import { settleRunnerLostTurns } from "@repo/database/models/abandoned-turns";
import { claimAgentRunnerLease } from "@repo/database/models/agent-runner-lease";
import { readAgentRunnerRecord } from "@repo/database/models/agent-runner-record";
import {
  type Agent,
  createAgent,
  latestTurnsOfReached,
  readAgentRouting,
  updateAgentPermissionModeCommitted,
} from "@repo/database/models/agent-store";
import { deviceAgentLinesWaiting } from "@repo/database/models/device-agent-store";
import { recordDeviceLoginLimit } from "@repo/database/models/device-login-limit-store";
import { registerDevice } from "@repo/database/models/device-store";
import { parseKeyRing, sealProviderKey } from "@repo/database/models/provider-key-seal";
import { saveProviderKey } from "@repo/database/models/provider-key-store";
import { recordedRuntimeSession } from "@repo/database/models/recorded-session";
import { ANY_LAUNCH } from "@repo/database/models/runner-line-store";
import { type QueuedAgentTurn, storeWriter } from "@repo/database/models/writer";
import { user } from "@repo/database/schemas/auth";
import { CONVERSATION_RUNTIME, MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { DEVICE_LAYOUT, getTestDB, startTask } from "@repo/database/testing";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { AGENT_FAILURE, AGENT_MACHINE, AGENT_PAYER } from "@repo/features/agent-wire";
import {
  DEVICE_AGENT_LINE_KIND,
  DEVICE_CAPABILITY,
  type DeviceCapability,
  deviceAgentLaunchSecretsSchema,
} from "@repo/features/device-agent-wire";
import { PROVIDER_KEY_KIND, PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import type { Sandbox } from "@repo/sandbox";
import { memorySandbox } from "@repo/sandbox/testing";
import { fixtureToken, vercelSandboxOver } from "@repo/sandbox/vercel/testing";
import { MESSAGE_CHANNEL } from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import {
  Clock,
  Duration,
  Effect,
  Fiber,
  Layer,
  Logger,
  Option,
  Redacted,
  Result,
  Schema,
} from "effect";
import type { HttpClient } from "effect/http";
import { afterEach, vi } from "vitest";
import { MESSAGE_AUTHOR, TURN_STATUS } from "../../core.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../../environment.js";
import {
  connectWorkspaceGitHub,
  GITHUB_APP_WITH_TOKENS,
  GITHUB_FIXTURE_INSTALLATION_TOKEN,
  githubReaching,
  type InstallationFixture,
} from "../../testing/github-app-fake.js";
import { sandboxLaunch } from "../../testing/runner-rig.js";
import {
  launchBearer,
  launchLines,
  launchRead,
  readClaudeCodeConfig,
  runnerSandboxApi,
  runnerTook,
  stdinRead,
} from "../../testing/runner-sandbox-fake.js";
import { changedAgent } from "../agent-change.js";
import { claimedDeviceAgentLine } from "../device-agent.js";
import { agentMachinesLayer } from "../machine/agent-machines.js";
import type { SandboxRunner } from "../machine/sandbox-checkout.js";
import { sandboxMachineLayer } from "../machine/sandbox-machine.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "../repository-sandbox-contract.js";
import { REPOSITORY_REFUSAL } from "../repository-shell.js";
import {
  RUNTIME_REFUSAL,
  SESSION_CANCEL_OUTCOME,
  SESSION_RESET_OUTCOME,
  SESSION_SEND_OUTCOME,
} from "../sessions/agent-sessions.js";
import { runnerTokenDigest } from "../workspace-mcp/bearer.js";
import { AgentImage } from "./agent-image.js";
import { CODER } from "./bounds.js";
import { claudeCodeSessions } from "./claude-code-sessions.js";
import type { RunnerSessionsOptions } from "./runner-sessions.js";
import { TURN_HANDOVER } from "./runtime-sessions.js";
import { agentFailureOf } from "./status.js";
import { CODER_TOOL_SET } from "./tool-set.js";
import { TurnQueue, type TurnQueueService } from "./turn-delivery.js";

/** What every case runs over: the store, and sandboxes kept in memory. */
const SUITE = Layer.merge(getTestDB(), memorySandbox().layer);

/**
 * A coding agent's sessions on Claude Code, against a fake of Vercel
 * Sandbox's REST API that keeps every sandbox, command, stdin, and upload
 * it was asked for, over a real store: the image's runner started as the
 * SDK's own `agent` user with its secrets in its environment, the CLI's
 * credential a placeholder there that its firewall swaps, its config
 * and messages written to its stdin, a stop, a relaunch on the CLI's session
 * after the sandbox stopped, a launch's end stopping the sandbox unless a
 * Terminal holds it, and a reset deleting the sandbox and retiring the
 * runner's bearer. Synthetic accounts, tokens, and snapshot ids throughout.
 */

const IMAGE = "agent-image:fixture";

/** The runner's unit the deploy ships, which each launch installs whole in its sandbox. */
const RUNNER_FILES = [
  { name: RUNNER_UNIT.BUNDLE, contents: new TextEncoder().encode("// the deploy's runner") },
  { name: RUNNER_UNIT.PROFILER, contents: new TextEncoder().encode("the deploy's profiler") },
];

const EVENTS_URL = "https://app.test/api/agents/runner/events";
const LINES_URL = "https://app.test/api/agents/runner-lines";
const TRANSCRIPTS_URL = "https://app.test/api/agents/runner-transcripts";
const PICTURES_URL = "https://app.test/api/agents/runner-pictures";

/** The query every URL a runner is handed names its launch by, here the agent's first. */
const FIRST_LAUNCH = "?runnerLaunch=1";
const MCP_URL = "https://app.test/api/agents/mcp";

/** The host every address above names, which the firewall swaps the runner's bearer in on. */
const SERVICE_HOST = "app.test";

/** The one integration the agent is handed, a server of its own. */
const LINEAR_SERVER = { name: "linear", url: `${MCP_URL}/integrations/linear` };
const INSTRUCTIONS = "You are a Vespin coding agent.";
const PLAN_TOKEN = "sk-ant-oat01-fixture-plan-token";
const RING = `1:${Buffer.alloc(32, 3).toString("base64")}`;
const RELAY = { owner: "Acme", name: "Relay", defaultBranch: "trunk" } as const;
const RELAY_FULL_NAME = `${RELAY.owner}/${RELAY.name}`;

const RELAY_INSTALLATION: InstallationFixture = {
  id: 7,
  login: RELAY.owner,
  repositories: [RELAY],
};

const NO_KEYS: HostedEnvironmentValues = {
  posthogPersonalApiKey: undefined,
  posthogProjectId: undefined,
  posthogApiHost: undefined,
  posthogProjectApiKey: undefined,
  posthogIngestHost: undefined,
  cronSecret: undefined,
  githubWebhookSecret: undefined,
  providerKeyEncryptionKeys: Redacted.make(RING),
  titleAnthropicApiKey: undefined,
  previewApiKeys: {},
};

/** This test's own edge runner: each effect run as a root of its own, with none of its caller's context. */
const rootRunner: SandboxRunner = (effect) => Effect.runPromise(effect);

/** The agent's machine over the fake Vercel the client given answers as, its checkout run on the runner given, this test's own by default. */
function machineOver<E, R>(
  http: Layer.Layer<HttpClient.HttpClient | Sandbox, E, R>,
  run = rootRunner,
) {
  return sandboxMachineLayer({ run }).pipe(Layer.provide(http));
}

/** The script root readied the sandbox with before the runner started, as `sudo -n bash -c` ran it. */
function readyingScript(api: ReturnType<typeof runnerSandboxApi>): string {
  return api.runs.find((run) => run.args[0] === "-n" && run.args[2] === "-c")?.args[3] ?? "";
}

/** The agents' image as a deploy names it, the fixture's. */
const FIXTURE_IMAGE = Layer.succeed(AgentImage, {
  reference: Effect.succeed(IMAGE),
  runner: Effect.succeed(RUNNER_FILES),
});

/** Everything but the store, around the fake Vercel given. */
function services(
  api: ReturnType<typeof runnerSandboxApi>,
  http = api.layer,
  environment = NO_KEYS,
) {
  return Layer.mergeAll(
    http,
    machineOver(http),
    GITHUB_APP_WITH_TOKENS.pipe(Layer.provide(http)),
    Layer.succeed(HostedEnvironment, environment),
    FIXTURE_IMAGE,
  );
}

/** An account with one agent on a task with no repository, and no Claude plan. */
const openAgentWithoutPlan = Effect.gen(function* () {
  const userId = `user-${randomUUID()}`;
  yield* Effect.flatMap(Database, (db) =>
    db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
  );
  const task = yield* startTask(userId, { name: "Teammate invitations" });

  const started = yield* createAgent(userId, {
    taskId: task.id,
    idempotencyKey: "start-1",
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    descriptionSnapshot: "# Teammate invitations\n",
    prompt: null,
    repository: null,
    runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
  });

  assert.ok(Option.isSome(started));

  return { userId, agent: started.value.agent };
});

/** The account's Claude plan: its setup-token, sealed as Settings saves it. */
const savePlan = (userId: string) =>
  Effect.gen(function* () {
    const ring = parseKeyRing(Redacted.make(RING));
    assert.ok(Result.isSuccess(ring));

    const owner = {
      userId,
      provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
      kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
    };

    return yield* saveProviderKey(
      userId,
      owner.provider,
      owner.kind,
      sealProviderKey(ring.success, owner, Redacted.make(PLAN_TOKEN)),
      "sk-ant-oat…oken",
      null,
      new Date(0),
    );
  });

/** An account with one agent on a task with no repository, on its Claude plan. */
const openAgent = Effect.flatMap(openAgentWithoutPlan, (opened) =>
  Effect.map(savePlan(opened.userId), (plan) => ({ ...opened, plan })),
);

/** The sessions for the account, the next event number read from the counter given. */
function sessionsFor(userId: string, sequence: { next: number }) {
  const options: RunnerSessionsOptions = {
    userId,
    eventsUrl: EVENTS_URL,
    linesUrl: LINES_URL,
    mcpUrl: MCP_URL,
    mcpToolTimeoutSeconds: 800,
    transcriptsUrl: TRANSCRIPTS_URL,
    picturesUrl: PICTURES_URL,
    tokenUrl: "https://app.test/api/agents/runner-token",
    integrations: () => Effect.succeed([LINEAR_SERVER]),
    instructions: () => Effect.succeed(INSTRUCTIONS),
    nextSequence: () => Effect.sync(() => sequence.next),
  };

  return claudeCodeSessions(options);
}

const message = (agent: Agent, text: string, lineId?: string, spoken = false) => ({
  conversationId: agent.conversationId,
  turn: "typed" as const,
  message: text,
  ...(spoken ? { spoken } : undefined),
  ...(lineId === undefined ? undefined : { lineId }),
});

/** A message written as the line awaiting the turn its send queues or joins, as a Start's first line and a steer are (`start.ts`'s `openingLine`, `steer.ts`), and handed on under its line id. */
const writtenLine = (agent: Agent, text: string, spoken = false) =>
  Effect.gen(function* () {
    const clientKey = randomUUID();
    const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
    yield* writer.writeAwaitingLine(
      { userId: agent.userId, conversationId: agent.conversationId },
      {
        text,
        clientKey,
        sender: { kind: MESSAGE_SENDER.APP },
        ...(spoken
          ? { metadata: { author: MESSAGE_AUTHOR.DEVELOPER, channel: MESSAGE_CHANNEL.VOICE } }
          : undefined),
      },
      Effect.succeed(true),
    );

    return message(agent, text, sentLineId(clientKey), spoken);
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

/**
 * The next command the fake starts held as it starts, after its launch took
 * the runner lease and before any runner is recorded: `reached` once it is
 * held, and `release` to let it go on.
 */
const heldAtStart = (api: ReturnType<typeof runnerSandboxApi>) => {
  const started = Promise.withResolvers<void>();
  const held = Promise.withResolvers<void>();

  api.hooks.onStart = async () => {
    api.hooks.onStart = undefined;
    started.resolve();
    await held.promise;
  };

  return {
    reached: Effect.promise(() => started.promise),
    release: Effect.sync(() => held.resolve()),
  };
};

/** The developer's words of a message line: what follows the turn's own words, which lead every message (`turn-message.ts`). */
const developerContent = (line: InputLine | undefined) =>
  line?.type === INPUT_LINE.MESSAGE ? line.content.slice(1) : [];

/** The agent's newest turn, as its status reads it, and the word its failure is read as. */
const newestTurn = (agent: Agent) =>
  Effect.map(latestTurnsOfReached([agent.conversationId]), (turns) => {
    const turn = turns.get(agent.conversationId);

    return { status: turn?.status, failure: agentFailureOf(turn) };
  });

/** Why the agent's newest turn failed, as its record keeps it. */
const newestFailureDetail = (agent: Agent) =>
  Effect.map(
    latestTurnsOfReached([agent.conversationId]),
    (turns) => turns.get(agent.conversationId)?.failureDetail,
  );

afterEach(() => {
  vi.unstubAllEnvs();
});

/** An account on its Claude plan with one agent on a task of the Relay repository, and its sessions over the fake Vercel given. */
const repositoryAgent = (api: ReturnType<typeof runnerSandboxApi>) =>
  Effect.gen(function* () {
    const userId = `user-${randomUUID()}`;
    yield* Effect.flatMap(Database, (db) =>
      db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
    );
    yield* savePlan(userId);
    const task = yield* startTask(userId, { name: "Relay", repository: RELAY_FULL_NAME });
    yield* connectWorkspaceGitHub(task.workspaceId, RELAY_INSTALLATION);

    const started = yield* createAgent(userId, {
      taskId: task.id,
      idempotencyKey: "start-1",
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      descriptionSnapshot: "# Relay\n",
      prompt: null,
      repository: RELAY_FULL_NAME,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
    });

    const agent = Option.getOrThrow(started).agent;

    const github = githubReaching([RELAY_INSTALLATION], undefined, {}, (sent) =>
      new URL(sent.url).hostname === "vercel.com"
        ? api.respond(sent.url, {
            method: sent.method,
            headers: sent.headers,
            body: sent.body,
            ...(sent.signal !== undefined && { signal: sent.signal }),
          })
        : undefined,
    );

    // The SDK's calls of Vercel reach the same fake as the client's, through its own `fetch`.
    const http = Layer.provideMerge(vercelSandboxOver(api.respond), github.layer);

    const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
      Effect.provide(
        Layer.mergeAll(
          http,
          machineOver(http),
          Layer.succeed(HostedEnvironment, NO_KEYS),
          FIXTURE_IMAGE,
        ),
      ),
    );

    return { userId, agent, sessions };
  });

/** Whether a run in the sandbox was the clone, by the variable only the clone is handed. */
const isClone = (run: { readonly env: Readonly<Record<string, string>> }) =>
  Object.hasOwn(run.env, REPOSITORY_SANDBOX_CONTRACT.VARIABLE.URL);

/** A host's rule in a policy the fake took, as far as a swap reads it. */
interface SentRule {
  readonly match?: {
    readonly headers?: readonly {
      readonly key: { readonly exact: string };
      readonly value: { readonly exact: string };
    }[];
  };
  readonly transform?: readonly { readonly headers: Readonly<Record<string, string>> }[];
}

/** The swaps on Anthropic's API in the last policy sent to the sandbox session given: the header each matches, the value it matches at, and what it sets there. */
const anthropicSwaps = (api: ReturnType<typeof runnerSandboxApi>, session: string | undefined) => {
  // SAFETY: the fake keeps each network policy as the service sent it, whose rules are listed by host under `allow`.
  const sent = api.policies.filter((each) => each.session === session).at(-1)?.policy as
    | { readonly allow?: Readonly<Record<string, readonly SentRule[]>> }
    | undefined;

  return (sent?.allow?.["api.anthropic.com"] ?? []).flatMap((rule) =>
    (rule.match?.headers ?? []).map(({ key, value }) => ({
      header: key.exact,
      at: value.exact,
      sets: rule.transform?.[0]?.headers[key.exact],
    })),
  );
};

it.layer(SUITE)("a coding agent's sessions on Claude Code", (it) => {
  it.effect(
    "open starts the image's runner as the agent's own user, its bearer and the plan's placeholder in its environment and the plan's token at its firewall, and writes its config and first message to its stdin",
    () =>
      Effect.gen(function* () {
        vi.stubEnv("VERCEL_OIDC_TOKEN", fixtureToken());
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        const line = yield* writtenLine(agent, "Fix the invitations.");
        const { lineId } = line;
        assert.ok(lineId !== undefined);

        const opened = yield* deliveredOpen(sessions, line);

        assert.equal(opened.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        const [sandbox] = api.sandboxes;
        assert.ok(sandbox !== undefined);
        assert.equal(sandbox.image, IMAGE);
        assert.equal(sandbox.tags.sessionId, opened.sessionId);
        // The open claimed the conversation's record for the session it answered.
        assert.equal(
          yield* recordedRuntimeSession({ userId, conversationId: agent.conversationId }),
          opened.sessionId,
        );
        // The working folder an agent with no repository works in.
        assert.ok(
          api.runs.some((run) => run.args.join(" ").includes("mkdir -p /workspace/repository")),
        );

        // The sandbox made the agent's user as it opened, its home closed to every other user, and
        // root shared the checkout with it before the image's runner started as that user.
        assert.ok(api.runs.some((run) => run.args.join(" ") === "-m -s /bin/bash agent"));
        assert.ok(api.runs.some((run) => run.args.slice(-2).join(" ") === "700 /home/agent"));
        assert.ok(
          api.runs.some(
            (run) =>
              run.args[0] === "-n" && (run.args.at(-1) ?? "").includes("core.sharedRepository"),
          ),
        );
        // The launch uploaded the deploy's runner unit whole, and root installed every file of it
        // over the image's before the runner started, so no file of it is the disk's own.
        const uploaded = new Map(api.uploads.flatMap((upload) => [...upload]));

        const installed = readyingScript(api)
          .split("\n")
          .find((line) =>
            line.startsWith("install -o root -g root -m 0444 -t /opt/agent/agent-runner "),
          );

        for (const file of RUNNER_FILES) {
          const upload = `/tmp/agent-runner/${file.name}`;
          assert.equal(uploaded.get(upload), new TextDecoder().decode(file.contents));
          assert.ok(installed?.split(" ").includes(upload));
        }

        const [command] = api.commands;
        assert.ok(command !== undefined);
        assert.equal(command.user, "agent");
        assert.equal(command.command, "node");
        assert.deepEqual(command.args, ["/opt/agent/agent-runner/agent-runner.mjs"]);

        // The CLI reads a placeholder where the plan's token would stand, which the firewall swaps for the token on Anthropic's API.
        const placeholder = command.env[RUNNER_ENV.CLAUDE_TOKEN];
        assert.ok(
          placeholder !== undefined && placeholder.length > 20 && placeholder !== PLAN_TOKEN,
        );
        assert.deepEqual(anthropicSwaps(api, sandbox.currentSessionId), [
          { header: "authorization", at: `Bearer ${placeholder}`, sets: `Bearer ${PLAN_TOKEN}` },
        ]);
        // The runner holds a placeholder for its bearer too, which the firewall standing as it
        // started swaps on our host for the bearer whose digest the agent's row records.
        const bearerPlaceholder = command.env[RUNNER_ENV.BEARER];
        const bearer = launchBearer(api, command, SERVICE_HOST);
        assert.ok(bearerPlaceholder !== undefined && bearer !== undefined && bearer.length > 20);
        const routing = Option.getOrThrow(yield* readAgentRouting(userId, agent.id));
        assert.equal(routing.runnerTokenHash, runnerTokenDigest(bearer));
        // The fingerprint reads the token held at the firewall by its slot, never a placeholder, as warm runners
        // launched before were recorded: the first 32 hex characters of the SHA-256 of
        // {"env":[],"names":["linear"],"held":{"slot":"claude","credential":PLAN_TOKEN}}.
        const record = Option.getOrThrow(yield* readAgentRunnerRecord(userId, opened.sessionId));
        assert.equal(record.fingerprint, "780f5f77680c20a5ad5b4c255021deb7");

        const {
          config,
          lines: [first],
        } = yield* launchRead(command, readClaudeCodeConfig);

        assert.deepEqual(config, {
          harness: RUNNER_HARNESS.CLAUDE_CODE,
          cwd: "/workspace/repository",
          agentId: agent.id,
          executable:
            "/opt/agent/claude-agent-sdk/node_modules/@anthropic-ai/claude-agent-sdk-linux-x64/claude",
          model: "claude-opus-5-5",
          effort: "high",
          append: INSTRUCTIONS,
          firstSequence: 0,
          eventsUrl: `${EVENTS_URL}${FIRST_LAUNCH}`,
          picturesUrl: `${PICTURES_URL}${FIRST_LAUNCH}`,
          linesUrl: `${LINES_URL}${FIRST_LAUNCH}`,
          mcpUrl: MCP_URL,
          mcpToolTimeoutSeconds: 800,
          transcriptsUrl: `${TRANSCRIPTS_URL}${FIRST_LAUNCH}`,
          integrations: [LINEAR_SERVER],
          installedSkills: "/opt/agent/installed-skills",
          warm: true,
        });
        assert.ok(first?.type === INPUT_LINE.MESSAGE);
        assert.equal(first.uuid, lineId);
        assert.deepEqual(developerContent(first), [{ type: "text", text: "Fix the invitations." }]);

        // No secret in the runner's own argv, the config, a tag, or anything uploaded, and neither the plan's token nor the bearer in any command's environment.
        const visible = JSON.stringify([
          command.args,
          yield* launchLines(command),
          api.sandboxes,
          api.uploads.flatMap((upload) => [...upload.values()]),
        ]);

        for (const secret of [PLAN_TOKEN, placeholder, bearerPlaceholder, bearer]) {
          assert.equal(visible.includes(secret), false);
        }

        const environments = JSON.stringify(
          [api.commands, api.runs].flat().map((each) => each.env),
        );

        for (const secret of [PLAN_TOKEN, bearer])
          assert.equal(environments.includes(secret), false);
      }),
  );

  it.effect(
    "a local agent launches on its machine's own Claude Code login with nothing saved in Vespin, its CLI handed no credential of the account's",
    () =>
      Effect.gen(function* () {
        vi.stubEnv("VERCEL_OIDC_TOKEN", fixtureToken());
        const userId = `user-${randomUUID()}`;
        yield* Effect.flatMap(Database, (db) =>
          db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
        );
        const deviceId = randomUUID();
        yield* registerDevice(userId, { id: deviceId, name: "Studio", ...DEVICE_LAYOUT });
        const task = yield* startTask(userId, { name: "Teammate invitations" });

        const started = yield* createAgent(userId, {
          taskId: task.id,
          idempotencyKey: "start-key",
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          descriptionSnapshot: "# Teammate invitations\n",
          prompt: null,
          repository: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          payer: AGENT_PAYER.MAC_SIGN_IN,
          machine: AGENT_MACHINE.DEVICE,
          deviceId,
        });

        assert.ok(Option.isSome(started));
        const agent = started.value.agent;

        const onMac = runnerSandboxApi();

        const machines = agentMachinesLayer({
          run: () => assert.fail("a Mac's launch runs no sandbox checkout"),
        }).pipe(Layer.provide(onMac.layer));

        // Note that the machines are provided innermost, so the Mac's machine answers rather than the fake sandbox's.
        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(machines),
          Effect.provide(services(onMac)),
        );

        assert.equal(
          (yield* deliveredOpen(sessions, yield* writtenLine(agent, "Go."))).outcome,
          SESSION_SEND_OUTCOME.ACCEPTED,
        );
        const [launch] = yield* deviceAgentLinesWaiting(userId, deviceId);
        assert.ok(launch?.kind === DEVICE_AGENT_LINE_KIND.LAUNCH);

        const claimed = Option.getOrThrow(
          yield* claimedDeviceAgentLine(userId, deviceId, launch.id).pipe(
            Effect.provide(Layer.succeed(HostedEnvironment, NO_KEYS)),
          ),
        );

        assert.ok("secrets" in claimed);
        const { env } = Schema.decodeUnknownSync(deviceAgentLaunchSecretsSchema)(claimed.secrets);
        assert.equal(env[RUNNER_ENV.API_KEY], undefined);
        assert.equal(env[RUNNER_ENV.CLAUDE_TOKEN], undefined);
        assert.deepEqual(onMac.policies, []);
        // Its fingerprint reads no credential: the first 32 hex characters of the SHA-256 of
        // {"env":[],"names":["linear"]}, worked by hand.
        assert.equal(launch.payload.fingerprint, "bd55028e0351bd98a7a597177af52640");

        // A mode that asks is refused by name on a Mac whose runner reads no mode, rather than run with full access,
        // and queues no launch; once the Mac says its runner reads one, the launch is handed it.
        yield* updateAgentPermissionModeCommitted(userId, agent.id, AGENT_PERMISSION_MODE.ASK);

        const asked = () =>
          Effect.flatMap(
            sessionsFor(userId, { next: 0 }).pipe(
              Effect.provide(machines),
              Effect.provide(services(onMac)),
            ),
            (sessions) =>
              Effect.flatMap(writtenLine(agent, "Go on."), (line) => deliveredOpen(sessions, line)),
          );

        assert.deepEqual(yield* asked(), {
          outcome: SESSION_SEND_OUTCOME.FAILED,
          status: 422,
          runtimeRefusal: RUNTIME_REFUSAL.MODES_UNSUPPORTED,
        });

        const launchesWaiting = (yield* deviceAgentLinesWaiting(userId, deviceId)).filter(
          (line) => line.kind === DEVICE_AGENT_LINE_KIND.LAUNCH,
        );

        assert.deepEqual(launchesWaiting, []);
        yield* registerDevice(userId, {
          id: deviceId,
          name: "Studio",
          ...DEVICE_LAYOUT,
          capabilities: [DEVICE_CAPABILITY.PERMISSION_MODES],
        });
        assert.equal((yield* asked()).outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        const relaunch = (yield* deviceAgentLinesWaiting(userId, deviceId)).at(-1);
        assert.ok(relaunch?.kind === DEVICE_AGENT_LINE_KIND.LAUNCH && relaunch.id !== launch.id);

        const reclaimed = Option.getOrThrow(
          yield* claimedDeviceAgentLine(userId, deviceId, relaunch.id).pipe(
            Effect.provide(Layer.succeed(HostedEnvironment, NO_KEYS)),
          ),
        );

        assert.ok("secrets" in reclaimed);

        const [config] = Schema.decodeUnknownSync(deviceAgentLaunchSecretsSchema)(reclaimed.secrets)
          .stdin.trimEnd()
          .split("\n")
          .map((line: string): ClaudeCodeConfig => JSON.parse(line));

        assert.equal(config?.permissionMode, PERMISSION_MODE.ASK);
      }),
  );

  it.effect(
    "a local agent goes on on the account's Claude plan once its machine's own login is at its limit, handed the plan's token for that launch where its machine takes it",
    () =>
      Effect.gen(function* () {
        vi.stubEnv("VERCEL_OIDC_TOKEN", fixtureToken());
        const { userId } = yield* openAgent;
        const task = yield* startTask(userId, { name: "Teammate invitations" });
        const onMac = runnerSandboxApi();

        const machines = agentMachinesLayer({
          run: () => assert.fail("a Mac's launch runs no sandbox checkout"),
        }).pipe(Layer.provide(onMac.layer));

        // Each machine's login is at its limit for an hour; only a host that says its runner takes a credential handed is handed one.
        const launchedOn = (capabilities: readonly DeviceCapability[]) =>
          Effect.gen(function* () {
            const deviceId = randomUUID();
            const layout = { ...DEVICE_LAYOUT, capabilities: [...capabilities] };
            yield* registerDevice(userId, { id: deviceId, name: "Studio", ...layout });
            yield* recordDeviceLoginLimit(userId, deviceId, CONVERSATION_RUNTIME.CLAUDE_CODE, {
              resetsAt: new Date(Duration.toMillis(Duration.hours(1))),
              named: true,
            });

            const started = yield* createAgent(userId, {
              taskId: task.id,
              idempotencyKey: `start-${deviceId}`,
              model: "anthropic/claude-opus-5.5",
              effort: "high",
              descriptionSnapshot: "# Teammate invitations\n",
              prompt: null,
              repository: null,
              runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
              payer: AGENT_PAYER.MAC_SIGN_IN,
              machine: AGENT_MACHINE.DEVICE,
              deviceId,
            });

            assert.ok(Option.isSome(started));
            const { agent } = started.value;

            const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
              Effect.provide(machines),
              Effect.provide(services(onMac)),
            );

            const sent = yield* deliveredOpen(sessions, yield* writtenLine(agent, "Go."));
            assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
            const [launch] = yield* deviceAgentLinesWaiting(userId, deviceId);
            assert.ok(launch?.kind === DEVICE_AGENT_LINE_KIND.LAUNCH);

            const claimed = Option.getOrThrow(
              yield* claimedDeviceAgentLine(userId, deviceId, launch.id).pipe(
                Effect.provide(Layer.succeed(HostedEnvironment, NO_KEYS)),
              ),
            );

            assert.ok("secrets" in claimed);
            const routing = Option.getOrThrow(yield* readAgentRouting(userId, agent.id));

            const secrets = Schema.decodeUnknownSync(deviceAgentLaunchSecretsSchema)(
              claimed.secrets,
            );

            return { payer: routing.payer, token: secrets.env[RUNNER_ENV.CLAUDE_TOKEN] };
          });

        assert.deepEqual(yield* launchedOn([DEVICE_CAPABILITY.ACCOUNT_CREDENTIALS]), {
          payer: AGENT_PAYER.CLAUDE_SUBSCRIPTION,
          token: PLAN_TOKEN,
        });
        assert.deepEqual(yield* launchedOn([]), {
          payer: AGENT_PAYER.MAC_SIGN_IN,
          token: undefined,
        });
        assert.deepEqual(onMac.policies, []);
      }),
  );

  it.effect("a session of another agent takes nothing from this conversation's messages", () =>
    Effect.gen(function* () {
      vi.stubEnv("VERCEL_OIDC_TOKEN", fixtureToken());
      const api = runnerSandboxApi();
      const mine = yield* openAgent;
      const theirs = yield* openAgent;

      const theirSessions = yield* sessionsFor(theirs.userId, { next: 0 }).pipe(
        Effect.provide(services(api)),
      );

      const opened = yield* deliveredOpen(
        theirSessions,
        yield* writtenLine(theirs.agent, "Their work."),
      );

      assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);

      const mySessions = yield* sessionsFor(mine.userId, { next: 0 }).pipe(
        Effect.provide(services(api)),
      );

      const sent = yield* mySessions.send(opened.sessionId, message(mine.agent, "Not yours."));
      // A send queued behind another call's lease is told the same, and queues nothing.
      const now = new Date(yield* Clock.currentTimeMillis);
      const until = new Date(now.getTime() + Duration.toMillis(CODER.RUNNER_LEASE.HOLD));
      assert.equal(yield* claimAgentRunnerLease(mine.agent.id, randomUUID(), now, until), true);

      const queuedBehind = yield* mySessions.send(
        opened.sessionId,
        message(mine.agent, "Still not yours."),
      );

      const canceled = yield* mySessions.cancel(opened.sessionId, "turn_0");
      const reset = yield* mySessions.reset(opened.sessionId);

      assert.deepEqual(sent, { outcome: SESSION_SEND_OUTCOME.RETIRED });
      assert.deepEqual(queuedBehind, { outcome: SESSION_SEND_OUTCOME.RETIRED });
      assert.equal(canceled.outcome, SESSION_CANCEL_OUTCOME.NO_ACTIVE_TURN);
      assert.equal(reset.outcome, SESSION_RESET_OUTCOME.NO_ACTIVE_SESSION);
      assert.equal(api.sandboxes[0]?.deleted, false);
      assert.equal((yield* launchLines(api.commands[0])).length, 2);
    }),
  );

  it.effect(
    "a launch Vercel refused on a turn's delivery logs the call, its status, and Vercel's error, and no secret, and reads as the agent's failed turn",
    () =>
      Effect.gen(function* () {
        vi.stubEnv("VERCEL_OIDC_TOKEN", fixtureToken());
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;
        const logged: string[] = [];

        const logger = Logger.layer([
          Logger.make((options) => {
            logged.push([options.message].flat().map(String).join(" "));
          }),
        ]);

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(Layer.merge(services(api), logger)),
        );

        api.failStdin.remaining = 1;
        api.failStdin.status = 400;

        const opened = yield* sessions
          .open(yield* writtenLine(agent, "Fix the invitations."))
          .pipe(Effect.provide(logger));

        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);

        const handed = yield* sessions
          .deliverTurn(opened.sessionId, agent.conversationId)
          .pipe(Effect.provide(logger));

        assert.equal(handed, TURN_HANDOVER.FAILED);
        assert.ok(
          logged.includes(
            "A Claude Code launch failed on a turn's delivery: the sandbox's stdin was unavailable: Vercel answered 400: stdin_refused: the command's stdin was refused",
          ),
          logged.join("\n"),
        );
        const bearer = api.commands[0]?.env[RUNNER_ENV.BEARER];
        assert.ok(bearer !== undefined);
        const written = logged.join("\n");

        for (const secret of [PLAN_TOKEN, bearer, fixtureToken()]) {
          assert.equal(written.includes(secret), false);
        }

        assert.deepEqual(yield* newestTurn(agent), {
          status: TURN_STATUS.FAILED,
          failure: AGENT_FAILURE.SANDBOX,
        });
        assert.equal(
          yield* newestFailureDetail(agent),
          `${REPOSITORY_REFUSAL.SANDBOX_UNAVAILABLE} the sandbox's stdin was unavailable: Vercel answered 400: stdin_refused: the command's stdin was refused`,
        );
      }),
  );

  it.effect(
    "a repository agent's sandbox opens with the write token at its firewall, and never in a command",
    () =>
      Effect.gen(function* () {
        vi.stubEnv("VERCEL_OIDC_TOKEN", fixtureToken());
        const api = runnerSandboxApi();
        const { agent, sessions } = yield* repositoryAgent(api);
        const runsAtStart: number[] = [];
        api.hooks.onStart = async () => {
          runsAtStart.push(api.runs.length);
        };

        const opened = yield* deliveredOpen(sessions, yield* writtenLine(agent, "Push a branch."));

        assert.equal(opened.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        // The repository is cloned whole, in one fetch, before the runner starts, so no fetch runs
        // beside the agent's own git.
        const clone = api.runs.findIndex(isClone);
        assert.ok(clone >= 0 && clone < (runsAtStart[0] ?? -1));
        const writeHeader = `Basic ${Buffer.from(`x-access-token:${GITHUB_FIXTURE_INSTALLATION_TOKEN}`).toString("base64")}`;
        assert.ok(JSON.stringify(api.policies.at(-1)?.policy).includes(writeHeader));
        assert.equal(api.commands.length, 1);
        const visible = JSON.stringify([api.commands, api.runs, api.sandboxes]);
        assert.equal(visible.includes(GITHUB_FIXTURE_INSTALLATION_TOKEN), false);
        assert.equal(visible.includes(writeHeader), false);
      }),
  );

  it.effect(
    "a message sent under Ask while a warm launch on full access holds the lease is never handed to that launch, and goes to one that asks",
    () =>
      Effect.gen(function* () {
        vi.stubEnv("VERCEL_OIDC_TOKEN", fixtureToken());
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;
        const sequence = { next: 1 };
        const sessions = yield* sessionsFor(userId, sequence).pipe(Effect.provide(services(api)));

        const opened = yield* deliveredOpen(
          sessions,
          yield* writtenLine(agent, "Fix the invitations."),
        );

        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        yield* runnerTook(agent.id);
        // The sandbox stops idle with its runner, so the chat's warm call launches one with no
        // message, on full access, held as its command starts, before any runner is recorded.
        api.idleStop();
        sequence.next = 2;
        const warmStart = heldAtStart(api);

        const warming = yield* Effect.forkChild(
          sessions.warm(opened.sessionId, agent.conversationId),
        );

        yield* warmStart.reached;
        // The member asks for approvals, then sends while the warm launch still holds the lease.
        yield* updateAgentPermissionModeCommitted(userId, agent.id, AGENT_PERMISSION_MODE.ASK);

        const sent = yield* sessions.send(
          opened.sessionId,
          yield* writtenLine(agent, "Now the emails."),
        );

        assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        yield* warmStart.release;
        yield* Fiber.join(warming);
        const warm = api.commands[1];
        assert.ok(warm !== undefined);
        assert.equal(stdinRead(warm, readClaudeCodeConfig).config.permissionMode, undefined);
        assert.deepEqual((yield* sandboxLaunch(api, userId, warm)).texts, []);

        // The turn's delivery lets the warm runner go and hands the message to a launch that asks.
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        const asking = api.commands[2];
        assert.ok(asking !== undefined);

        assert.equal(
          stdinRead(asking, readClaudeCodeConfig).config.permissionMode,
          PERMISSION_MODE.ASK,
        );
        assert.deepEqual((yield* sandboxLaunch(api, userId, asking)).texts, ["Now the emails."]);
      }),
  );

  it.effect(
    "an agent's first launch, numbered as a line for any launch is, takes no message on full access once the agent asks, and its delivery comes again for a launch that asks",
    () =>
      Effect.gen(function* () {
        vi.stubEnv("VERCEL_OIDC_TOKEN", fixtureToken());
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;

        const sessions = yield* sessionsFor(userId, { next: ANY_LAUNCH }).pipe(
          Effect.provide(services(api)),
        );

        const opened = yield* sessions.open(yield* writtenLine(agent, "Fix the invitations."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        // The Start's delivery launches on full access, held as its command starts.
        const start = heldAtStart(api);

        const delivering = yield* Effect.forkChild(
          sessions.deliverTurn(opened.sessionId, agent.conversationId),
        );

        yield* start.reached;
        yield* updateAgentPermissionModeCommitted(userId, agent.id, AGENT_PERMISSION_MODE.ASK);

        const sent = yield* sessions.send(
          opened.sessionId,
          yield* writtenLine(agent, "Now the emails."),
        );

        assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        yield* start.release;
        const handover = yield* Fiber.join(delivering);
        const first = api.commands[0];
        assert.ok(first !== undefined);
        const { config } = stdinRead(first, readClaudeCodeConfig);
        assert.deepEqual([config.firstSequence, config.permissionMode], [ANY_LAUNCH, undefined]);
        assert.deepEqual((yield* sandboxLaunch(api, userId, first)).texts, []);
        // Its launch took nothing, so the delivery is not acknowledged, and comes again.
        assert.equal(handover, TURN_HANDOVER.AWAITED);
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        const asking = api.commands[1];
        assert.ok(asking !== undefined);

        assert.equal(
          stdinRead(asking, readClaudeCodeConfig).config.permissionMode,
          PERMISSION_MODE.ASK,
        );
        assert.deepEqual((yield* sandboxLaunch(api, userId, asking)).texts, [
          "Fix the invitations.",
          "Now the emails.",
        ]);
      }),
  );

  it.effect(
    "a message written for an idle runner on full access is never handed to it once the agent asks before it reads, and goes to a launch that asks",
    () =>
      Effect.gen(function* () {
        vi.stubEnv("VERCEL_OIDC_TOKEN", fixtureToken());
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;
        const sequence = { next: 1 };
        const sessions = yield* sessionsFor(userId, sequence).pipe(Effect.provide(services(api)));

        const opened = yield* deliveredOpen(
          sessions,
          yield* writtenLine(agent, "Fix the invitations."),
        );

        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        yield* runnerTook(agent.id);
        // Its turn ends, and its runner waits warm for the next.
        const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
        yield* settleRunnerLostTurns(writer, agent.conversationId, yield* Clock.currentTimeMillis);

        const sent = yield* sessions.send(
          opened.sessionId,
          yield* writtenLine(agent, "Now the emails."),
        );

        assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        // The member asks for approvals before the runner reads the message written for it.
        yield* updateAgentPermissionModeCommitted(userId, agent.id, AGENT_PERMISSION_MODE.ASK);
        const warm = api.commands[0];
        assert.ok(warm !== undefined);
        assert.deepEqual((yield* sandboxLaunch(api, userId, warm)).texts, []);
        sequence.next = 2;
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        const asking = api.commands[1];
        assert.ok(asking !== undefined);

        assert.equal(
          stdinRead(asking, readClaudeCodeConfig).config.permissionMode,
          PERMISSION_MODE.ASK,
        );
        assert.deepEqual((yield* sandboxLaunch(api, userId, asking)).texts, ["Now the emails."]);
      }),
  );

  it.effect(
    "a message whose delivery was acknowledged for a launch on full access goes to a launch that asks once the agent asks before its runner reads",
    () =>
      Effect.gen(function* () {
        vi.stubEnv("VERCEL_OIDC_TOKEN", fixtureToken());
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        const opened = yield* sessions.open(yield* writtenLine(agent, "Fix the invitations."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        const handed = yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        assert.equal(handed, TURN_HANDOVER.HANDED);
        // The member asks for approvals once the delivery was acknowledged, before the runner reads.
        const published: QueuedAgentTurn[] = [];

        const queue: TurnQueueService = {
          publish: (turn) => Effect.sync(() => void published.push(turn)),
        };

        yield* changedAgent(userId, agent, { permissionMode: AGENT_PERMISSION_MODE.ASK }).pipe(
          Effect.provideService(TurnQueue, queue),
        );

        const first = api.commands[0];
        assert.ok(first !== undefined);
        assert.deepEqual((yield* sandboxLaunch(api, userId, first)).texts, []);
        assert.deepEqual(
          published.map((turn) => turn.conversationId),
          [agent.conversationId],
        );

        // The delivery the change published lets the runner go and hands the message to a launch that asks.
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        const asking = api.commands[1];
        assert.ok(asking !== undefined);

        assert.equal(
          stdinRead(asking, readClaudeCodeConfig).config.permissionMode,
          PERMISSION_MODE.ASK,
        );
        assert.deepEqual((yield* sandboxLaunch(api, userId, asking)).texts, [
          "Fix the invitations.",
        ]);
      }),
  );
});
