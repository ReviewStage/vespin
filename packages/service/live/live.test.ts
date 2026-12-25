// @ts-nocheck
import { readFileSync, writeSync } from "node:fs";
import { Cause } from "effect";
import { cloudSandboxEntries } from "@repo/sandbox/provider";
import { setWorkspaceSandboxVcpus } from "@repo/database/models/workspace-sandbox-size-store";
import { SANDBOX_UNEXTENDED_CAP } from "../src/agents/sandbox-lifetime.js";
import assert from "node:assert/strict";
import { createHash, randomInt, randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { AGENT_USER, RUNNER_UNIT } from "@repo/agent-runner/pins";
import {
  type ClaudeCodeConfig,
  GATEWAY_ENV,
  INPUT_LINE,
  type InputLine,
  PERMISSION_MODE,
  RUNNER_END,
  RUNNER_ENV,
  RUNNER_EVENT,
  RUNNER_GATEWAY,
  RUNNER_HARNESS,
} from "@repo/agent-runner/protocol";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import { settleRunnerLostTurns } from "@repo/database/models/abandoned-turns";
import {
  claimAgentRunnerLease,
  releaseAgentRunnerLease,
} from "@repo/database/models/agent-runner-lease";
import { readAgentRunnerRecord } from "@repo/database/models/agent-runner-record";
import { pausedAgentSandboxesUnused } from "@repo/database/models/agent-sandboxes";
import {
  sessionSandboxOf,
  sessionSnapshotTakingOf,
} from "@repo/database/models/agent-session-sandboxes";
import {
  type Agent,
  createAgent,
  latestTurnsOfReached,
  readAgent,
  readAgentRouting,
  runnerLaunchOf,
  updateAgentPermissionModeCommitted,
} from "@repo/database/models/agent-store";
import { deviceAgentLinesWaiting } from "@repo/database/models/device-agent-store";
import { recordDeviceLoginLimit } from "@repo/database/models/device-login-limit-store";
import { beatDevice, registerDevice } from "@repo/database/models/device-store";
import { DISPATCH_CLAIM, takeDispatchClaim } from "@repo/database/models/dispatch-claim";
import { hostSandboxNamed } from "@repo/database/models/host-sandboxes";
import { recordHostVersion } from "@repo/database/models/host-store";
import { rememberMemory, WORKSPACE_MEMORIES } from "@repo/database/models/memory-store";
import { parseKeyRing, sealProviderKey } from "@repo/database/models/provider-key-seal";
import { saveProviderKey } from "@repo/database/models/provider-key-store";
import { recordedRuntimeSession } from "@repo/database/models/recorded-session";
import { ANY_LAUNCH } from "@repo/database/models/runner-line-store";
import { recordSandboxOwner } from "@repo/database/models/sandbox-owners";
import { turnsWaitingOnDevice } from "@repo/database/models/turn-state";
import { setInstallScript } from "@repo/database/models/workspace-sandbox-script-store";
import { recordWorkspaceSeed, workspaceSeedOf } from "@repo/database/models/workspace-seeds";
import { type QueuedAgentTurn, storeWriter } from "@repo/database/models/writer";
import { agentTable } from "@repo/database/schemas/agent";
import { AGENT_SANDBOX_BEAT_KIND, agentSandboxTable } from "@repo/database/schemas/agent-sandbox";
import { agentSessionSandboxTable } from "@repo/database/schemas/agent-session-sandbox";
import { attachmentBlobTombstone } from "@repo/database/schemas/attachment-blob-tombstone";
import { user } from "@repo/database/schemas/auth";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { runnerLine } from "@repo/database/schemas/runner-line";
import { conversations, messages, turns } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME, MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import {
  DEVICE_LAYOUT,
  getTestDB,
  joinManager,
  joinWorkspace,
  openAccount,
  openPrivateManager,
  openWorkspace,
  startTask,
  updateTask,
} from "@repo/database/testing";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import {
  AGENT_ARCHIVER,
  AGENT_FAILURE,
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_PAYER,
  type AgentKind,
  DEVICE_LEASE,
  MAC_PRESENCE,
} from "@repo/features/agent-wire";
import { CHECKOUT_IDENTITY_VARIABLE } from "@repo/features/checkout-identity";
import {
  DEVICE_AGENT_LINE_KIND,
  DEVICE_CAPABILITY,
  type DeviceCapability,
  deviceAgentLaunchSecretsSchema,
} from "@repo/features/device-agent-wire";
import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { PROVIDER_KEY_KIND, PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import { SANDBOX_REQUEST_KIND, SANDBOX_VM_STATE } from "@repo/features/sandbox-request-wire";
import { TASK_STATUS } from "@repo/features/task-wire";
import { TURN_DEADLINE } from "@repo/features/turn-deadline";
import {
  ImageNotReady,
  SANDBOX_LEASE_TTL,
  SANDBOX_STATUS,
  Sandbox,
  type SandboxCreate,
  type SandboxGetOrCreate,
  type SandboxPlacement,
  SandboxRegistry,
  type SandboxService,
  SandboxUnavailable,
  sandboxRegistry,
} from "@repo/sandbox";
import {
  MEMORY_CALL,
  MEMORY_PROVIDER,
  MEMORY_SNAPSHOT_STATUS,
  type MemorySnapshotStatus,
  memorySandbox,
  memorySandboxEntry,
  sandboxRegistryOver,
} from "@repo/sandbox/testing";
import { WORKING_STYLE_DEFAULT } from "@repo/settings";
import {
  MESSAGE_CHANNEL,
  SANDBOX_PROVIDER,
  type SandboxProviderKey,
  TURN_ORIGIN,
  type TurnOpenStatus,
} from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import { asc, eq, sql } from "drizzle-orm";
import {
  Clock,
  type Context,
  Deferred,
  Duration,
  Effect,
  ErrorReporter,
  Exit,
  Fiber,
  Layer,
  Logger,
  Option,
  Redacted,
  Result,
  Schema,
  Tracer,
} from "effect";
import type { HttpClient } from "effect/http";
import { SqlClient } from "effect/sql";
import { SqlError, UnknownError } from "effect/sql/SqlError";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { MESSAGE_AUTHOR, TURN_FAILURE, TURN_STATUS } from "../src/core.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../src/environment.js";
import { keptAfterResponse } from "../src/http/after-response.js";
import { SlackBot, slackBotOver } from "../src/slack/slack-bot.js";
import {
  BLOB_STORE_FAILURE,
  BLOB_STORE_OPERATION,
  BlobStore,
  BlobStoreFailure,
} from "../src/storage/blob-store.js";
import { homeWorkspaceIdOf } from "../src/testing/agent-credentials.js";
import { FIXTURE_BASE_SNAPSHOT, fixtureAgentImage } from "../src/testing/agent-image-fake.js";
import { memoryBlobStore } from "../src/testing/blob-store-fake.js";
import {
  connectWorkspaceGitHub,
  type FakeGitHub,
  GITHUB_APP_WITH_TOKENS,
  GITHUB_FIXTURE_INSTALLATION_TOKEN,
  githubReaching,
  type InstallationFixture,
} from "../src/testing/github-app-fake.js";
import {
  answeredUntilDone,
  fakeMac,
  macAnswered,
  macSeenNow,
  requestOf,
} from "../src/testing/host-mac-fake.js";
import { movedOntoHostVm } from "../src/testing/host-vm-agent.js";
import { noHostedEnvironment } from "../src/testing/hosted-environment.js";
import {
  eventsRoute,
  instructionsHolding,
  numbered,
  sandboxLaunch,
} from "../src/testing/runner-rig.js";
import {
  launchBearer,
  launchConfig,
  launchLines,
  launchRead,
  pulledInputLines,
  readClaudeCodeConfig,
  runnerSandboxApi,
  runnerTook,
} from "../src/testing/runner-sandbox-fake.js";
import { sandboxesMovedTo } from "../src/workspace-sandbox-size/workspace-sandbox-size.js";
import { changedAgent, doneTaskArchive } from "../src/agents/agent-change.js";
import { AgentRepositoryCopies } from "../src/agents/agent-repository-copy.js";
import { openAgentSandbox, withRecordedSandbox } from "../src/agents/agent-sandbox-open.js";
import { STORED_FILE_OPTION } from "../src/agents/attached-files.js";
import { claimedDeviceAgentLine } from "../src/agents/device-agent.js";
import { agentMachinesLayer } from "../src/agents/machine/agent-machines.js";
import { hostSandboxOf, hostVmSandbox } from "../src/agents/machine/host-sandbox.js";
import type { SandboxRunner } from "../src/agents/machine/sandbox-checkout.js";
import { sandboxMachineLayer } from "../src/agents/machine/sandbox-machine.js";
import { removeManagerMemberAsked } from "../src/agents/manager-members.js";
import { REPOSITORY_REFUSAL } from "../src/agents/repository-shell.js";
import { homeOf } from "../src/agents/sandbox-home.js";
import { recordedSandboxBeat, touchAgentSandbox } from "../src/agents/sandbox-use.js";
import { releasedAtNextSweep, releaseUnusedSandboxes } from "../src/agents/session-sandboxes.js";
import {
  KEY_REFUSAL,
  MACHINE_UP,
  PLAN_REFUSAL,
  RUNTIME_REFUSAL,
  SESSION_CANCEL_OUTCOME,
  SESSION_RESET_OUTCOME,
  SESSION_SEND_OUTCOME,
} from "../src/agents/sessions/agent-sessions.js";
import {
  mintedSeedBuilderName,
  startedTurnDriveBuilt,
  WorkspaceDriveBuilds,
} from "../src/agents/workspace-drive.js";
import { DRIVE_BUILD_BOUNDS } from "../src/agents/workspace-drive-build-vocabulary.js";
import { runnerTokenDigest } from "../src/agents/workspace-mcp/bearer.js";
import { AgentImage } from "../src/agents/coder-host/agent-image.js";
import { CODER, HANDOVER_REFUSAL } from "../src/agents/coder-host/bounds.js";
import { hostWriteCarriedOn } from "../src/agents/coder-host/carry-on.js";
import { claudeCodeSessions } from "../src/agents/coder-host/claude-code-sessions.js";
import { reconciledBeforeWrite } from "../src/agents/coder-host/reconcile.js";
import {
  RUNNER_ENDED,
  type RunnerSessionsOptions,
  runnerEnded,
  runnerIdled,
  sandboxStoppedIfUnheld,
} from "../src/agents/coder-host/runner-sessions.js";
import { NativeAgentSessions, routedSessions, TURN_HANDOVER } from "../src/agents/coder-host/runtime-sessions.js";
import { putAwayIdleSandboxes, putAwayIdleSandboxesOfEachProvider } from "../src/agents/coder-host/sandbox-put-away.js";
import { settledTurnListener } from "../src/agents/coder-host/settled-turns.js";
import { agentFailureOf, HOST_VM_AWAY_DETAIL } from "../src/agents/coder-host/status.js";
import { CODER_TOOL_SET } from "../src/agents/coder-host/tool-set.js";
import {
  queuedTurnListener,
  TURN_SENT,
  TurnQueue,
  type TurnQueueService,
} from "../src/agents/coder-host/turn-delivery.js";
import { TURN_DELIVERY } from "../src/agents/coder-host/turn-delivery-bounds.js";
import { readNativeTurnHanded } from "../src/agents/coder-host/turn-message.js";

const SUITE = Layer.merge(getTestDB(), memorySandbox().layer);

const INSTALLATION_READ = /^\/app\/installations\/\d+$/;

const HOST_IMAGE = `ghcr.io/reviewstage/agent-image@sha256:${"ab".repeat(32)}`;

const RUNNER_FILES = [
  { name: RUNNER_UNIT.BUNDLE, contents: new TextEncoder().encode("setInterval(() => {}, 1000);") },
];

const EVENTS_URL = "https://app.test/api/agents/runner/events";
const LINES_URL = "https://app.test/api/agents/runner-lines";
const TRANSCRIPTS_URL = "https://app.test/api/agents/runner-transcripts";
const PICTURES_URL = "https://app.test/api/agents/runner-pictures";

const FIRST_LAUNCH = "?runnerLaunch=1";
const MCP_URL = "https://app.test/api/agents/mcp";

const LINEAR_SERVER = { name: "linear", url: `${MCP_URL}/integrations/linear` };
const INSTRUCTIONS = "You are a Vespin coding agent.";
const PLAN_TOKEN = "sk-ant-oat01-fixture-plan-token";
const RING = `1:${Buffer.alloc(32, 3).toString("base64")}`;
const RELAY = { owner: "Acme", name: "Relay", defaultBranch: "trunk" } as const;
const RELAY_FULL_NAME = `${RELAY.owner}/${RELAY.name}`;

function relayInstallation(): InstallationFixture {
  return { id: randomInt(100_000, 1_000_000_000), login: RELAY.owner, repositories: [RELAY] };
}

const NO_KEYS: HostedEnvironmentValues = {
  ...noHostedEnvironment,
  providerKeyEncryptionKeys: Redacted.make(RING),
};

const rootRunner: SandboxRunner = (effect) => Effect.runPromise(effect);

function machineOver<E, R>(
  http: Layer.Layer<HttpClient.HttpClient | Sandbox, E, R>,
  run = rootRunner,
) {
  return sandboxMachineLayer({ run }).pipe(Layer.provide(http));
}

function bootstrapScript(api: ReturnType<typeof runnerSandboxApi>): string {
  return (
    api.uploads
      .flatMap((upload) => [...upload])
      .findLast(([path]) => path.endsWith("/bootstrap.sh"))?.[1] ?? ""
  );
}

const RUNNER_INSTALLED = "install -o root -g root -m 0444 -t /opt/agent/agent-runner ";

const FIXTURE_IMAGE = Layer.succeed(AgentImage, fixtureAgentImage(RUNNER_FILES));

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

const savePlanSealedWith = (userId: string, sealedWith: string, token = PLAN_TOKEN) =>
  Effect.gen(function* () {
    const ring = parseKeyRing(Redacted.make(sealedWith));
    assert.ok(Result.isSuccess(ring));

    const owner = {
      userId,
      provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
      kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
    };

    return yield* saveProviderKey({
      userId,
      workspaceId: yield* homeWorkspaceIdOf(userId),
      provider: owner.provider,
      kind: owner.kind,
      sealed: sealProviderKey(ring.success, owner, Redacted.make(token)),
      hint: "sk-ant-oat…oken",
      fastAccess: null,
      now: new Date(0),
    });
  });

const savePlan = (userId: string) => savePlanSealedWith(userId, RING);

const openAgent = Effect.flatMap(openAgentWithoutPlan, (opened) =>
  Effect.map(savePlan(opened.userId), (plan) => ({ ...opened, plan })),
);

function sessionsFor(
  userId: string,
  sequence: { next: number },
  instructions: RunnerSessionsOptions["instructions"] = () =>
    Effect.succeed(instructionsHolding(INSTRUCTIONS)),
) {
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
    agyToolLists: () => Effect.succeed({}),
    instructions,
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

const developerContent = (line: InputLine | undefined) =>
  line?.type === INPUT_LINE.MESSAGE ? line.content.slice(1) : [];

const newestTurn = (agent: Agent) =>
  Effect.map(latestTurnsOfReached([agent.conversationId]), (turns) => {
    const turn = turns.get(agent.conversationId);

    return { status: turn?.status, failure: agentFailureOf(turn) };
  });

const newestFailureDetail = (agent: Agent) =>
  Effect.map(
    latestTurnsOfReached([agent.conversationId]),
    (turns) => turns.get(agent.conversationId)?.failureDetail,
  );

const recordingCreates = <E, R>(
  created: SandboxCreate[],
  sandboxes: Layer.Layer<Sandbox | SandboxRegistry, E, R>,
) => {
  const recorded = (inner: SandboxService): SandboxService => ({
    ...inner,
    getOrCreate: (ask: SandboxGetOrCreate) => {
      created.push(ask);

      return inner.getOrCreate(ask);
    },
  });

  return Layer.merge(
    Layer.effect(Sandbox, Effect.map(Sandbox, recorded)),
    Layer.effect(
      SandboxRegistry,
      Effect.map(SandboxRegistry, (registry) => ({
        ...registry,
        cloud: (provider: SandboxProviderKey) => Effect.map(registry.cloud(provider), recorded),
        open: (placement: SandboxPlacement) => Effect.map(registry.open(placement), recorded),
      })),
    ),
  ).pipe(Layer.provide(sandboxes));
};

const onHostSandboxes = (
  api: ReturnType<typeof runnerSandboxApi>,
  context: Context.Context<DatabaseServices>,
) => {
  const host = hostSandboxOf({
    context,
    keys: Redacted.make(RING),
    image: Effect.succeed(HOST_IMAGE),
  });

  return Layer.merge(
    api.sandboxLayer,
    Layer.effect(
      SandboxRegistry,
      Effect.map(Sandbox, (cloud) => sandboxRegistryOver(cloud, host)),
    ).pipe(Layer.provide(api.sandboxLayer)),
  );
};

const ON_A_HOST_VM = (deviceId: string) => ({
  machine: AGENT_MACHINE.DEVICE,
  deviceId,
  sandboxProvider: SANDBOX_PROVIDER.HOST,
});

const saveGatewayKey = (
  userId: string,
  gateway: { readonly url: string; readonly token: string },
  add: boolean,
) =>
  Effect.gen(function* () {
    const ring = parseKeyRing(Redacted.make(RING));
    assert.ok(Result.isSuccess(ring));

    const owner = {
      userId,
      provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
      kind: PROVIDER_KEY_KIND.API_KEY,
    };

    return yield* saveProviderKey({
      userId,
      workspaceId: yield* homeWorkspaceIdOf(userId),
      provider: owner.provider,
      kind: owner.kind,
      sealed: sealProviderKey(ring.success, owner, Redacted.make(gateway.token)),
      hint: "…oken",
      fastAccess: null,
      now: new Date(0),
      placement: { baseUrl: gateway.url, add },
    });
  });

const repositoryAgent = (
  api: ReturnType<typeof runnerSandboxApi>,
  installation = relayInstallation(),
  onHostVm = false,
  pays: (
    userId: string,
    deviceId: string,
  ) => Effect.Effect<unknown, unknown, DatabaseServices> = savePlan,
  builds: Layer.Layer<never> = Layer.empty,
  sandboxes: Layer.Layer<Sandbox | SandboxRegistry> = api.sandboxLayer,
  github: FakeGitHub = githubReaching([installation]),
) =>
  Effect.gen(function* () {
    const userId = `user-${randomUUID()}`;
    yield* Effect.flatMap(Database, (db) =>
      db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
    );
    const task = yield* startTask(userId, { name: "Relay", repository: RELAY_FULL_NAME });
    yield* connectWorkspaceGitHub(task.workspaceId, installation);
    const deviceId = randomUUID();

    if (onHostVm) {
      yield* registerDevice(userId, {
        id: deviceId,
        name: "Studio",
        ...DEVICE_LAYOUT,
        capabilities: [DEVICE_CAPABILITY.RUNS_VMS],
      });
    }

    yield* pays(userId, deviceId);

    const started = yield* createAgent(userId, {
      taskId: task.id,
      idempotencyKey: "start-1",
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      descriptionSnapshot: "# Relay\n",
      prompt: null,
      repository: RELAY_FULL_NAME,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      ...(onHostVm ? ON_A_HOST_VM(deviceId) : undefined),
    });

    const agent = Option.getOrThrow(started).agent;

    const created: SandboxCreate[] = [];
    const context = yield* Effect.context<DatabaseServices>();
    const placed = onHostVm ? onHostSandboxes(api, context) : sandboxes;
    const http = Layer.provideMerge(recordingCreates(created, placed), github.layer);
    const inTest = yield* Effect.context<never>();
    const placedInTest = Effect.provide(Layer.provide(placed, github.layer));

    const run: SandboxRunner = onHostVm
      ? (effect) => Effect.runPromiseWith(inTest)(placedInTest(effect))
      : rootRunner;

    const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
      Effect.provide(
        Layer.mergeAll(
          http,
          machineOver(http, run),
          Layer.succeed(HostedEnvironment, NO_KEYS),
          FIXTURE_IMAGE,
          builds,
        ),
      ),
    );

    const mac = fakeMac();
    const ring = Result.getOrThrow(parseKeyRing(Redacted.make(RING)));

    const answering = Effect.andThen(
      macSeenNow(deviceId),
      macAnswered(ring, userId, deviceId, mac),
    );

    const onHost = <A, E, R>(opening: Effect.Effect<A, E, R>) =>
      answeredUntilDone(placedInTest(opening), answering);

    return { userId, agent, sessions, created, mac, onHost, github: github.layer };
  });

const ON_LAN = { url: "http://192.168.1.20:8317", token: "lan-gateway-token" };

const ON_INTERNET = { url: "https://gateway.example.test", token: "public-gateway-token" };

const ON_LOOPBACK = { url: "http://127.0.0.1:8317", token: "loopback-gateway-token" };

const HOST_BEFORE_ITS_LOOPBACK = "0.23.0";

const HOST_REACHING_ITS_LOOPBACK = "0.24.0";

const gatewayLaunchedOnVm = (
  gateways: readonly (typeof ON_LAN)[],
  hostVersion = HOST_BEFORE_ITS_LOOPBACK,
  installation = relayInstallation(),
) =>
  Effect.gen(function* () {
    const api = runnerSandboxApi();

    const host = yield* repositoryAgent(api, installation, true, (userId, deviceId) =>
      Effect.andThen(
        recordHostVersion(deviceId, hostVersion),
        Effect.forEach(gateways, (gateway, at) => saveGatewayKey(userId, gateway, at > 0)),
      ),
    );

    const sent = yield* host.onHost(
      deliveredOpen(host.sessions, yield* writtenLine(host.agent, "Go.")),
    );

    if (sent.outcome === SESSION_SEND_OUTCOME.FAILED) return { refused: sent.keyRefusal };

    const runner = host.mac.seen
      .map(requestOf)
      .findLast((request) => request.kind === SANDBOX_REQUEST_KIND.START_COMMAND);

    assert.ok(runner?.kind === SANDBOX_REQUEST_KIND.START_COMMAND);

    return {
      handed: [
        runner.args.env[GATEWAY_ENV.ANTHROPIC_BASE_URL],
        runner.args.env[GATEWAY_ENV.ANTHROPIC_AUTH_TOKEN],
      ],
    };
  });

const settingUp = (command: { readonly command: string; readonly args: readonly string[] }) =>
  command.command === "bash" && (command.args.at(-1) ?? "").includes("vespin-setup");

const onTwoProviders = (
  fallback: ReturnType<typeof runnerSandboxApi>,
  placed: ReturnType<typeof runnerSandboxApi>,
  second: ReturnType<typeof memorySandboxEntry> = memorySandboxEntry(
    SANDBOX_PROVIDER.HOST,
    placed.memory,
    true,
  ),
) =>
  Layer.mergeAll(
    fallback.sandboxLayer,
    placed.layer,
    Layer.effect(
      SandboxRegistry,
      sandboxRegistry(
        [memorySandboxEntry(SANDBOX_PROVIDER.VERCEL, fallback.memory, true), second],
        { deploymentDefault: SANDBOX_PROVIDER.VERCEL, unextendedCap: Duration.hours(5) },
      ),
    ),
  );

const placedOn = (agentId: string, provider: SandboxProviderKey) =>
  Database.use((db) =>
    db.update(agentTable).set({ sandboxProvider: provider }).where(eq(agentTable.id, agentId)),
  );

const untouched = (api: ReturnType<typeof runnerSandboxApi>) => [
  api.sandboxes.length,
  api.commands.length,
  api.runs.length,
  api.uploads.length,
  api.memory.state.snapshots.length,
];

const idledAndReleased = (agent: { readonly id: string; readonly conversationId: string }) =>
  Effect.gen(function* () {
    yield* runnerTook(agent.id);
    const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
    yield* settleRunnerLostTurns(writer, agent.conversationId, yield* Clock.currentTimeMillis);
    const now = yield* Clock.currentTimeMillis;
    yield* releasedAtNextSweep(agent.id, now);

    return yield* releaseUnusedSandboxes(now);
  });

const SLOW_SNAPSHOT = Duration.seconds(45);

const registrySlowed = (slowed: (api: SandboxService) => SandboxService) =>
  Layer.effect(
    SandboxRegistry,
    Effect.map(SandboxRegistry, (registry) => ({
      ...registry,
      cloud: (provider: SandboxProviderKey) => Effect.map(registry.cloud(provider), slowed),
      open: (placement: SandboxPlacement) => Effect.map(registry.open(placement), slowed),
    })),
  );

const snapshotsSlowly = (reached: Deferred.Deferred<void>) =>
  registrySlowed((api) => ({
    ...api,
    snapshotStarted: (target, source) =>
      Deferred.succeed(reached, undefined).pipe(
        Effect.andThen(Effect.sleep(SLOW_SNAPSHOT)),
        Effect.andThen(api.snapshotStarted(target, source)),
      ),
  }));

const openTurnsEnded = (agent: Agent) =>
  Effect.gen(function* () {
    const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
    yield* settleRunnerLostTurns(writer, agent.conversationId, yield* Clock.currentTimeMillis);
  });

const openedIdleOn = (plan?: Parameters<typeof runnerSandboxApi>[0]) =>
  Effect.gen(function* () {
    const api = runnerSandboxApi(plan);
    const { userId, agent } = yield* openAgent;
    const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(Effect.provide(services(api)));

    const opened = yield* deliveredOpen(
      sessions,
      yield* writtenLine(agent, "Fix the invitations."),
    );

    assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
    yield* runnerTook(agent.id);
    yield* openTurnsEnded(agent);

    return { api, agent, sessionId: opened.sessionId };
  });

const openedIdle = openedIdleOn();

const idledAs = (kind: AgentKind, fromMember: boolean) =>
  Effect.gen(function* () {
    const api = runnerSandboxApi();
    const { userId, agent } = yield* openAgent;
    yield* Database.use((db) =>
      db.update(agentTable).set({ kind }).where(eq(agentTable.id, agent.id)),
    );
    const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(Effect.provide(services(api)));
    const sent = yield* writtenLine(agent, "Look over what changed today.");
    const opened = yield* deliveredOpen(sessions, sent);

    assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
    yield* runnerTook(agent.id);
    yield* openTurnsEnded(agent);
    const turn = (yield* latestTurnsOfReached([agent.conversationId])).get(agent.conversationId);
    assert.ok(turn !== undefined);

    const [line] = yield* Database.use((db) =>
      db
        .update(messages)
        .set({ turnId: turn.id })
        .where(eq(messages.conversationId, agent.conversationId))
        .returning({ id: messages.id }),
    );

    assert.ok(line !== undefined);

    if (fromMember) {
      const createdAt = new Date(yield* Clock.currentTimeMillis);
      yield* Database.use((db) =>
        db.insert(inboxMessage).values({
          agentId: agent.id,
          chatId: randomUUID(),
          author: INBOX_MESSAGE_AUTHOR.MEMBER,
          userId,
          authorName: "Test User",
          text: sent.message,
          clientKey: randomUUID(),
          turnId: turn.id,
          lineId: line.id,
          createdAt,
        }),
      );
    }

    const runner = api.commands.find((command) => command.command === "node");
    assert.ok(runner !== undefined);
    const { config } = yield* launchRead(runner, readClaudeCodeConfig);
    const target = { userId, conversationId: agent.conversationId };

    const idled = yield* runnerIdled({ target, sessionId: opened.sessionId, sequence: 1 }).pipe(
      Effect.provide(services(api)),
    );

    return { api, target, agent, sessionId: opened.sessionId, idled, warmForMs: config.warmForMs };
  });

const turnOpenBehindEnded = (agent: Agent, status: TurnOpenStatus) =>
  Effect.gen(function* () {
    const at = yield* Clock.currentTimeMillis;

    const turn = {
      userId: agent.userId,
      conversationId: agent.conversationId,
      origin: TURN_ORIGIN.TYPED,
    };

    yield* Database.use((db) =>
      db.insert(turns).values([
        {
          ...turn,
          status,
          queuedAt: new Date(at),
          leaseUntil: new Date(at + Duration.toMillis(Duration.hours(1))),
        },
        {
          ...turn,
          status: TURN_STATUS.FAILED,
          queuedAt: new Date(at + 1),
          settledAt: new Date(at + 1),
        },
      ]),
    );
  });

const PUT_AWAY_BY = {
  SWEEP: "the sweep",
  SWEEP_CLAIMED_FIRST: "a sweep that claimed it before the turn opened",
  LET_GO: "a let-go",
} as const;

const REFUSED_LEASE = "refused_runner_lease";

const claimsRefusedFor = (agentId: string) =>
  Effect.acquireRelease(
    Effect.flatMap(SqlClient.SqlClient, (sql) =>
      Effect.andThen(
        sql.unsafe(
          `create function ${REFUSED_LEASE}() returns trigger language plpgsql as $$ begin raise exception 'the store refused the claim'; end $$`,
        ),
        sql.unsafe(
          `create trigger ${REFUSED_LEASE} before insert on agent_runner_lease for each row when (new.agent_id = '${agentId}') execute function ${REFUSED_LEASE}()`,
        ),
      ),
    ),
    () =>
      Effect.flatMap(SqlClient.SqlClient, (sql) =>
        Effect.andThen(
          sql.unsafe(`drop trigger ${REFUSED_LEASE} on agent_runner_lease`),
          sql.unsafe(`drop function ${REFUSED_LEASE}()`),
        ),
      ).pipe(Effect.orDie),
  );

const isClone = (run: { readonly env: Readonly<Record<string, string>> }) =>
  Object.values(run.env).some((value) => value.startsWith("Authorization: Basic "));

const turnQueuedFor = (
  agent: Agent,
  sessions: Effect.Success<ReturnType<typeof sessionsFor>>,
  handOver: (
    line: Parameters<Effect.Success<ReturnType<typeof sessionsFor>>["open"]>[0],
  ) => Effect.Effect<boolean>,
) => {
  const text = "Fix the invitations.";
  const clientKey = randomUUID();

  const reached = Layer.succeed(NativeAgentSessions, {
    sessions: (_runtime, account) =>
      account === agent.userId ? Option.some(Effect.succeed(sessions)) : Option.none(),
  });

  return Effect.gen(function* () {
    const writer = yield* storeWriter({ tools: CODER_TOOL_SET });

    yield* Effect.exit(
      writer.writeAwaitingLine(
        { userId: agent.userId, conversationId: agent.conversationId },
        { text, clientKey, sender: { kind: MESSAGE_SENDER.APP } },
        handOver(message(agent, text, sentLineId(clientKey))),
      ),
    );

    for (let second = 0; second < 120; second += 1) {
      yield* TestClock.adjust(Duration.seconds(1));
      yield* newestTurn(agent);
    }
  }).pipe(Effect.provide(Layer.merge(queuedTurnListener, reached)));
};


const FOUND = "ls -A /home/agent/.config/gh /home/agent/.config/vespin 2>&1; find / /data -xdev -type f -print0 | xargs -0 -P 4 -n 400 grep -laF -f /dev/shm/needles 2>/dev/null | sort -u";
const BASE = "sn_agrkrvof57r3s5g4aaqaewngkq";
const T0 = Date.now();
const SCENARIO = process.env.LIVE_SCENARIO ?? "";
const say = (key: string, value: unknown) =>
  writeSync(1, `LIVE|${SCENARIO}|${((Date.now() - T0) / 1000).toFixed(1)}|${key}|${(typeof value === "string" ? value : JSON.stringify(value))?.replaceAll("\n", " // ")}\n`);
const script = (name: string) => readFileSync(new URL(`./${name}.sh`, import.meta.url), "utf8");
const beforeStart: { run: Effect.Effect<any, any, any> } = { run: Effect.void };
const mine = { machines: new Set<string>(), snapshots: new Set<string>() };

const guarded = (api: any): any => ({
  ...api,
  getOrCreate: (ask: any) =>
    api.getOrCreate(ask).pipe(Effect.tap((got: any) => Effect.sync(() => { if (got.created) { mine.machines.add(got.sandbox.name); say("machine-made", got.sandbox.name); } }))),
  create: (ask: any) => api.create(ask).pipe(Effect.tap((made: any) => Effect.sync(() => { mine.machines.add(made.name); say("machine-made", made.name); }))),
  snapshotStarted: (place: any, source: any) => {
    const at = Date.now();
    return Effect.suspend(() => beforeStart.run).pipe(Effect.andThen(api.snapshotStarted(place, source)), Effect.tap((taken: any) => Effect.sync(() => { mine.snapshots.add(taken.id); say("snapshot-started", { id: taken.id, callMs: Date.now() - at }); })));
  },
  delete: (name: string) => {
    if (!mine.machines.has(name)) throw new Error(`refused to delete ${name}`);
    say("machine-delete", name);
    return api.delete(name);
  },
  deleteSnapshot: (id: string) => {
    if (!mine.snapshots.has(id)) throw new Error(`refused to delete snapshot ${id}`);
    say("snapshot-delete", id);
    return api.deleteSnapshot(id);
  },
});


it.layer(getTestDB(), { timeout: "2 minutes", excludeTestServices: true })(`a real machine: ${SCENARIO}`, (it) => {
  it.effect(SCENARIO, () => Effect.gen(function* () {
    const entry = (yield* cloudSandboxEntries).find((each) => each.key === SANDBOX_PROVIDER.INSTABOX);
    say("key-present", entry !== undefined);
    assert.ok(entry !== undefined);
    const inner = yield* sandboxRegistry([entry], { deploymentDefault: SANDBOX_PROVIDER.INSTABOX, unextendedCap: SCENARIO === "archived" ? Duration.minutes(5) : SANDBOX_UNEXTENDED_CAP });
    const service = guarded(yield* inner.cloud(SANDBOX_PROVIDER.INSTABOX));
    const registry = { ...inner, cloud: () => Effect.succeed(service), open: () => Effect.succeed(service) } as any;
    const fake = runnerSandboxApi();
    const real = Layer.mergeAll(fake.layer, Layer.succeed(SandboxRegistry, registry), Layer.succeed(Sandbox, service)) as any;
    const image = Layer.succeed(AgentImage, { ...fixtureAgentImage(RUNNER_FILES), base: () => Effect.succeed({ snapshotId: BASE }), fromBase: () => (create: any) => create({ snapshotId: BASE }) } as any);
    const all = Layer.mergeAll(real, machineOver(real), GITHUB_APP_WITH_TOKENS.pipe(Layer.provide(real)), Layer.succeed(HostedEnvironment, NO_KEYS), image) as any;

    const cleaned = Effect.gen(function* () {
      const cloud = yield* inner.cloud(SANDBOX_PROVIDER.INSTABOX);
      for (const name of mine.machines) say("cleaned machine", { name, ok: Exit.isSuccess(yield* Effect.exit(cloud.delete(name))) });
      for (const id of mine.snapshots) say("cleaned snapshot", { id, ok: Exit.isSuccess(yield* Effect.exit(cloud.deleteSnapshot(id))) });
      say("cleaned", { machines: [...mine.machines], snapshots: [...mine.snapshots] });
    });

    const timed = <A, E, R>(key: string, effect: Effect.Effect<A, E, R>) => Effect.gen(function* () {
      const at = Date.now();
      const done = yield* Effect.exit(effect);
      say(`time ${key}`, { ms: Date.now() - at, ok: Exit.isSuccess(done) });
      return yield* done;
    });

    const exec = (name: string, user: "root" | "agent", text: string, args: readonly string[] = [], within = Duration.minutes(4)) => Effect.gen(function* () {
      const place = yield* service.resume(name);
      assert.ok(place !== undefined, `${name} is gone`);
      const ran = yield* service.run(place, { command: "sudo", args: ["-n", ...(user === "agent" ? ["-u", "agent", "-H"] : []), "bash", "-c", text, "live", ...args], within });
      return { exit: ran.exitCode, out: ran.stdout.trim(), err: ran.stderr.trim().slice(-600) };
    });

    const agentMade = (startedFrom?: any) => Effect.gen(function* () {
      const { userId, agent } = yield* openAgent;
      yield* placedOn(agent.id, SANDBOX_PROVIDER.INSTABOX);
      if (startedFrom !== undefined) yield* Database.use((db) => db.update(agentTable).set({ startedFrom }).where(eq(agentTable.id, agent.id)));
      const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(Effect.provide(all)) as any;
      const line = yield* writtenLine(agent, "Fix the invitations.");
      const opened = (yield* timed("first open", (deliveredOpen(sessions, line) as any).pipe(Effect.provide(all)))) as any;
      say("opened", opened.outcome);
      assert.equal(opened.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
      let sequence = 0;
      const { sessionId } = opened;
      const name = Effect.map(sessionSandboxOf(sessionId), (row) => Option.getOrThrow(row).instanceId);
      const row = Effect.map(sessionSandboxOf(sessionId), (each) => Option.map(each, (r) => ({ instance: r.instanceId, deleted: r.instanceDeletedAt !== null, snapshot: r.snapshotId })).pipe(Option.getOrUndefined));
      const taking = Effect.map(sessionSnapshotTakingOf(sessionId, { provider: SANDBOX_PROVIDER.INSTABOX, namespace: "" }), Option.isSome);
      const idled = Effect.gen(function* () {
        yield* runnerTook(agent.id);
        yield* openTurnsEnded(agent);
        sequence += 1;
        yield* (runnerIdled({ target: { userId, conversationId: agent.conversationId }, sessionId, sequence }) as any).pipe(Effect.provide(all));
        const got: any = yield* service.get(yield* name);
        say("after idle", got?.status ?? "gone");
      });
      const messaged = (key: string) => timed(`message to runner started: ${key}`, Effect.gen(function* () {
        const sent = (yield* sessions.send(sessionId, yield* writtenLine(agent, "Now the emails."))) as any;
        assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        yield* sessions.deliverTurn(sessionId, agent.conversationId);
      }).pipe(Effect.provide(all)) as any);
      const runners = (box: string) => Effect.map(exec(box, "root", "ps -eo user:12,stat,args | grep '[a]gent-runner.mjs' | grep -v sudo"), ({ out }) => out);
      return { userId, agent, sessionId, name, row, taking, idled, messaged, runners };
    });

    const swept = (offset: Duration.Duration) => Effect.gen(function* () {
      const after = keptAfterResponse();
      yield* Effect.andThen(putAwayIdleSandboxesOfEachProvider(Date.now() + Duration.toMillis(offset)), after.run).pipe(Effect.provide(Layer.merge(all, after.layer)) as any);
    });
    const DAY = Duration.hours(25);
    const NOW = Duration.zero;

    const settled = (at: any) => Effect.gen(function* () {
      const began = Date.now();
      while (yield* at.taking) {
        if (Date.now() - began > 20 * 60_000) throw new Error("the save never settled");
        yield* Effect.sleep("20 seconds");
        yield* swept(NOW);
      }
      say("settled", { waitedMs: Date.now() - began, row: yield* at.row });
    });
    const manifest = (box: string, key: string) => Effect.map(exec(box, "root", script("manifest")), (ran) => { for (const line of ran.out.split("\n")) say(`manifest ${key}`, line); if (ran.err) say(`manifest-err ${key}`, ran.err); return ran.out; });
    const compared = (a: string, b: string) => say("COMPARE", a === b && a.includes("tree ") ? "identical" : { differs: a.split("\n").filter((l) => !b.includes(l)) });

    const status = (id: string) => Effect.promise(async () => {
      const res = await fetch(`https://api.instabox.sh/v1/snapshots/${id}`, { headers: { "x-api-key": process.env.INSTABOX_API_KEY as string } });
      const body = (await res.json().catch(() => ({}))) as any;
      return `${res.status} ${res.ok ? body.status : (body.error?.code ?? body.code ?? "")}`;
    });
    const flow: Record<string, any> = {
      full: Effect.gen(function* () {
        const marker = `live-secret-${randomUUID()}`;
        const at = yield* agentMade();
        const box = yield* at.name;
        say("identity", (yield* service.run(yield* service.resume(box), { command: "bash", args: ["-c", "whoami; echo $HOME; ls -ld /tmp/shared; df -h /tmp / /data | tail -3"] })).stdout);
        say("runner", yield* at.runners(box));
        yield* at.idled;
        yield* at.messaged("paused, not saved (baseline)");
        const fixtures = yield* exec(box, "agent", script("fixtures"));
        say("fixtures", fixtures);
        assert.equal(fixtures.exit, 0);
        const home = (yield* service.run(yield* service.resume(box), { command: "bash", args: ["-c", "echo $HOME"] })).stdout.trim();
        yield* service.writeFiles(yield* service.resume(box), [{ path: "/dev/shm/marker", contents: new TextEncoder().encode(marker), mode: 0o600 }]);
        say("planted", yield* exec(box, "root", script("creds"), [home]));
        const talk = yield* exec(box, "agent", script("claude"), ["first", "Remember KEEP-WORD-ORCHID"]);
        say("conversation first", talk.out);
        const session = JSON.parse(talk.out.split("\n")[0] ?? "{}").session_id;
        const bearer = (yield* exec(box, "root", "tr '\\0' '\\n' < /proc/$(pgrep -u agent -f '^node .*agent-runner.mjs' | tail -1)/environ | grep '^APP_RUNNER_TOKEN=' | cut -d= -f2-")).out;
        say("bearer-read", bearer.length > 10);
        const secretEnv = (yield* exec(box, "root", "tr '\\0' '\\n' < /proc/$(pgrep -u agent -f '^node .*agent-runner.mjs' | tail -1)/environ | grep -E '^[A-Z_]*(TOKEN|KEY|SECRET|PASSWORD|AUTH)[A-Z_]*=.{12,}'")).out.split("\n").filter((l) => l.includes("="));
        say("secret variables of the runner", secretEnv.map((l) => l.split("=")[0]));
        const tempMark = `live-temp-${randomUUID()}`;
        yield* service.writeFiles(yield* service.resume(box), [{ path: "/dev/shm/temp-mark", contents: new TextEncoder().encode(`${tempMark}\n`), mode: 0o644 }]);
        yield* exec(box, "agent", "cat /dev/shm/temp-mark > /tmp/live-misc/marked");
        const before = yield* manifest(box, "before");
        compared(before, yield* manifest(box, "before-again"));
        yield* at.idled;
        yield* timed("save sweep (resume, pack, start snapshot)", swept(DAY));
        say("taking", yield* at.taking);
        yield* timed("sweep before the snapshot is ready", swept(NOW));
        say("machine while saving", ((yield* service.get(box)) as any)?.status ?? "gone");
        yield* settled(at);
        const saved = (yield* at.row)?.snapshot as string;
        assert.ok(saved);
        say("source after settle", ((yield* service.get(box)) as any)?.status ?? "gone");
        const raw = (yield* service.create({ label: `idle-save-raw-${randomUUID().slice(0, 8)}`, from: { snapshotId: saved }, tags: {}, vcpus: 4, env: {} })) as any;
        const needles = [...new Set([marker, PLAN_TOKEN, bearer, ...secretEnv.map((l) => l.slice(l.indexOf("=") + 1))])];
        yield* service.writeFiles(raw, [{ path: "/dev/shm/needles", contents: new TextEncoder().encode(`${needles.join("\n")}\n`), mode: 0o600 }]);
        say("needles", yield* exec(raw.name, "root", "wc -l < /dev/shm/needles"));
        const scan = yield* exec(raw.name, "root", script("scan"), [], Duration.minutes(6));
        for (const line of scan.out.split("\n")) say("scan", line);
        if (scan.err) say("scan-err", scan.err);
        say("raw disk of the snapshot", yield* exec(raw.name, "root", script("raw"), [], Duration.minutes(8)));
        yield* service.delete(raw.name);
        const fork = yield* agentMade({ agentId: at.agent.id, steps: 1, totalSteps: 1, snapshot: saved, snapshotProvider: SANDBOX_PROVIDER.INSTABOX });
        say("fork", yield* exec(yield* fork.name, "root", "ls -A /var/lib/vespin; ls -A /tmp | tr '\\n' ' '; echo; ls /tmp/live-wt 2>&1 | head -1; sha256sum /home/agent/outside/file.bin | cut -c1-16"));
        const forked = (yield* service.resume(yield* fork.name)) as any;
        yield* service.writeFiles(forked, [{ path: "/dev/shm/needles", contents: new TextEncoder().encode(`${tempMark}\n`), mode: 0o600 }]);
        say("raw disk of the fork, the saved agent's /tmp", yield* exec(yield* fork.name, "root", script("raw"), [], Duration.minutes(8)));
        say("fork runner", yield* fork.runners(yield* fork.name));
        yield* at.messaged("saved and deleted");
        const back = yield* at.name;
        say("restored on a new machine", back !== box);
        say("restored machine's deadline", ((yield* service.get(back)) as any)?.endsBy ?? "none");
        say("journal after", yield* exec(back, "root", "systemctl is-active systemd-journald; journalctl -n 1 --no-pager | wc -l"));
        compared(before, yield* manifest(back, "after"));
        say("archive after", yield* exec(back, "root", "ls -lA /var/lib/vespin; ls -ld /tmp/shared"));
        say("runner after", yield* at.runners(back));
        say("conversation resumed", (yield* exec(back, "agent", script("claude"), ["resume", "What was it?", session])).out);
        yield* (idledAndReleased(at.agent) as any).pipe(Effect.provide(all));
        say("release: machine", ((yield* service.get(back)) as any)?.status ?? "gone");
        say("release: row", (yield* at.row) ?? "forgotten");
        // a second agent saved, then released while its machine is already gone
        yield* at.messaged("after release").pipe(Effect.exit, Effect.map((e) => say("message after release ok", Exit.isSuccess(e))));
      }),
      midsave: Effect.gen(function* () {
        const at = yield* agentMade();
        const box = yield* at.name;
        yield* exec(box, "agent", script("fixtures"), ["x"]);
        const before = yield* manifest(box, "before");
        yield* at.idled;
        yield* swept(DAY);
        yield* swept(NOW);
        say("processes while saving", yield* exec(box, "root", "ps -eo user:12,stat,comm | awk '$1==\"agent\"' | sort | uniq -c"));
        yield* at.messaged("mid-save");
        say("same machine", (yield* at.name) === box);
        say("runner", yield* at.runners(box));
        compared(before, yield* manifest(box, "after message"));
        yield* exec(box, "agent", "echo later > ~/live/later.txt; echo later > /tmp/live-misc/later");
        for (let i = 0; i < 20; i += 1) { yield* Effect.sleep("25 seconds"); yield* swept(NOW); }
        say("after the snapshot was ready", { state: ((yield* service.get(box)) as any)?.status, taking: yield* at.taking, row: yield* at.row });
        say("later work", (yield* exec(box, "agent", "cat ~/live/later.txt /tmp/live-misc/later; ls -A /var/lib/vespin")).out);
        const released = [...mine.snapshots][0] as string;
        yield* at.idled;
        yield* service.deleteSnapshot(released);
        say("snapshot deleted while its source is paused", ((yield* service.get(box)) as any)?.status);
        yield* at.messaged("paused, its snapshot deleted");
        say("runner after its snapshot was deleted", yield* at.runners(box));
        yield* at.idled;
        yield* swept(DAY);
        yield* settled(at);
        say("saved, then released with its machine gone", yield* at.row);
        yield* (idledAndReleased(at.agent) as any).pipe(Effect.provide(all));
        say("release: row", (yield* at.row) ?? "forgotten");
      }),
      cancel: Effect.gen(function* () {
        const box = (yield* service.create({ label: `idle-save-cancel-${randomUUID().slice(0, 8)}`, from: { snapshotId: BASE }, tags: {}, vcpus: 4, env: {} })) as any;
        const taken = (key: string) => Effect.gen(function* () { const got = (yield* service.snapshotStarted(box, randomUUID())) as any; say(`${key} status after start`, yield* status(got.id)); return got.id as string; });
        const dropped = (key: string, id: string) => Effect.gen(function* () {
          const at = Date.now();
          const done = yield* Effect.exit(service.deleteSnapshot(id));
          say(`${key} delete while pending`, { ok: Exit.isSuccess(done), ms: Date.now() - at, why: Exit.isSuccess(done) ? "" : Cause.pretty(done.cause as any).slice(0, 300) });
          for (const wait of [0, 1, 3, 10]) { yield* Effect.sleep(`${wait} seconds`); say(`${key} status`, yield* status(id)); }
        });
        const first = yield* taken("first");
        yield* dropped("first", first);
        const second = yield* taken("second");
        yield* Effect.sleep("60 seconds");
        yield* dropped("second", second);
        const third = yield* taken("third");
        for (let i = 0; i < 24; i += 1) {
          yield* Effect.sleep("25 seconds");
          say("statuses", { first: yield* status(first), second: yield* status(second), third: yield* status(third) });
        }
        for (const [key, id] of [["first", first], ["second", second]] as const) {
          const made = yield* Effect.exit(service.create({ label: `idle-save-cancel-${randomUUID().slice(0, 8)}`, from: { snapshotId: id }, tags: {}, vcpus: 4, env: {} }) as any);
          say(`${key} create from it`, Exit.isSuccess(made) ? "made a machine" : Cause.pretty(made.cause as any).slice(0, 300));
        }
        say("source", ((yield* service.get(box.name)) as any)?.status ?? "gone");
      }),
      drop: Effect.gen(function* () {
        const made = (id: string) => service.create({ label: `idle-save-raw-${randomUUID().slice(0, 8)}`, from: { snapshotId: id }, tags: {}, vcpus: 4, env: {} }) as any;
        const mark = `made-up-${randomUUID()}`;
        const needle = (name: string) => exec(name, "root", "echo \"$1\" > /dev/shm/needles", [mark]);
        const box = (yield* made(BASE)) as any;
        say("filled", yield* exec(box.name, "root", "mkdir -p /var/lib/vespin; for i in $(seq 20); do echo \"$1\"; head -c 100000000 /dev/urandom; done > /var/lib/vespin/temp.tar; sync; ls -l /var/lib/vespin; df -h / | tail -1; lsblk -o NAME,TYPE,SIZE,DISC-MAX,MOUNTPOINTS; findmnt -no SOURCE,FSTYPE,OPTIONS -T /var/lib/vespin; cat /proc/swaps", [mark]));
        const id = ((yield* service.snapshotStarted(box, randomUUID())) as any).id as string;
        while (!(yield* status(id)).endsWith("ready")) yield* Effect.sleep("20 seconds");
        yield* Effect.forEach([
          ["rm", "rm -f -- \"$1\"*; sync"],
          ["shred", "shred -n 0 -z -u -- \"$1\""],
          ["trim", "rm -f -- \"$1\"*; sync; fstrim -v /"],
        ] as const, ([key, drop]) => Effect.gen(function* () {
          const each = (yield* made(id)) as any;
          say(`${key} dropped`, yield* exec(each.name, "root", `s=$(date +%s%3N); ${drop}; echo "exit $? ms $(( $(date +%s%3N) - s ))"; ls -A /var/lib/vespin`, ["/var/lib/vespin/temp.tar"]));
          yield* needle(each.name);
          say(`${key} raw`, yield* exec(each.name, "root", script("raw"), [], Duration.minutes(8)));
        }), { concurrency: 3, discard: true });
      }),
      kept: Effect.gen(function* () {
        const at = yield* agentMade();
        yield* exec(yield* at.name, "agent", "mkdir -p ~/.config/gh; echo not-a-real-token > ~/.config/gh/hosts.yml");
        yield* at.idled;
        yield* swept(DAY);
        yield* settled(at);
        const raw = (yield* service.create({ label: `idle-save-raw-${randomUUID().slice(0, 8)}`, from: { snapshotId: (yield* at.row)?.snapshot as string }, tags: {}, vcpus: 4, env: {} })) as any;
        yield* service.writeFiles(raw, [{ path: "/dev/shm/needles", contents: new TextEncoder().encode("not-a-real-token\n"), mode: 0o600 }]);
        say("the kept snapshot's credential files", yield* exec(raw.name, "root", FOUND));
        say("control: the same search with the value on its command line", yield* exec(raw.name, "root", "echo not-a-real-token > /dev/null; journalctl --sync; " + FOUND));
      }),
      midstart: Effect.gen(function* () {
        const at = yield* agentMade();
        const box = yield* at.name;
        yield* exec(box, "agent", script("fixtures"), ["x"]);
        const before = yield* manifest(box, "before");
        yield* at.idled;
        const opened = (key: string) => Effect.gen(function* () {
          const asked = Date.now();
          const open = (openAgentSandbox({ sessionId: at.sessionId, agentId: at.agent.id, tags: {}, vcpus: undefined, provider: undefined }) as any).pipe(Effect.provide(all));
          const got = (yield* open) as any;
          say(`${key}: open answered`, { ms: Date.now() - asked, created: got.created, same: got.sandbox.name === box });
          say(`${key}: snapshots when the seal is off`, yield* Effect.forEach([...mine.snapshots], status));
          say(`${key}: credential written`, yield* exec(box, "agent", "ls ~/.config/vespin/credentials-sealed 2>&1; mkdir -p ~/.config/gh; echo not-a-real-token > ~/.config/gh/hosts.yml; ps -eo user:12,stat | awk '$1==\"agent\"' | sort | uniq -c"));
        });
        const pausedAgain = Effect.gen(function* () { yield* swept(Duration.hours(1)); say("paused again", ((yield* service.get(box)) as any)?.status); });
        const first = yield* Effect.forkDetach(opened("open first"));
        yield* Effect.sleep("150 millis");
        yield* swept(DAY);
        yield* Fiber.join(first);
        say("open first: snapshots made", mine.snapshots.size);
        yield* pausedAgain;
        const packing = yield* Effect.forkDetach(swept(DAY));
        yield* Effect.sleep("1500 millis");
        say("while packing: snapshots made as the open is asked", mine.snapshots.size);
        yield* opened("while packing");
        yield* Fiber.join(packing);
        yield* pausedAgain;
        let opening: any;
        beforeStart.run = Effect.gen(function* () {
          opening = yield* Effect.forkDetach(opened("while starting"));
          yield* Effect.sleep("4 seconds");
          say("while starting: open answered before the snapshot started", opening.pollUnsafe() !== undefined);
        });
        yield* swept(DAY);
        beforeStart.run = Effect.void;
        if (opening === undefined) throw new Error("the save never reached its start");
        yield* Fiber.join(opening);
        yield* pausedAgain;
        yield* swept(DAY);
        yield* opened("just after the start");
        yield* pausedAgain;
        yield* swept(DAY);
        yield* Effect.sleep("90 seconds");
        yield* opened("a minute and a half after");
        compared(before, yield* manifest(box, "after the opens"));
        say("snapshots left", { made: mine.snapshots.size, statuses: yield* Effect.forEach([...mine.snapshots], status), taking: yield* at.taking });
        for (let i = 0; i < 16; i += 1) { yield* Effect.sleep("25 seconds"); yield* swept(NOW); }
        say("snapshots left once each would be ready", yield* Effect.forEach([...mine.snapshots], status));
        say("machine", { state: ((yield* service.get(box)) as any)?.status ?? "gone", row: yield* at.row });
        yield* at.messaged("after opens that took over saves");
        say("same machine", (yield* at.name) === box);
        yield* exec(box, "agent", "mkdir -p ~/.config/gh; echo not-a-real-token > ~/.config/gh/hosts.yml");
        yield* at.idled;
        yield* swept(DAY);
        yield* settled(at);
        const kept = (yield* at.row)?.snapshot as string;
        const raw = (yield* service.create({ label: `idle-save-raw-${randomUUID().slice(0, 8)}`, from: { snapshotId: kept }, tags: {}, vcpus: 4, env: {} })) as any;
        yield* service.writeFiles(raw, [{ path: "/dev/shm/needles", contents: new TextEncoder().encode("not-a-real-token\n"), mode: 0o600 }]);
        say("the kept snapshot's credential files", yield* exec(raw.name, "root", FOUND));
        say("control: the same search with the value on its command line", yield* exec(raw.name, "root", "echo not-a-real-token > /dev/null; journalctl --sync; " + FOUND));
      }),
      archived: Effect.gen(function* () {
        const about = (key: string, box: string) => Effect.gen(function* () { const got = (yield* service.get(box)) as any; say(key, got === undefined ? "gone" : { status: got.status, endsInMs: got.endsBy === undefined ? null : got.endsBy - Date.now() }); });
        const state = "uptime -s; date '+%F %T'; ls /tmp | grep -c live; findmnt -no FSTYPE /tmp";
        const at = yield* agentMade();
        const box = yield* at.name;
        yield* about("made", box);
        yield* exec(box, "agent", script("fixtures"), ["x"]);
        const before = yield* manifest(box, "before");
        say("state before", (yield* exec(box, "root", state)).out);
        yield* at.idled;
        yield* about("paused", box);
        const busy = yield* agentMade();
        const other = yield* busy.name;
        yield* exec(other, "agent", "echo kept > ~/kept; echo kept > /tmp/live-kept");
        yield* about("running one made", other);
        yield* Effect.sleep("7 minutes");
        yield* about("paused one past its deadline", box);
        yield* about("running one past its deadline", other);
        yield* timed("save sweep of an archived machine", swept(DAY));
        say("taking", yield* at.taking);
        yield* about("while saving", box);
        if (yield* at.taking) say("state while saving", (yield* exec(box, "root", state)).out);
        yield* settled(at);
        yield* about("source after settle", box);
        yield* at.messaged("saved after its deadline");
        const back = yield* at.name;
        say("restored on a new machine", back !== box);
        yield* about("restored", back);
        compared(before, yield* manifest(back, "after"));
        say("runner after", yield* at.runners(back));
        yield* busy.idled.pipe(Effect.exit, Effect.map((e) => say("running one idled ok", Exit.isSuccess(e))));
        yield* busy.messaged("running one past its deadline").pipe(Effect.exit, Effect.map((e) => say("running one messaged ok", Exit.isSuccess(e))));
        yield* about("running one after", yield* busy.name);
        say("running one kept", (yield* exec(yield* busy.name, "root", `cat /home/agent/kept /tmp/live-kept 2>&1; ${state}`)).out);
      }),
      smaller: Effect.gen(function* () {
        const at = yield* agentMade();
        const box = yield* at.name;
        yield* exec(box, "agent", script("fixtures"), ["x"]);
        say("filled", yield* exec(box, "agent", "head -c 1500000000 /dev/urandom > /tmp/live-misc/big; df -h /tmp | tail -1"));
        const before = yield* manifest(box, "before");
        yield* at.idled;
        yield* swept(DAY);
        yield* settled(at);
        const sized = (vcpus: 2 | 4) => setWorkspaceSandboxVcpus(at.agent.organizationId, vcpus, new Date());
        yield* sized(2);
        yield* at.messaged("on a smaller machine").pipe(Effect.exit, Effect.map((e) => say("smaller: message", Exit.isSuccess(e) ? "ok" : Cause.pretty(e.cause as any).slice(0, 400))));
        const small = [...mine.machines].at(-1) as string;
        const got = (yield* service.get(small)) as any;
        say("smaller: newest machine", got === undefined ? "gone" : { status: got.status, vcpus: got.vcpus });
        if (got !== undefined) say("smaller: tmp", yield* exec(small, "root", "nproc; df -h /tmp | tail -1"));
        say("smaller: row", yield* at.row);
        say("smaller: snapshot", yield* Effect.forEach([...mine.snapshots], status));
        const turns = (yield* Database.use((db) => db.execute("select status, error from turns order by created_at desc limit 1") as any).pipe(Effect.exit)) as any;
        say("smaller: turn", Exit.isSuccess(turns) ? JSON.stringify(turns.value).slice(0, 400) : "unread");
        yield* sized(4);
        yield* at.messaged("once the size is raised again").pipe(Effect.exit, Effect.map((e) => say("raised: message", Exit.isSuccess(e) ? "ok" : Cause.pretty(e.cause as any).slice(0, 400))));
        const back = yield* at.name;
        say("raised: restored on a new machine", back !== box);
        compared(before, yield* manifest(back, "after"));
      }),
      nodisk: Effect.gen(function* () {
        const at = yield* agentMade();
        const box = yield* at.name;
        yield* exec(box, "agent", script("fixtures"), ["x"]);
        yield* exec(box, "agent", "head -c 1800000000 /dev/urandom > /tmp/live-misc/gig");
        say("filled", yield* exec(box, "root", "a=$(df --output=avail -B1 / | tail -1); fallocate -l $((a-100000000)) /filler; df -h / /tmp | tail -2"));
        const before = yield* manifest(box, "before");
        yield* at.idled;
        yield* timed("save sweep that cannot pack", swept(DAY));
        say("snapshots", mine.snapshots.size);
        say("taking", yield* at.taking);
        yield* settled(at);
        say("machine", ((yield* service.get(box)) as any)?.status ?? "gone");
        yield* swept(DAY);
        say("tried again within the day", yield* at.taking);
        yield* at.messaged("after a save that failed");
        say("same machine", (yield* at.name) === box);
        compared(before, yield* manifest(box, "after"));
        say("disk after", yield* exec(box, "root", "df -h / | tail -1; ls -A /var/lib/vespin"));
        say("runner", yield* at.runners(box));
      }),
      fulltmp: Effect.gen(function* () {
        const at = yield* agentMade();
        const box = yield* at.name;
        yield* exec(box, "agent", script("fixtures"), ["x"]);
        say("docker", yield* exec(box, "root", "mkdir -p /data/live-vol; go() { docker run -d --name live -v /data/live-vol:/v busybox sh -c 'i=0; while :; do i=$((i+1)); echo $i > /v/n; sleep 1; done'; }; go > /dev/null 2>&1 || { docker rm -f live; systemctl stop docker.socket docker; pkill dockerd; sleep 3; go; } 2>&1 | tail -1; sleep 3; cat /data/live-vol/n"));
        say("filled", yield* exec(box, "agent", "a=$(df --output=avail -B1 /tmp | tail -1); head -c $((a-60000000)) /dev/urandom > /tmp/live-misc/fill; df -h /tmp | tail -1"));
        const before = yield* manifest(box, "before");
        yield* at.idled;
        yield* timed("save sweep (resume, pack, start snapshot)", swept(DAY));
        const count = "docker ps -a --format '{{.Names}} {{.Status}}'; cat /data/live-vol/n";
        say("container while saving", (yield* exec(box, "root", count)).out);
        yield* Effect.sleep("10 seconds");
        say("container while saving, 10 s on", (yield* exec(box, "root", count)).out);
        yield* settled(at);
        yield* at.messaged("saved and deleted, nearly full /tmp");
        const back = yield* at.name;
        say("restored on a new machine", back !== box);
        say("container after", (yield* exec(back, "root", count)).out);
        say("tmp after", (yield* exec(back, "root", "df -h /tmp | tail -1; ls -A /var/lib/vespin")).out);
        compared(before, yield* manifest(back, "after"));
      }),
    };
    yield* (flow[SCENARIO] as Effect.Effect<void>).pipe(
      Effect.onExit((exit) => Effect.sync(() => say("SCENARIO", Exit.isSuccess(exit) ? "done" : `failed ${Cause.pretty((exit as any).cause).slice(0, 1500)}`))),
      Effect.ensuring(cleaned),
    );
  }) as any, 40 * 60_000);
});
