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
  RUNNER_EVENT,
  RUNNER_HARNESS,
} from "@repo/agent-runner/protocol";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import { settleRunnerLostTurns } from "@repo/database/models/abandoned-turns";
import { agentBootOf } from "@repo/database/models/agent-boot-store";
import { claimAgentRunnerLease } from "@repo/database/models/agent-runner-lease";
import { readAgentRunnerRecord } from "@repo/database/models/agent-runner-record";
import {
  type Agent,
  createAgent,
  latestTurnsOfReached,
  readAgentRouting,
  recordAgentNativeSession,
  runnerLaunchOf,
  updateAgentChoice,
  updateAgentPermissionModeCommitted,
} from "@repo/database/models/agent-store";
import { appendSessionEntries } from "@repo/database/models/claude-session-entries";
import { deviceAgentLinesWaiting } from "@repo/database/models/device-agent-store";
import { registerDevice } from "@repo/database/models/device-store";
import { installSkill } from "@repo/database/models/installed-skill-store";
import { parseKeyRing, sealProviderKey } from "@repo/database/models/provider-key-seal";
import { saveProviderKey } from "@repo/database/models/provider-key-store";
import { recordedRuntimeSession } from "@repo/database/models/recorded-session";
import { runnerLinesPast } from "@repo/database/models/runner-line-store";
import { queuedTurnOf } from "@repo/database/models/turn-state";
import { workspaceDriveRepositories } from "@repo/database/models/workspace-drive-repositories";
import { storeWriter } from "@repo/database/models/writer";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { CONVERSATION_RUNTIME, MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { DEVICE_LAYOUT, getTestDB, startTask } from "@repo/database/testing";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { BOOT_PHASE } from "@repo/features/agent-boot";
import { AGENT_FAILURE, AGENT_KIND, AGENT_MACHINE, AGENT_PAYER } from "@repo/features/agent-wire";
import {
  DEVICE_AGENT_LINE_KIND,
  DEVICE_CAPABILITY,
  deviceAgentLaunchSecretsSchema,
} from "@repo/features/device-agent-wire";
import { INSTALLED_SKILL_SCOPE, INSTALLED_SKILL_SOURCE } from "@repo/features/installed-skill-wire";
import { PROVIDER_KEY_KIND, PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import { sessionKey } from "@repo/runtime/vocabulary";
import type { Sandbox } from "@repo/sandbox";
import { memorySandbox } from "@repo/sandbox/testing";
import { fixtureToken, vercelSandboxOver } from "@repo/sandbox/vercel/testing";
import { MESSAGE_CHANNEL, type WireRecord } from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import { eq } from "drizzle-orm";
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
import { type HttpClient, HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { afterEach, vi } from "vitest";
import {
  MESSAGE_AUTHOR,
  RUN_EVENT,
  RUN_TURN_ORIGIN,
  TURN_ORIGIN,
  TURN_STATUS,
  TURN_TRIGGER,
} from "../../core.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../../environment.js";
import {
  connectWorkspaceGitHub,
  GITHUB_APP_WITH_TOKENS,
  GITHUB_FIXTURE_INSTALLATION_TOKEN,
  githubReaching,
  type InstallationFixture,
  listingTokenOf,
  NO_GITHUB,
  type SentToGitHub,
} from "../../testing/github-app-fake.js";
import {
  type FakeSandbox,
  launchBearer,
  launchLines,
  launchRead,
  readClaudeCodeConfig,
  readInputLine,
  runnerSandboxApi,
  runnerTook,
} from "../../testing/runner-sandbox-fake.js";
import { AGENT_TAG, SESSION_TAG } from "../agent-sandbox-open.js";
import { claimedDeviceAgentLine } from "../device-agent.js";
import { AgentMachine, type AgentMachineService } from "../machine/agent-machine.js";
import { agentMachinesLayer } from "../machine/agent-machines.js";
import type { SandboxRunner } from "../machine/sandbox-checkout.js";
import { sandboxMachineLayer } from "../machine/sandbox-machine.js";
import { RUNNER_EVENTS_PATH, runnerEventsApp } from "../native-events/runner-events-app.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "../repository-sandbox-contract.js";
import { REPOSITORY_REFUSAL } from "../repository-shell.js";
import {
  RUNTIME_REFUSAL,
  SESSION_CANCEL_OUTCOME,
  SESSION_RESET_OUTCOME,
  SESSION_SEND_OUTCOME,
} from "../sessions/agent-sessions.js";
import { WORKSPACE_DRIVE, WorkspaceDriveFills, workspaceDriveName } from "../workspace-drive.js";
import { consumeWorkspaceDriveBuild, WorkspaceDriveBuilds } from "../workspace-drive-builds.js";
import { launchUrl, runnerTokenDigest } from "../workspace-mcp/bearer.js";
import { AgentImage } from "./agent-image.js";
import { managerFirstBootHeld } from "./boot.js";
import { CODER } from "./bounds.js";
import { claudeCodeSessions } from "./claude-code-sessions.js";
import { type RunnerSessionsOptions, runnerEnded, runnerIdled } from "./runner-sessions.js";
import { TURN_HANDOVER } from "./runtime-sessions.js";
import { agentFailureOf } from "./status.js";
import { CODER_TOOL_SET } from "./tool-set.js";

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

const CLI_SESSION = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

/** Where the Agent SDK keeps the CLI's session in the store: the checkout's project, the main transcript. */
const CLI_TRANSCRIPT = { projectKey: "-workspace-repository", sessionId: CLI_SESSION };

/** The CLI session's root, its first entry, which every later one descends from. */
const CLI_ROOT = { type: "user", uuid: "6b1f5d0c-3a51-4c56-9d0e-2f1c4b7a8e01", parentUuid: null };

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

/** A message written and sent, and where it was taken the turn it awaits delivered, as the agent-turns consumer hands it over (`turn-delivery.ts`). */
const sentAndDelivered = (
  sessions: Effect.Success<ReturnType<typeof sessionsFor>>,
  sessionId: string,
  agent: Agent,
  text: string,
) =>
  Effect.gen(function* () {
    const answer = yield* sessions.send(sessionId, yield* writtenLine(agent, text));

    if (answer.outcome === SESSION_SEND_OUTCOME.ACCEPTED) {
      yield* sessions.deliverTurn(sessionId, agent.conversationId);
    }

    return answer;
  });

/** The CLI's session as the events route records it from the runner's init, the store holding it from its root as the Agent SDK mirrors it. */
const recordHeldSession = (
  userId: string,
  agent: { readonly id: string; readonly conversationId: string },
) =>
  Effect.gen(function* () {
    assert.equal(yield* recordAgentNativeSession(userId, agent.id, CLI_SESSION), true);
    yield* appendSessionEntries(userId, agent.conversationId, CLI_TRANSCRIPT, [CLI_ROOT]);
  });

/** The developer's words of a message line: what follows the turn's own words, which lead every message (`turn-message.ts`). */
const developerContent = (line: InputLine | undefined) =>
  line?.type === INPUT_LINE.MESSAGE ? line.content.slice(1) : [];

/** What the launch reads past its config: its own lines, and the messages no earlier launch took, as its runner is handed them. */
const handedLines = (userId: string, command: Parameters<typeof launchLines>[0]) =>
  Effect.gen(function* () {
    const { config } = yield* launchRead(command, readClaudeCodeConfig);
    assert.ok(command?.agentId !== undefined);

    const read = yield* runnerLinesPast(userId, command.agentId, {
      launch: config.firstSequence,
      after: 0,
      limit: 50,
    });

    return read.map((line) => readInputLine(JSON.parse(line.text)));
  });

/** A turn of the agent's under way, as the events route queues and starts one, by the id a Stop names it by. */
const turnUnderWay = (userId: string, agent: Agent) =>
  Effect.gen(function* () {
    // The turn a line queued, as a Start's, is the one its runner starts; one is queued for it where none stands.
    const queued = yield* queuedTurnOf(agent.conversationId);
    const turnId = Option.getOrElse(queued, () => randomUUID());
    const target = { userId, conversationId: agent.conversationId };
    const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
    yield* writer.enqueueTurn(target, { turnId, runtimeTurnId: turnId, origin: TURN_ORIGIN.TYPED });
    yield* writer.consume(target, {
      kind: RUN_EVENT.TURN_STARTED,
      conversationId: sessionKey(agent.conversationId),
      turnId,
      sequence: 1,
      origin: RUN_TURN_ORIGIN.TYPED,
      trigger: TURN_TRIGGER.ASK,
      at: yield* Clock.currentTimeMillis,
    });

    return turnId;
  });

/**
 * The work run, the clock moved on by `step` a time at a time until the work
 * is done, at most `times` times, each after the event loop turned enough for
 * a wait the work armed to stand, and the work joined. Note that the clock
 * moves on until the work is done rather than a fixed count of times,
 * because a move made while the work is still reading the store, before it
 * armed its wait, moves nothing on.
 */

/** Settles once the predicate holds, the event loop turning until it does. */
const until = (holds: () => boolean) =>
  Effect.promise(async () => {
    while (!holds()) await new Promise<void>((settle) => setImmediate(settle));
  });

/**
 * A clock over the test's own that counts the waits of `step` begun and ended
 * on it, for sessions built on it, and the work run to its end on it, the
 * clock moved on by `step` each time the work waits one out, as a retry spaced
 * by it does. Note that a move waits on such a wait standing rather than on a
 * fixed drain, because a slow store would spend a drained move the work never
 * waited on, and a wait begun after the last move would stand forever.
 */
const spacedClock = (step: Duration.Duration) =>
  Effect.gen(function* () {
    const clock = yield* Clock.Clock;
    const waits = { begun: 0, ended: 0 };

    const watched: Clock.Clock = {
      currentTimeMillisUnsafe: () => clock.currentTimeMillisUnsafe(),
      currentTimeMillis: clock.currentTimeMillis,
      currentTimeNanosUnsafe: () => clock.currentTimeNanosUnsafe(),
      currentTimeNanos: clock.currentTimeNanos,
      monotonicTimeNanosUnsafe: () => clock.monotonicTimeNanosUnsafe(),
      monotonicTimeNanos: clock.monotonicTimeNanos,
      sleep: (duration) =>
        Duration.equals(duration, step)
          ? Effect.suspend(() => {
              waits.begun += 1;

              return Effect.ensuring(
                clock.sleep(duration),
                Effect.sync(() => {
                  waits.ended += 1;
                }),
              );
            })
          : clock.sleep(duration),
    };

    const waitedOut = <A, E>(work: Effect.Effect<A, E>) =>
      Effect.gen(function* () {
        const fiber = yield* Effect.forkChild(work);
        const done = () => fiber.pollUnsafe() !== undefined;

        for (;;) {
          yield* until(() => done() || waits.begun > waits.ended);

          if (done()) return yield* Fiber.join(fiber);
          const ended = waits.ended;
          yield* TestClock.adjust(step);
          yield* until(() => done() || waits.ended > ended);
        }
      });

    return { clock: watched, waitedOut };
  });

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

/** What a repository agent's sessions are composed with beside the fake Vercel: what a test does as each request reaches GitHub. */
interface RepositoryAgentSeams {
  /** What a test does as each request reaches GitHub, and the answer it gives in the fake's place, where it gives one. */
  readonly onGitHub?: (
    sent: SentToGitHub,
  ) => Response | undefined | void | Promise<Response | undefined | void>;
  /** The edge runner the machine's checkout runs on, where not this test's own. */
  readonly run?: SandboxRunner;
  /** Whether the agent is a Manager on no task and in no repository, in the same workspace, in place of the task's coder. */
  readonly manager?: boolean;
}

/** An account on its Claude plan with one agent on a task of the Relay repository, and its sessions over the fake Vercel given. */
const repositoryAgent = (
  api: ReturnType<typeof runnerSandboxApi>,
  installation: InstallationFixture = RELAY_INSTALLATION,
  seams: RepositoryAgentSeams = {},
) =>
  Effect.gen(function* () {
    const userId = `user-${randomUUID()}`;
    yield* Effect.flatMap(Database, (db) =>
      db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
    );
    yield* savePlan(userId);
    const task = yield* startTask(userId, { name: "Relay", repository: RELAY_FULL_NAME });
    yield* connectWorkspaceGitHub(task.workspaceId, installation);

    const started = yield* createAgent(
      userId,
      seams.manager === true
        ? {
            taskId: null,
            workspaceId: task.workspaceId,
            idempotencyKey: "start-1",
            model: "anthropic/claude-opus-5.5",
            effort: "high",
            descriptionSnapshot: null,
            prompt: null,
            repository: null,
            runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
            kind: AGENT_KIND.MANAGER,
          }
        : {
            taskId: task.id,
            idempotencyKey: "start-1",
            model: "anthropic/claude-opus-5.5",
            effort: "high",
            descriptionSnapshot: "# Relay\n",
            prompt: null,
            repository: RELAY_FULL_NAME,
            runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          },
    );

    const agent = Option.getOrThrow(started).agent;

    const github = githubReaching([installation], undefined, {}, async (sent) => {
      if (new URL(sent.url).hostname === "vercel.com") {
        return api.respond(sent.url, {
          method: sent.method,
          headers: sent.headers,
          body: sent.body,
          ...(sent.signal !== undefined && { signal: sent.signal }),
        });
      }

      return (await seams.onGitHub?.(sent)) ?? undefined;
    });

    // The SDK's calls of Vercel reach the same fake as the client's, through its own `fetch`.
    const http = Layer.provideMerge(vercelSandboxOver(api.respond), github.layer);

    const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
      Effect.provide(
        Layer.mergeAll(
          http,
          machineOver(http, seams.run),
          Layer.succeed(HostedEnvironment, NO_KEYS),
          FIXTURE_IMAGE,
        ),
      ),
    );

    return { userId, agent, sessions, http };
  });

/**
 * An installation of its own reaching the Relay repository, since the tests
 * share one store, in which an installation stays linked to the first
 * workspace that connected it.
 */
function ownInstallation(): InstallationFixture {
  return { ...RELAY_INSTALLATION, id: 1_000 + Math.floor(Math.random() * 1_000_000) };
}

/** Whether a run in the sandbox was the clone, by the variable only the clone is handed. */
const isClone = (run: { readonly env: Readonly<Record<string, string>> }) =>
  Object.hasOwn(run.env, REPOSITORY_SANDBOX_CONTRACT.VARIABLE.URL);

/** Whether a run in the sandbox claimed a workspace drive's folder as the checkout: handed a folder and the repository the checkout records. */
const isClaim = (run: { readonly env: Readonly<Record<string, string>> }) =>
  Object.hasOwn(run.env, REPOSITORY_SANDBOX_CONTRACT.VARIABLE.FOLDER) &&
  Object.hasOwn(run.env, REPOSITORY_SANDBOX_CONTRACT.VARIABLE.REPOSITORY);

/** The Relay repository's folder on its workspace's drive: `owner/name`, lower-cased. */
const RELAY_FOLDER = "acme/relay";

/** The agent's workspace's drive standing, as a fill that ended well leaves it, with no sandbox under its name. */
const filledWorkspaceDrive = (api: ReturnType<typeof runnerSandboxApi>, agent: Agent) => {
  const drive = {
    id: `drv_${randomUUID()}`,
    name: workspaceDriveName(agent.organizationId),
    deleted: false,
  };

  api.drives.push(drive);

  return drive;
};

/** The drive a sandbox mounts at the workspace, and the drive it was forked from, where it was. */
const mountedDrive = (api: ReturnType<typeof runnerSandboxApi>, sandbox: FakeSandbox | undefined) =>
  api.mountedAt(sandbox, WORKSPACE_DRIVE.MOUNT);

/** The agent's own sandbox still standing, by the agent's tag. */
const sandboxOfAgent = (api: ReturnType<typeof runnerSandboxApi>, agent: Agent) =>
  api.sandboxes.find((each) => !each.deleted && each.tags[AGENT_TAG] === agent.id);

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
    "a launch whose agent is deleted while its sandbox opens, as a workspace's delete takes it, starts no runner and throws the sandbox away",
    () =>
      Effect.gen(function* () {
        vi.stubEnv("VERCEL_OIDC_TOKEN", fixtureToken());
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;
        const db = yield* Database;
        const deleted = Effect.orDie(db.delete(agentTable).where(eq(agentTable.id, agent.id)));

        // The agent's row goes once its sandbox has opened, before the launch in it records its bearer.
        const deletedOnceOpened = Layer.effect(
          AgentMachine,
          Effect.gen(function* () {
            const machine = yield* AgentMachine;

            return {
              ...machine,
              open: (ask, use) =>
                machine.open(ask, (opened, beside) => Effect.andThen(deleted, use(opened, beside))),
            } satisfies AgentMachineService;
          }),
        ).pipe(Layer.provide(machineOver(api.layer)));

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(Layer.merge(services(api), deletedOnceOpened)),
        );

        yield* deliveredOpen(sessions, yield* writtenLine(agent, "Fix the invitations."));

        assert.equal(api.sandboxes.length, 1);
        assert.deepEqual(api.commands, []);
        assert.equal(api.sandboxes[0]?.deleted, true);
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

  it.effect("send writes a message line to the running runner, and cancel writes stop", () =>
    Effect.gen(function* () {
      vi.stubEnv("VERCEL_OIDC_TOKEN", fixtureToken());
      const api = runnerSandboxApi();
      const { userId, agent } = yield* openAgent;
      const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(Effect.provide(services(api)));

      const opened = yield* deliveredOpen(
        sessions,
        yield* writtenLine(agent, "Fix the invitations."),
      );

      assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
      const lineId = randomUUID();
      yield* updateAgentChoice(userId, agent.id, {
        model: "anthropic/claude-sonnet-5.5",
        effort: "low",
      });

      const sent = yield* sessions.send(
        opened.sessionId,
        message(agent, "Also the emails.", lineId),
      );

      const turnId = yield* turnUnderWay(userId, agent);
      const canceled = yield* sessions.cancel(opened.sessionId, turnId);

      assert.deepEqual(sent, {
        outcome: SESSION_SEND_OUTCOME.ACCEPTED,
        sessionId: opened.sessionId,
        deliveryId: lineId,
      });
      assert.equal(canceled.outcome, SESSION_CANCEL_OUTCOME.ACCEPTED);
      assert.equal(api.commands.length, 1);

      const [model, line, stop] = (yield* launchRead(
        api.commands[0],
        readClaudeCodeConfig,
      )).lines.slice(1);
      // The agent's model and effort as they stand, ahead of the message, so a change since the launch holds.

      assert.deepEqual(model, {
        type: INPUT_LINE.MODEL,
        model: "claude-sonnet-5-5",
        fast: false,
        effort: "low",
      });
      assert.ok(line?.type === INPUT_LINE.MESSAGE);
      assert.equal(line.uuid, lineId);
      assert.deepEqual(developerContent(line), [{ type: "text", text: "Also the emails." }]);
      // The stop names the launch running the turn, by its first event number.
      assert.deepEqual(stop, { type: INPUT_LINE.STOP, launch: 0 });
    }),
  );

  it.effect(
    "a message sent while a turn's-end stop is under way is never taken by the runner the stop ends, and its turn's delivery resumes the sandbox and launches a runner on it",
    () =>
      Effect.gen(function* () {
        vi.stubEnv("VERCEL_OIDC_TOKEN", fixtureToken());
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        const opened = yield* deliveredOpen(
          sessions,
          yield* writtenLine(agent, "Fix the invitations."),
        );

        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        const target = { userId, conversationId: agent.conversationId };
        const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
        yield* runnerTook(agent.id);
        yield* settleRunnerLostTurns(writer, agent.conversationId, yield* Clock.currentTimeMillis);
        const bearer = launchBearer(api, api.commands[0], SERVICE_HOST);
        assert.ok(bearer !== undefined);
        const launch = yield* runnerLaunchOf(agent.id);

        // The runner's events route over the test's store, which its ACCEPTED is posted to under its bearer.
        const web = HttpRouter.toWebHandler(
          runnerEventsApp({}).pipe(
            HttpRouter.provideRequest(
              Layer.mergeAll(
                memorySandbox().layer,
                Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
                Layer.succeed(Database, yield* Database),
                Layer.succeed(Clock.Clock, yield* Clock.Clock),
                NO_GITHUB,
              ),
            ),
          ),
          { disableLogger: true },
        );

        yield* Effect.addFinalizer(() => Effect.promise(() => web.dispose()));
        const context = yield* Effect.context<DatabaseServices>();

        // The next message lands as Vercel takes the stop, while the runner still runs, and the
        // runner, its read of its lines held open, takes it at once and posts its ACCEPTED.
        api.hooks.onStop = async () => {
          const line = await Effect.runPromiseWith(context)(writtenLine(agent, "Now the emails."));
          await Effect.runPromiseWith(context)(sessions.send(opened.sessionId, line));

          await web.handler(
            new Request(launchUrl(`https://${SERVICE_HOST}${RUNNER_EVENTS_PATH}`, launch), {
              method: "POST",
              headers: { "content-type": "application/json", authorization: `Bearer ${bearer}` },
              body: JSON.stringify({
                events: [
                  { sequence: 42, message: { type: RUNNER_EVENT.ACCEPTED, uuid: line.lineId } },
                ],
              }),
            }),
          );
        };

        const idled = yield* runnerIdled({
          target,
          sessionId: opened.sessionId,
          sequence: 41,
        }).pipe(Effect.provide(api.layer));

        assert.equal(idled, true);
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        assert.equal(sandboxOfAgent(api, agent)?.status, "running");
        assert.equal(api.commands.length, 2);
        assert.equal(api.commands[1]?.exitCode, null);

        assert.ok(
          JSON.stringify(yield* handedLines(userId, api.commands[1])).includes("Now the emails."),
        );
      }),
  );

  it.effect(
    "a message to an agent whose sandbox stopped answers once its line is queued, and its turn's delivery resumes the sandbox once the stop's snapshot is taken",
    () =>
      Effect.gen(function* () {
        vi.stubEnv("VERCEL_OIDC_TOKEN", fixtureToken());
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;
        const sequence = { next: 0 };
        // The resume is tried again a spacing apart while the stop's snapshot is taken.
        const spaced = yield* spacedClock(CODER.RESUME_WHILE_ENDING.SPACING);

        const sessions = yield* sessionsFor(userId, sequence).pipe(
          Effect.provide(services(api)),
          Effect.provideService(Clock.Clock, spaced.clock),
        );

        const opened = yield* deliveredOpen(
          sessions,
          yield* writtenLine(agent, "Fix the invitations."),
        );

        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        yield* recordHeldSession(userId, agent);
        sequence.next = 42;
        yield* runnerTook(agent.id);
        yield* runnerEnded({
          target: { userId, conversationId: agent.conversationId },
          sessionId: opened.sessionId,
          sequence: 41,
        }).pipe(Effect.provide(api.layer));
        api.idleStop();
        // The stop's snapshot is still being taken as the message arrives, past more than one try.
        api.snapshotting.remaining = 3;

        const sent = yield* sessions.send(
          opened.sessionId,
          yield* writtenLine(agent, "Now the emails."),
        );

        assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        assert.equal(api.sandboxes[0]?.status, "stopped");
        assert.equal(api.commands.length, 1);
        yield* spaced.waitedOut(sessions.deliverTurn(opened.sessionId, agent.conversationId));
        assert.equal(sandboxOfAgent(api, agent)?.status, "running");
        assert.equal(api.commands.length, 2);
        const { config } = yield* launchRead(api.commands[1], readClaudeCodeConfig);
        assert.equal(config.resume, CLI_SESSION);
        assert.deepEqual((yield* handedLines(userId, api.commands[1])).map(developerContent), [
          [{ type: "text", text: "Now the emails." }],
        ]);
      }),
  );

  // Note that an agent from before the store keeps no transcript there, so its session starts fresh.
  for (const stored of [true, false]) {
    it.effect(
      `a message after the stopped sandbox's snapshot expired deletes it and goes on in a fresh sandbox under the same name from the image, ${stored ? "resuming the CLI's session from the transcript the service keeps" : "starting the CLI's session fresh where the service keeps no transcript of it"}, and the installed skills written again`,
      () =>
        Effect.gen(function* () {
          vi.stubEnv("VERCEL_OIDC_TOKEN", fixtureToken());
          const api = runnerSandboxApi();
          const { userId, agent } = yield* openAgent;
          yield* installSkill(userId, {
            owner: { scope: INSTALLED_SKILL_SCOPE.PERSONAL },
            name: "incident-notes",
            description: "Write incident notes.",
            userInvocable: false,
            source: { type: INSTALLED_SKILL_SOURCE.TEXT },
            files: [{ path: "SKILL.md", bytes: new TextEncoder().encode("Write them.\n") }],
          });

          const skillUploads = () =>
            api.uploads.filter((upload) =>
              [...upload.keys()].some((path) => path.startsWith("/tmp/agent-installed-skills/")),
            ).length;

          const sequence = { next: 0 };
          const sessions = yield* sessionsFor(userId, sequence).pipe(Effect.provide(services(api)));

          const opened = yield* deliveredOpen(
            sessions,
            yield* writtenLine(agent, "Fix the invitations."),
          );

          assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);

          if (stored) yield* recordHeldSession(userId, agent);
          else assert.equal(yield* recordAgentNativeSession(userId, agent.id, CLI_SESSION), true);
          sequence.next = 42;
          yield* runnerTook(agent.id);
          yield* runnerEnded({
            target: { userId, conversationId: agent.conversationId },
            sessionId: opened.sessionId,
            sequence: 41,
          }).pipe(Effect.provide(api.layer));
          api.idleStop();
          const [expired] = api.sandboxes;
          assert.ok(expired !== undefined);
          expired.snapshotExpired = true;

          const sent = yield* sentAndDelivered(
            sessions,
            opened.sessionId,
            agent,
            "Now the emails.",
          );

          assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
          assert.equal(expired.deleted, true);
          const fresh = api.sandboxes[1];
          assert.ok(fresh !== undefined);
          assert.equal(fresh.status, "running");
          assert.equal(fresh.name, expired.name);
          assert.equal(fresh.tags[SESSION_TAG], opened.sessionId);
          assert.deepEqual([fresh.image, fresh.sourceSnapshotId], [expired.image, undefined]);
          const relaunch = api.commands[1];
          assert.equal(relaunch?.sandboxSessionId, fresh.currentSessionId);
          const { config } = yield* launchRead(relaunch, readClaudeCodeConfig);
          const [line] = yield* handedLines(userId, relaunch);
          assert.equal(config.resume, stored ? CLI_SESSION : undefined);
          assert.ok(line?.type === INPUT_LINE.MESSAGE);
          assert.deepEqual(developerContent(line), [{ type: "text", text: "Now the emails." }]);
          // The installed skills went with the expired disk, so the fresh sandbox is handed them again.
          assert.equal(skillUploads(), 2);
          // The session is found again by its tag, in the new sandbox alone.
          const found = yield* sessions.send(opened.sessionId, message(agent, "And the docs."));
          assert.equal(found.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
          assert.equal(api.sandboxes.length, 2);
        }),
    );
  }

  it.effect(
    "a warm runner whose Manager's instructions changed since its launch is ended and relaunched for the next message, which its new launch is handed",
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
        sequence.next = 2;
        // A member writes the instructions while the runner stands warm.
        const instructions = "Triage billing bugs first.";

        yield* (yield* Database)
          .update(agentTable)
          .set({ instructions })
          .where(eq(agentTable.id, agent.id));

        const sent = yield* sentAndDelivered(
          sessions,
          opened.sessionId,
          { ...agent, instructions },
          "Start on billing.",
        );

        assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        const [first, second] = api.commands;
        assert.ok(first !== undefined && second !== undefined);
        assert.notEqual(first.exitCode, null);
        assert.ok(JSON.stringify(yield* handedLines(userId, second)).includes("Start on billing."));
      }),
  );

  it.effect(
    "reset deletes the sandbox and retires the runner's bearer; a session gone answers retired",
    () =>
      Effect.gen(function* () {
        vi.stubEnv("VERCEL_OIDC_TOKEN", fixtureToken());
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        const opened = yield* deliveredOpen(
          sessions,
          yield* writtenLine(agent, "Fix the invitations."),
        );

        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        // The runner took its line, so nothing of the session waits on a launch once it is reset.
        yield* runnerTook(agent.id);

        const reset = yield* sessions.reset(opened.sessionId);

        assert.equal(reset.outcome, SESSION_RESET_OUTCOME.RESET);
        assert.equal(api.sandboxes[0]?.deleted, true);
        const routing = Option.getOrThrow(yield* readAgentRouting(userId, agent.id));
        assert.equal(routing.runnerTokenHash, null);
        assert.equal(
          (yield* sessions.reset(opened.sessionId)).outcome,
          SESSION_RESET_OUTCOME.NO_ACTIVE_SESSION,
        );
        assert.deepEqual(yield* sessions.send(opened.sessionId, message(agent, "Hello?")), {
          outcome: SESSION_SEND_OUTCOME.RETIRED,
        });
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
    "a Manager in no repository opens on its own fork of its workspace's drive, claims and clones nothing, and launches with the workspace's write token standing",
    () =>
      Effect.gen(function* () {
        vi.stubEnv("VERCEL_OIDC_TOKEN", fixtureToken());
        const api = runnerSandboxApi();
        const installation = ownInstallation();
        const mints: { repositories?: unknown; permissions?: { contents?: string } }[] = [];

        const { agent, sessions } = yield* repositoryAgent(api, installation, {
          manager: true,
          onGitHub: (sent) => {
            if (new URL(sent.url).pathname.endsWith("/access_tokens"))
              mints.push(JSON.parse(sent.body));
          },
        });

        const drive = filledWorkspaceDrive(api, agent);
        const opened = yield* deliveredOpen(sessions, yield* writtenLine(agent, "What's open?"));

        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        const own = sandboxOfAgent(api, agent);
        assert.equal(mountedDrive(api, own)?.forkedFrom, drive.name);
        const ownRuns = api.runs.filter((run) => run.session === own?.currentSessionId);
        assert.deepEqual([ownRuns.filter(isClone).length, ownRuns.filter(isClaim).length], [0, 0]);
        // The fake mints a token for a whole installation as it does a listing's.
        const writeHeader = `Basic ${Buffer.from(`x-access-token:${listingTokenOf(installation.id)}`).toString("base64")}`;
        const ownPolicies = api.policies.filter((each) => each.session === own?.currentSessionId);

        // SAFETY: the fake keeps each network policy as the service sent it, whose rules are listed by host under `allow`.
        const launched = ownPolicies.at(-1)?.policy as { readonly allow?: WireRecord } | undefined;

        assert.ok(
          JSON.stringify(launched?.allow?.["api.github.com"] ?? null).includes(writeHeader),
        );
        // That token was minted for the whole installation with the write a repository's carries.
        assert.ok(
          mints.some(
            (each) => each.repositories === undefined && each.permissions?.contents === "write",
          ),
        );
      }),
  );

  it.effect(
    "a Manager in no repository launches where GitHub refuses its workspace's token, and a renewal GitHub refuses writes nothing over what stands",
    () =>
      Effect.gen(function* () {
        vi.stubEnv("VERCEL_OIDC_TOKEN", fixtureToken());
        const api = runnerSandboxApi();

        const { agent, sessions } = yield* repositoryAgent(api, ownInstallation(), {
          manager: true,
          onGitHub: (sent) =>
            new URL(sent.url).pathname.endsWith("/access_tokens") &&
            JSON.parse(sent.body).repositories === undefined
              ? new Response(null, { status: 503 })
              : undefined,
        });

        const opened = yield* deliveredOpen(sessions, yield* writtenLine(agent, "What's open?"));

        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        assert.equal(api.commands.length, 1, "its runner started");
        const policiesBefore = api.policies.length;

        const sent = yield* sessions.send(opened.sessionId, message(agent, "And now?"));

        assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        assert.equal(api.policies.length, policiesBefore, "the refused renewal set nothing");
      }),
  );

  it.effect(
    "a Manager in no repository whose workspace's drive misses the workspace's repositories is held as its first words open it, and its build fills them and boots it on a fork of the drive",
    () =>
      Effect.gen(function* () {
        vi.stubEnv("VERCEL_OIDC_TOKEN", fixtureToken());
        const api = runnerSandboxApi();

        const { agent, sessions, http } = yield* repositoryAgent(api, ownInstallation(), {
          manager: true,
        });

        const published: string[] = [];

        const fills = Layer.succeed(WorkspaceDriveFills, {
          run: rootRunner,
          image: Effect.succeed(IMAGE),
        });

        const first = {
          userId: agent.userId,
          id: randomUUID(),
          sendKey: randomUUID(),
          text: "What's open?",
          line: { sender: { kind: MESSAGE_SENDER.APP } },
        };

        const held = yield* managerFirstBootHeld(sessions, agent, first).pipe(
          Effect.provide(
            Layer.mergeAll(
              http,
              fills,
              Layer.succeed(WorkspaceDriveBuilds, {
                publish: (built) => Effect.sync(() => void published.push(built.workspaceId)),
              }),
            ),
          ),
        );

        assert.equal(held, true);
        assert.deepEqual(published, [agent.organizationId]);
        assert.equal(Option.getOrThrow(yield* agentBootOf(agent.id)).phase, BOOT_PHASE.BUILDING);
        // The build lands later than the hold, so the session its boot claims is newer than the hold's.
        yield* TestClock.adjust(Duration.seconds(30));

        const answer = yield* consumeWorkspaceDriveBuild(agent.organizationId, () =>
          Effect.succeed(sessions),
        ).pipe(Effect.provide(Layer.mergeAll(http, fills)));

        assert.deepEqual(answer, { acknowledged: true });
        assert.deepEqual(yield* workspaceDriveRepositories(agent.organizationId), [RELAY_FOLDER]);
        assert.equal(
          mountedDrive(api, sandboxOfAgent(api, agent))?.forkedFrom,
          workspaceDriveName(agent.organizationId),
        );
        assert.notEqual(Option.getOrThrow(yield* agentBootOf(agent.id)).phase, BOOT_PHASE.BUILDING);
        // The words the hold queued with its boot went to the runner the build booted.
        assert.ok(JSON.stringify(yield* launchLines(api.commands[0])).includes("What's open?"));
      }),
  );
});
