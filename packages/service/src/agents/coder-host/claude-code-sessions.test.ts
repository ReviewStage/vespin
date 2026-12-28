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
import { memberDb } from "@repo/database/core/scoped-db";
import { settleRunnerLostTurns } from "@repo/database/models/abandoned-turns";
import { agentBootOf } from "@repo/database/models/agent-boot-store";
import {
  claimAgentRunnerLease,
  releaseAgentRunnerLease,
} from "@repo/database/models/agent-runner-lease";
import {
  forgetAgentRunnerRecord,
  readAgentRunnerRecord,
} from "@repo/database/models/agent-runner-record";
import {
  pausedAgentSandboxesUnused,
  recordAgentSandboxBooting,
} from "@repo/database/models/agent-sandboxes";
import {
  adoptedSessionSandbox,
  sessionSandboxOf,
  sessionSnapshotTakingOf,
} from "@repo/database/models/agent-session-sandboxes";
import {
  type Agent,
  createAgent,
  discardAgent,
  latestTurnOfReached,
  latestTurnsOfReached,
  readAgent,
  readAgentContext,
  readAgentRouting,
  recordAgentStep,
  runnerLaunchOf,
  updateAgentPermissionModeCommitted,
} from "@repo/database/models/agent-store";
import { deviceAgentLinesWaiting } from "@repo/database/models/device-agent-store";
import { recordDeviceLoginLimit } from "@repo/database/models/device-login-limit-store";
import { beatDevice, registerDevice } from "@repo/database/models/device-store";
import { DISPATCH_CLAIM, takeDispatchClaim } from "@repo/database/models/dispatch-claim";
import { DUE_CHECK_KIND, type DueCheck, DueCheckListener } from "@repo/database/models/due-checks";
import { hostSandboxNamed } from "@repo/database/models/host-sandboxes";
import { recordHostVersion } from "@repo/database/models/host-store";
import { rememberMemory, WORKSPACE_MEMORIES } from "@repo/database/models/memory-store";
import { parseKeyRing, sealProviderKey } from "@repo/database/models/provider-key-seal";
import { saveProviderKey } from "@repo/database/models/provider-key-store";
import {
  claimRuntimeSession,
  recordedRuntimeSession,
} from "@repo/database/models/recorded-session";
import { ANY_LAUNCH } from "@repo/database/models/runner-line-store";
import { recordSandboxOwner } from "@repo/database/models/sandbox-owners";
import { dueSandboxReleaseTombstones } from "@repo/database/models/sandbox-release-tombstones";
import { SESSION_CLAIM, withSessionClaim } from "@repo/database/models/session-claims";
import {
  holdQueuedTurns,
  holdTurn,
  releaseWaitedTurn,
  turnsWaitingOnDevice,
} from "@repo/database/models/turn-state";
import {
  setInstallScript,
  setRepositorySetup,
} from "@repo/database/models/workspace-sandbox-script-store";
import { recordWorkspaceSeed, workspaceSeedOf } from "@repo/database/models/workspace-seeds";
import { type QueuedAgentTurn, storeWriter } from "@repo/database/models/writer";
import { accountProviderKey } from "@repo/database/schemas/account-provider-key";
import { agentTable } from "@repo/database/schemas/agent";
import {
  AGENT_SANDBOX_BEAT_KIND,
  AGENT_SANDBOX_STATE,
  agentSandboxTable,
} from "@repo/database/schemas/agent-sandbox";
import { agentSessionSandboxTable } from "@repo/database/schemas/agent-session-sandbox";
import { attachmentBlobTombstone } from "@repo/database/schemas/attachment-blob-tombstone";
import { user } from "@repo/database/schemas/auth";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { runnerLine } from "@repo/database/schemas/runner-line";
import { conversations, messages, turns } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME, MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import {
  DEVICE_LAYOUT,
  deviceDb,
  getTestDB,
  joinManager,
  joinWorkspace,
  madeManagerInPlace,
  openAccount,
  openPrivateManager,
  openWorkspace,
  startTask,
  updateTask,
  WORKSPACE_ROLE,
  workspaceDb,
} from "@repo/database/testing";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { BOOT_FAILURE, BOOT_PHASE } from "@repo/features/agent-boot";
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
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
} from "@repo/features/provider-key-wire";
import { SANDBOX_REQUEST_KIND, SANDBOX_VM_STATE } from "@repo/features/sandbox-request-wire";
import { TASK_STATUS } from "@repo/features/task-wire";
import { TURN_DEADLINE } from "@repo/features/turn-deadline";
import { REPOSITORY_SCRIPT_KIND } from "@repo/features/workspace-sandbox-setup-wire";
import {
  ImageNotReady,
  SANDBOX_LEASE_TTL,
  SANDBOX_STATUS,
  Sandbox,
  type SandboxCreate,
  SandboxEnding,
  type SandboxGetOrCreate,
  type SandboxPlacement,
  SandboxRegistry,
  type SandboxService,
  SandboxUnavailable,
  SNAPSHOT_PROGRESS,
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
import { noNetwork } from "@repo/wire/testing";
import { and, asc, eq, isNotNull, sql } from "drizzle-orm";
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
import { MESSAGE_AUTHOR, TURN_FAILURE, TURN_STATUS } from "../../core.js";
import {
  DUE_CHECK_ACTED,
  DUE_CHECK_OUTCOME,
  DUE_CHECK_SETTLED,
  dueCheckMoved,
} from "../../due-checks/due-check-handler.js";
import { DUE_CHECK_HANDLERS } from "../../due-checks/due-check-handlers.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../../environment.js";
import { keptAfterResponse } from "../../http/after-response.js";
import { modelCatalogLayer } from "../../providers/model-catalog.js";
import { SlackBot, slackBotOver } from "../../slack/slack-bot.js";
import {
  BLOB_STORE_FAILURE,
  BLOB_STORE_OPERATION,
  BlobStore,
  BlobStoreFailure,
} from "../../storage/blob-store.js";
import { homeWorkspaceIdOf } from "../../testing/agent-credentials.js";
import { FIXTURE_BASE_SNAPSHOT, fixtureAgentImage } from "../../testing/agent-image-fake.js";
import { memoryBlobStore } from "../../testing/blob-store-fake.js";
import {
  connectWorkspaceGitHub,
  type FakeGitHub,
  GITHUB_APP_WITH_TOKENS,
  GITHUB_FIXTURE_INSTALLATION_TOKEN,
  githubReaching,
  type InstallationFixture,
} from "../../testing/github-app-fake.js";
import {
  answeredUntilDone,
  fakeMac,
  macAnswered,
  macSeenNow,
  requestOf,
} from "../../testing/host-mac-fake.js";
import { movedOntoHostVm } from "../../testing/host-vm-agent.js";
import { noHostedEnvironment } from "../../testing/hosted-environment.js";
import {
  eventsRoute,
  instructionsHolding,
  numbered,
  sandboxLaunch,
} from "../../testing/runner-rig.js";
import {
  launchBearer,
  launchConfig,
  launchLines,
  launchRead,
  pulledInputLines,
  readClaudeCodeConfig,
  runnerSandboxApi,
  runnerTook,
} from "../../testing/runner-sandbox-fake.js";
import {
  dueSandboxesChecked,
  sandboxChecksDue,
  sandboxChecksRun,
} from "../../testing/sandbox-due-checks.js";
import { sandboxesMovedTo } from "../../workspace-sandbox-size/workspace-sandbox-size.js";
import { changedAgent, doneTaskArchive } from "../agent-change.js";
import { AgentRepositoryCopies } from "../agent-repository-copy.js";
import { openAgentSandbox, withRecordedSandbox } from "../agent-sandbox-open.js";
import { resetAgentSandboxById } from "../agent-sandbox-reset.js";
import { STORED_FILE_OPTION } from "../attached-files.js";
import { claimedDeviceAgentLine } from "../device-agent.js";
import type { MachineLayout } from "../machine/agent-machine.js";
import { agentMachinesLayer } from "../machine/agent-machines.js";
import { hostSandboxOf, hostVmSandbox } from "../machine/host-sandbox.js";
import type { SandboxRunner } from "../machine/sandbox-checkout.js";
import { removeManagerMemberAsked } from "../manager-members.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "../repository-sandbox-contract.js";
import { REPOSITORY_REFUSAL } from "../repository-shell.js";
import { homeOf } from "../sandbox-home.js";
import { recordedSandboxBeat, touchAgentSandbox } from "../sandbox-use.js";
import { releasedAtNextSweep, releaseUnusedSandboxes } from "../session-sandboxes.js";
import {
  KEY_REFUSAL,
  MACHINE_UP,
  PLAN_REFUSAL,
  RUNTIME_REFUSAL,
  SESSION_CANCEL_OUTCOME,
  SESSION_RESET_OUTCOME,
  SESSION_SEND_OUTCOME,
  type SessionMessage,
} from "../sessions/agent-sessions.js";
import {
  mintedSeedBuilderName,
  startedTurnDriveBuilt,
  WorkspaceDriveBuilds,
} from "../workspace-drive.js";
import { DRIVE_BUILD_BOUNDS } from "../workspace-drive-build-vocabulary.js";
import { runnerTokenDigest } from "../workspace-mcp/bearer.js";
import { AgentImage } from "./agent-image.js";
import { startBoot } from "./boot.js";
import { CODER, HANDOVER_REFUSAL } from "./bounds.js";
import { hostWriteCarriedOn } from "./carry-on.js";
import { claudeCodeAdapter } from "./claude-code-sessions.js";
import { agentContextOf, STAGE_ORGANIZATION_ID } from "./context.js";
import { reconciledBeforeWrite } from "./reconcile.js";
import { FIRST_BOOT_ATTEMPT } from "./runner-failure.js";
import { holdingRunner } from "./runner-lease.js";
import {
  RUNNER_ENDED,
  type RunnerSessionsOptions,
  runnerEnded,
  runnerIdled,
  runnerSessions,
  sandboxStoppedIfUnheld,
} from "./runner-sessions.js";
import { NativeAgentSessions, routedSessions, TURN_HANDOVER } from "./runtime-sessions.js";
import { SANDBOX_DELETE_CHECK } from "./sandbox-put-away.js";
import { settledTurnListener } from "./settled-turns.js";
import { agentFailureOf, HOST_VM_AWAY_DETAIL } from "./status.js";
import { agentLineSender, type SteerLine, steerAgent } from "./steer.js";
import { CODER_TOOL_SET } from "./tool-set.js";
import { transcriptNewest } from "./transcript.js";
import {
  queuedTurnListener,
  TURN_PUBLISH,
  TURN_SENT,
  TurnQueue,
  type TurnQueueService,
} from "./turn-delivery.js";
import { TURN_DELIVERY } from "./turn-delivery-bounds.js";
import { readNativeTurnHanded } from "./turn-message.js";

const ONE_PIXEL_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const SUITE = Layer.merge(getTestDB(), memorySandbox().layer);

const INSTALLATION_READ = /^\/app\/installations\/\d+$/;

const HOST_IMAGE = `ghcr.io/reviewstage/agent-image@sha256:${"ab".repeat(32)}`;

const RUNNER_FILES = [
  { name: RUNNER_UNIT.BUNDLE, contents: new TextEncoder().encode("// the deploy's runner") },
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
  return agentMachinesLayer({ run }).pipe(Layer.provide(http));
}

function bootstrapScript(api: ReturnType<typeof runnerSandboxApi>): string {
  return (
    api.uploads
      .flatMap((upload) => [...upload])
      .findLast(([path]) => path.endsWith("/bootstrap.sh"))?.[1] ?? ""
  );
}

const RUNNER_INSTALLED = "install -o root -g root -m 0444 -t /opt/agent/agent-runner ";

const LAYOUT: MachineLayout = {
  cwd: "/workspace",
  checkoutPath: "/workspace",
  installedSkills: undefined,
  skillsUpload: undefined,
  attachments: "/tmp/attachments",
  sharedFiles: "/tmp/shared",
  claudeExecutable: undefined,
  codexExecutable: undefined,
  cursorSdk: undefined,
  agyExecutable: undefined,
  codexHome: undefined,
  linesRead: true,
  diskSessions: false,
  permissionModes: true,
  fetchesFiles: true,
};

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

function sessionsOptions(
  userId: string,
  sequence: { next: number },
  instructions: RunnerSessionsOptions["instructions"] = () =>
    Effect.succeed(instructionsHolding(INSTRUCTIONS)),
): RunnerSessionsOptions {
  return {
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
}

function sessionsFor(...asked: Parameters<typeof sessionsOptions>) {
  const options = sessionsOptions(...asked);

  return runnerSessions(claudeCodeAdapter(options), options);
}

const message = (agent: Agent, text: string, lineId?: string, spoken = false) => ({
  conversationId: agent.conversationId,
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

const limitReached = (userId: string, resetsAt: number) =>
  Database.use((db) =>
    db
      .update(accountProviderKey)
      .set({ status: PROVIDER_KEY_STATUS.LIMIT_REACHED, limitResetsAt: new Date(resetsAt) })
      .where(eq(accountProviderKey.userId, userId)),
  );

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
    yield* settleRunnerLostTurns(
      writer,
      agent.conversationId,
      yield* Clock.currentTimeMillis,
      TURN_FAILURE.MODEL,
    );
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
    yield* settleRunnerLostTurns(
      writer,
      agent.conversationId,
      yield* Clock.currentTimeMillis,
      TURN_FAILURE.MODEL,
    );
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

const hearingDueChecks = (armed: DueCheck[]) =>
  Effect.provideService(DueCheckListener, {
    heard: (check) => Effect.sync(() => void armed.push(check)),
  });

const idledAs = (kind: AgentKind, fromMember: boolean) =>
  Effect.gen(function* () {
    const api = runnerSandboxApi();
    const { userId, agent } = yield* openAgent;

    if (kind === AGENT_KIND.MANAGER) yield* madeManagerInPlace(agent.id);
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

it.layer(SUITE)("a coding agent's sessions on Claude Code", (it) => {
  const openedOnSeed = (gone: boolean) =>
    Effect.gen(function* () {
      const api = runnerSandboxApi();
      const { agent, sessions } = yield* repositoryAgent(api);
      const seed = `snap_seed_${randomUUID()}`;

      yield* recordWorkspaceSeed(agent.organizationId, {
        provider: MEMORY_PROVIDER,
        namespace: "",
        baseSnapshotId: FIXTURE_BASE_SNAPSHOT,
        snapshotId: seed,
        builtAt: new Date(yield* Clock.currentTimeMillis),
      });

      if (gone) api.goneSnapshots.add(seed);

      const opened = yield* deliveredOpen(sessions, yield* writtenLine(agent, "Push a branch."));

      assert.equal(opened.outcome, SESSION_SEND_OUTCOME.ACCEPTED);

      return {
        seed,
        from: api.sandboxes.find((each) => !each.deleted)?.sourceSnapshotId,
        kept: Option.map(
          yield* workspaceSeedOf(agent.organizationId, {
            provider: MEMORY_PROVIDER,
            namespace: "",
          }),
          (each) => each.snapshotId,
        ),
      };
    });

  it.effect("a new repository agent's sandbox is created from its workspace's seed", () =>
    Effect.gen(function* () {
      const { seed, from, kept } = yield* openedOnSeed(false);

      assert.equal(from, seed);
      assert.deepEqual(kept, Option.some(seed));
    }),
  );

  it.effect("a new repository agent on a gone seed opens from the base and forgets the seed", () =>
    Effect.gen(function* () {
      const { from, kept } = yield* openedOnSeed(true);

      assert.equal(from, FIXTURE_BASE_SNAPSHOT);
      assert.ok(Option.isNone(kept));
    }),
  );

  const SOURCE_MISSED_NOTE =
    "From Vespin: you were started from another agent's work, but the copy of its sandbox was gone when yours opened, so you start from a fresh checkout. Its uncommitted files and anything not pushed to its branch are not here. Check what its branch holds before you go on, and tell the member what is missing if your task needs it.";

  const forkedOn = (start: "gone" | "drive" | "standing") =>
    Effect.gen(function* () {
      const api = runnerSandboxApi();
      const { agent, sessions } = yield* repositoryAgent(api);
      const snapshot = `snap_source_${randomUUID()}`;

      yield* Database.use((db) =>
        db
          .update(agentTable)
          .set({
            startedFrom:
              start === "drive"
                ? sql`${JSON.stringify({ agentId: randomUUID(), steps: 1, totalSteps: 1, sandbox: "sbx_retired" })}::jsonb`
                : {
                    agentId: randomUUID(),
                    steps: 1,
                    totalSteps: 1,
                    snapshot,
                    snapshotProvider: MEMORY_PROVIDER,
                  },
          })
          .where(eq(agentTable.id, agent.id)),
      );

      if (start === "gone") api.goneSnapshots.add(snapshot);

      return { api, sessions, agent: Option.getOrThrow(yield* readAgent(agent.userId, agent.id)) };
    });

  const promptsOf = (agent: Agent) =>
    Effect.map(
      Database.use((db) =>
        db
          .select({ text: runnerLine.text })
          .from(runnerLine)
          .where(eq(runnerLine.agentId, agent.id)),
      ),
      (rows) => rows.map((row) => row.text),
    );

  const linesOf = (agent: Agent) =>
    Database.use((db) =>
      db
        .select({
          sender: messages.sender,
          parts: messages.parts,
          turnId: sql<string | null>`coalesce(${messages.turnId}, ${messages.awaitsTurnId})`,
        })
        .from(messages)
        .where(eq(messages.conversationId, agent.conversationId))
        .orderBy(asc(messages.seq)),
    );

  const saying =
    (text: string) =>
    (line: { readonly parts: readonly { readonly type: string; readonly text?: string }[] }) =>
      line.parts.some((part) => part.type === "text" && part.text === text);

  it.effect.each([
    { name: "whose source snapshot is gone", start: "gone", noted: true },
    { name: "whose start names a retired drive", start: "drive", noted: true },
    { name: "whose source snapshot stands", start: "standing", noted: false },
  ] as const)(
    "a fork $name, booted before its opening request, is told in that request's prompt, once, whether its source's work is missing",
    (row) =>
      Effect.gen(function* () {
        const { sessions, agent } = yield* forkedOn(row.start);

        const boot = yield* sessions.boot(agent.conversationId, FIRST_BOOT_ATTEMPT);
        assert.ok(boot.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        assert.equal(yield* boot.up, MACHINE_UP.READY);

        const opening = yield* writtenLine(agent, "Push a branch.");
        const sent = yield* sessions.send(boot.sessionId, opening);
        assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);

        yield* runnerTook(agent.id);
        const now = yield* Clock.currentTimeMillis;

        yield* Database.use((db) =>
          db
            .update(turns)
            .set({ startedAt: new Date(now) })
            .where(eq(turns.conversationId, agent.conversationId)),
        );

        const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
        yield* settleRunnerLostTurns(writer, agent.conversationId, now, TURN_FAILURE.MODEL);

        yield* Database.use((db) =>
          db
            .update(conversations)
            .set({ runtimeSessionId: null })
            .where(eq(conversations.id, agent.conversationId)),
        );

        const later = yield* deliveredOpen(sessions, yield* writtenLine(agent, "Push it again."));
        assert.equal(later.outcome, SESSION_SEND_OUTCOME.ACCEPTED);

        const prompts = yield* promptsOf(agent);
        const lines = yield* linesOf(agent);
        const asked = lines.find(saying("Push a branch."));
        const notes = lines.filter(saying(SOURCE_MISSED_NOTE));

        assert.deepEqual(
          {
            opening: prompts
              .find((text) => text.includes("Push a branch."))
              ?.includes(SOURCE_MISSED_NOTE),
            told: prompts.filter((text) => text.includes(SOURCE_MISSED_NOTE)).length,
            notes: notes.map((line) => [line.sender, line.turnId]),
            turns: new Set(lines.map((line) => line.turnId)).size,
          },
          {
            opening: row.noted,
            told: row.noted ? 1 : 0,
            notes: row.noted ? [[MESSAGE_SENDER.APP, asked?.turnId]] : [],
            turns: 2,
          },
        );
      }),
  );

  it.effect(
    "a fork whose source snapshot is gone is still told on its next request after its first runner start failed",
    () =>
      Effect.gen(function* () {
        const { api, sessions, agent } = yield* forkedOn("gone");

        api.failStart.remaining = 1;
        api.failStart.status = 400;

        const failed = yield* deliveredOpen(sessions, yield* writtenLine(agent, "Push a branch."));
        assert.equal(failed.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        assert.deepEqual(yield* newestTurn(agent), {
          status: TURN_STATUS.FAILED,
          failure: AGENT_FAILURE.SANDBOX,
        });

        const retried = yield* deliveredOpen(sessions, yield* writtenLine(agent, "Try again."));
        assert.equal(retried.outcome, SESSION_SEND_OUTCOME.ACCEPTED);

        const prompts = yield* promptsOf(agent);
        const lines = yield* linesOf(agent);

        assert.deepEqual(
          {
            retry: prompts
              .find((text) => text.includes("Try again."))
              ?.includes(SOURCE_MISSED_NOTE),
            notes: lines.filter(saying(SOURCE_MISSED_NOTE)).map((line) => line.sender),
          },
          { retry: true, notes: [MESSAGE_SENDER.APP] },
        );
      }),
  );

  it.effect.each([
    {
      name: "holds this deploy's runner",
      stale: false,
      garbled: false,
      unreadable: false,
      uploads: false,
    },
    {
      name: "holds an older runner",
      stale: true,
      garbled: false,
      unreadable: false,
      uploads: true,
    },
    {
      name: "answers garbled digests",
      stale: false,
      garbled: true,
      unreadable: false,
      uploads: true,
    },
    {
      name: "holds this deploy's runner where the agent cannot read it",
      stale: false,
      garbled: false,
      unreadable: true,
      uploads: true,
    },
  ])(
    "a launch on a machine that $name uploads the runner only where it differs once its sandbox comes back",
    (row) =>
      Effect.gen(function* () {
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
        yield* runnerTook(agent.id);
        const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
        yield* settleRunnerLostTurns(
          writer,
          agent.conversationId,
          yield* Clock.currentTimeMillis,
          TURN_FAILURE.MODEL,
        );
        api.idleStop();
        const before = { runs: api.runs.length, uploads: api.uploads.length };

        const listed = RUNNER_FILES.map((file) => {
          const digest = createHash("sha256")
            .update(
              row.stale && file.name === RUNNER_UNIT.BUNDLE
                ? "// last week's runner"
                : file.contents,
            )
            .digest("hex");

          return row.garbled ? `${digest.slice(0, 12)}  ${file.name}` : `${digest}  ${file.name}`;
        }).join("\n");

        const digestRead = (args: readonly string[]) => args.join(" ").includes("sha256sum");

        const asAgent = (args: readonly string[]) =>
          args.join(" ").includes(`-u ${AGENT_USER} sha256sum`);

        api.hooks.runStdout = (args) =>
          digestRead(args) && !(row.unreadable && asAgent(args)) ? listed : undefined;

        yield* sessions.send(opened.sessionId, yield* writtenLine(agent, "Now the emails."));
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        const runs = api.runs.slice(before.runs);
        const uploaded = api.uploads.slice(before.uploads).flatMap((upload) => [...upload.keys()]);

        assert.deepEqual(
          [
            uploaded.includes(`/tmp/agent-runner/${RUNNER_UNIT.BUNDLE}`),
            runs.some((run) => run.args.at(-1)?.includes(RUNNER_INSTALLED)),
          ],
          [row.uploads, row.uploads],
        );
        assert.equal(runs.filter((run) => digestRead(run.args)).length, 1);
        assert.deepEqual(api.commands[1]?.args, ["/opt/agent/agent-runner/agent-runner.mjs"]);
      }),
  );

  it.effect(
    "resetting a wedged sandbox forgets it though the provider refuses every call and an open holds its session, stops the turn, and the next turn opens a fresh sandbox in the same conversation",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi({ pauses: true });
        const { userId, agent } = yield* openAgent;
        const target = { userId, conversationId: agent.conversationId };

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        const opened = yield* deliveredOpen(
          sessions,
          yield* writtenLine(agent, "Fix the invitations."),
        );

        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        const { sessionId } = opened;
        const stuck = api.sandboxes[0]?.name ?? "";
        api.wedged.add(stuck);
        const opening = yield* Effect.forkChild(withSessionClaim(sessionId, Effect.never));
        yield* TestClock.withLive(Effect.sleep(Duration.millis(50)));

        const resetting = yield* Effect.forkChild(
          Effect.flatMap(memberDb(userId), (db) =>
            resetAgentSandboxById(storeWriter({ tools: CODER_TOOL_SET }), db, agent.id),
          ).pipe(Effect.provide(services(api))),
        );

        while (resetting.pollUnsafe() === undefined || opening.pollUnsafe() === undefined) {
          yield* TestClock.adjust(Duration.seconds(1));
          yield* TestClock.withLive(Effect.sleep(Duration.millis(5)));
        }

        yield* Fiber.join(resetting);
        assert.equal((yield* Effect.flip(Fiber.join(opening)))._tag, "SessionClaimLost");
        assert.ok(Option.isNone(yield* sessionSandboxOf(sessionId)));
        assert.equal((yield* latestTurnOfReached(agent.conversationId))?.status, "cancelled");

        const left = yield* dueSandboxReleaseTombstones(
          { namespace: "", providers: [MEMORY_PROVIDER] },
          new Date("2100-01-01T00:00:00Z"),
          100,
        );

        assert.ok(left.some((each) => each.instanceId === stuck));

        const next = yield* writtenLine(agent, "Now the emails.");
        const sent = yield* sessions.send(sessionId, next);

        if (sent.outcome === SESSION_SEND_OUTCOME.RETIRED) yield* deliveredOpen(sessions, next);
        else yield* sessions.deliverTurn(sessionId, agent.conversationId);

        assert.equal(api.sandboxes.length, 2);
        assert.notEqual(api.sandboxes[1]?.name, stuck);
        assert.equal(api.sandboxes[1]?.sourceSnapshotId, FIXTURE_BASE_SNAPSHOT);

        const standing = yield* recordedRuntimeSession(target);
        const recorded = yield* sessionSandboxOf(standing ?? "");
        assert.equal(Option.getOrThrow(recorded).instanceId, api.sandboxes[1]?.name);
      }),
  );

  it.effect(
    "a reset that waited for the runner resets the session standing by then, and leaves its runner be while another holds its claim",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi({ pauses: true });
        const { userId, agent } = yield* openAgent;
        const target = { userId, conversationId: agent.conversationId };

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        const opened = yield* deliveredOpen(sessions, yield* writtenLine(agent, "Fix the login."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);

        const holder = randomUUID();
        const now = yield* Clock.currentTimeMillis;
        const until = new Date(now + Duration.toMillis(Duration.minutes(5)));
        assert.ok(yield* claimAgentRunnerLease(agent.id, holder, new Date(now), until));

        const reset = Effect.gen(function* () {
          const going = yield* Effect.forkChild(
            Effect.exit(
              Effect.flatMap(memberDb(userId), (db) =>
                resetAgentSandboxById(storeWriter({ tools: CODER_TOOL_SET }), db, agent.id),
              ).pipe(Effect.provide(services(api))),
            ),
          );

          yield* TestClock.withLive(Effect.sleep(Duration.millis(100)));

          return going;
        });

        const settled = (going: Effect.Success<typeof reset>) =>
          Effect.gen(function* () {
            while (going.pollUnsafe() === undefined) {
              yield* TestClock.adjust(Duration.seconds(1));
              yield* TestClock.withLive(Effect.sleep(Duration.millis(5)));
            }

            return yield* Fiber.join(going);
          });

        const held = yield* reset;
        const later = opened.sessionId.replace(/[0-9a-f]{12}-/u, "ffffffffffff-");
        assert.ok(yield* claimRuntimeSession(target, later, new Date(now)));
        yield* adoptedSessionSandbox(
          { sessionId: later, agentId: agent.id, recordedAt: new Date(now) },
          { provider: MEMORY_PROVIDER, namespace: "", instanceId: `agent-sandbox-${randomUUID()}` },
        );
        const claiming = yield* Effect.forkChild(withSessionClaim(later, Effect.never));
        yield* TestClock.withLive(Effect.sleep(Duration.millis(50)));
        yield* releaseAgentRunnerLease(agent.id, holder);

        assert.ok(Exit.isFailure(yield* settled(held)));
        const routing = Option.getOrThrow(yield* readAgentRouting(userId, agent.id));
        assert.notEqual(routing.runnerTokenHash, null);
        assert.ok(Option.isSome(yield* sessionSandboxOf(later)));

        yield* Fiber.interrupt(claiming);
        assert.ok(Exit.isSuccess(yield* settled(yield* reset)));
        assert.ok(Option.isNone(yield* sessionSandboxOf(later)));
      }),
  );

  it.effect(
    "open starts the image's runner as the agent's own user, its bearer and the plan's token in its environment alone, and queues its config and first message for its pull",
    () =>
      Effect.gen(function* () {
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
        assert.equal(sandbox.sourceSnapshotId, FIXTURE_BASE_SNAPSHOT);
        assert.equal(sandbox.tags.sessionId, opened.sessionId);
        assert.equal(
          yield* recordedRuntimeSession({ userId, conversationId: agent.conversationId }),
          opened.sessionId,
        );
        assert.equal(api.runs.length, 1);
        const booted = bootstrapScript(api);
        assert.ok(booted.includes("mkdir -p /workspace/repository"));
        assert.ok(booted.includes("core.sharedRepository"));
        const uploaded = new Map(api.uploads.flatMap((upload) => [...upload]));

        const installed = booted.split("\n").find((line) => line.startsWith(RUNNER_INSTALLED));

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

        assert.equal(command.env[RUNNER_ENV.CLAUDE_TOKEN], PLAN_TOKEN);
        const bearer = launchBearer(command);
        assert.ok(bearer !== undefined && bearer.length > 20);
        const routing = Option.getOrThrow(yield* readAgentRouting(userId, agent.id));
        assert.equal(routing.runnerTokenHash, runnerTokenDigest(bearer));
        const record = Option.getOrThrow(yield* readAgentRunnerRecord(userId, opened.sessionId));
        assert.equal(record.fingerprint, "eb836d5b1565d162cfb987b96598dff8");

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
          mcpUrl: MCP_URL,
          mcpToolTimeoutSeconds: 800,
          transcriptsUrl: `${TRANSCRIPTS_URL}${FIRST_LAUNCH}`,
          integrations: [LINEAR_SERVER],
          installedSkills: "/opt/agent/installed-skills",
          warm: true,
        });
        assert.equal(command.env[RUNNER_ENV.LINES_URL], `${LINES_URL}${FIRST_LAUNCH}&launch=0`);
        assert.ok(first?.type === INPUT_LINE.MESSAGE);
        assert.equal(first.uuid, lineId);
        assert.deepEqual(developerContent(first), [{ type: "text", text: "Fix the invitations." }]);

        const visible = JSON.stringify([
          command.args,
          yield* launchLines(command),
          api.sandboxes,
          api.uploads.flatMap((upload) => [...upload.values()]),
        ]);

        for (const secret of [PLAN_TOKEN, bearer]) {
          assert.equal(visible.includes(secret), false);
        }

        const environments = JSON.stringify(
          [api.commands.filter((each) => each !== command), api.runs]
            .flat()
            .map((each) => each.env),
        );

        for (const secret of [PLAN_TOKEN, bearer])
          assert.equal(environments.includes(secret), false);
      }),
  );

  it.effect(
    "a repository agent's setup starts as the agent's own user, its GitHub token in its environment and on no line its provider is sent",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { agent, sessions } = yield* repositoryAgent(api);
        yield* setInstallScript(
          yield* workspaceDb(agent.userId, agent.organizationId, WORKSPACE_ROLE.OWNER),
          "echo installed",
          new Date(0),
        );
        const opened = yield* deliveredOpen(sessions, yield* writtenLine(agent, "Push a branch."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);

        const setup = api.commands.find(settingUp);
        assert.ok(setup !== undefined);
        assert.equal(setup.user, "agent");
        const token = setup.env.GH_TOKEN ?? "";
        assert.ok(token.length > 0);
        assert.equal(
          api.memory.state.sent.some((line) => line.includes(token)),
          false,
        );
      }),
  );

  it.effect.each([
    { repository: RELAY_FULL_NAME, listed: true, runs: [RELAY_FULL_NAME, "Acme/Api"] },
    { repository: null, listed: true, runs: [RELAY_FULL_NAME, "Acme/Api"] },
    { repository: RELAY_FULL_NAME, listed: false, runs: [RELAY_FULL_NAME] },
  ])(
    "an agent in $repository runs the setup of every repository its workspace connects, and of none it does not, and its own alone where GitHub lists none ($listed)",
    ({ repository, listed, runs }) =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const relay = relayInstallation();

        const installation = {
          ...relay,
          repositories: [...relay.repositories, { owner: "Acme", name: "Api" }],
        };

        const { agent, sessions } = yield* repositoryAgent(
          api,
          installation,
          false,
          savePlan,
          Layer.succeed(AgentRepositoryCopies, {
            inBackground: true,
            started: () => Effect.succeed(true),
          }),
          api.sandboxLayer,
          githubReaching([installation], undefined, {}, (sent) =>
            !listed && new URL(sent.url).pathname === "/installation/repositories"
              ? new Response("down", { status: 502 })
              : undefined,
          ),
        );

        yield* Database.use((db) =>
          db
            .update(agentTable)
            .set({ repository, cwd: "/workspace" })
            .where(eq(agentTable.id, agent.id)),
        );

        if (repository === null) {
          yield* Database.use((db) =>
            db.execute(sql`delete from agent_repository where agent_id = ${agent.id}`),
          );
        }

        const managed = yield* workspaceDb(
          agent.userId,
          agent.organizationId,
          WORKSPACE_ROLE.OWNER,
        );

        for (const name of [RELAY_FULL_NAME, "Acme/Api", "Acme/Gone"]) {
          yield* setRepositorySetup(
            managed,
            name,
            REPOSITORY_SCRIPT_KIND.SETUP,
            `echo ${name}`,
            new Date(0),
          );
        }

        const opened = yield* deliveredOpen(sessions, yield* writtenLine(agent, "Look around."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);

        const scripts = api.memory.state.files
          .filter(({ file }) => file.path.startsWith("/tmp/vespin-setup/setup-"))
          .map(({ file }) => new TextDecoder().decode(file.contents));

        const ran = [RELAY_FULL_NAME, "Acme/Api", "Acme/Gone"].filter((name) =>
          scripts.some((script) => script.includes(`echo ${name}`)),
        );

        assert.deepEqual(ran, runs);
      }),
  );

  it.effect(
    "a local agent launches on its machine's own Claude Code login with nothing saved in Vespin, its CLI handed no credential of the account's",
    () =>
      Effect.gen(function* () {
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

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(machines),
          Effect.provide(services(onMac)),
        );

        assert.equal(
          (yield* deliveredOpen(sessions, yield* writtenLine(agent, "Go."))).outcome,
          SESSION_SEND_OUTCOME.ACCEPTED,
        );
        const [launch] = yield* deviceAgentLinesWaiting(yield* deviceDb(userId, deviceId));
        assert.ok(launch?.kind === DEVICE_AGENT_LINE_KIND.LAUNCH);

        const claimed = Option.getOrThrow(
          yield* claimedDeviceAgentLine(yield* deviceDb(userId, deviceId), launch.id).pipe(
            Effect.provide(Layer.succeed(HostedEnvironment, NO_KEYS)),
          ),
        );

        assert.ok("secrets" in claimed);
        const { env } = Schema.decodeUnknownSync(deviceAgentLaunchSecretsSchema)(claimed.secrets);
        assert.equal(env[RUNNER_ENV.API_KEY], undefined);
        assert.equal(env[RUNNER_ENV.CLAUDE_TOKEN], undefined);
        assert.equal(launch.payload.fingerprint, "5848af67a1abf5b30a6027d72819f54c");

        yield* updateAgentPermissionModeCommitted(
          yield* memberDb(userId),
          agent.id,
          AGENT_PERMISSION_MODE.ASK,
        );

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
          provider: "anthropic",
          status: 422,
          runtimeRefusal: RUNTIME_REFUSAL.MODES_UNSUPPORTED,
        });

        const launchesWaiting = (yield* deviceAgentLinesWaiting(
          yield* deviceDb(userId, deviceId),
        )).filter((line) => line.kind === DEVICE_AGENT_LINE_KIND.LAUNCH);

        assert.deepEqual(launchesWaiting, []);
        yield* registerDevice(userId, {
          id: deviceId,
          name: "Studio",
          ...DEVICE_LAYOUT,
          capabilities: [DEVICE_CAPABILITY.PERMISSION_MODES],
        });
        assert.equal((yield* asked()).outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        const relaunch = (yield* deviceAgentLinesWaiting(yield* deviceDb(userId, deviceId))).at(-1);
        assert.ok(relaunch?.kind === DEVICE_AGENT_LINE_KIND.LAUNCH && relaunch.id !== launch.id);

        const reclaimed = Option.getOrThrow(
          yield* claimedDeviceAgentLine(yield* deviceDb(userId, deviceId), relaunch.id).pipe(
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
    "a stored video too large for a request body is named to the agent as too large to reach a Mac whose host cannot fetch files",
    () =>
      Effect.gen(function* () {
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

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(machines),
          Effect.provide(services(onMac)),
        );

        const written = yield* writtenLine(agent, "Watch the recording.");

        const opened = yield* deliveredOpen(sessions, {
          ...written,
          message: [
            { type: "text", text: "Watch the recording." },
            {
              type: "file",
              mediaType: "video/mp4",
              filename: "recording.mp4",
              data: "",
              providerOptions: {
                [STORED_FILE_OPTION]: { blobKey: "attachments/recording", byteCount: 50_000_000 },
              },
            },
          ],
        });

        assert.equal(opened.outcome, SESSION_SEND_OUTCOME.ACCEPTED);

        const [launch] = yield* deviceAgentLinesWaiting(yield* deviceDb(userId, deviceId));
        assert.ok(launch?.kind === DEVICE_AGENT_LINE_KIND.LAUNCH);

        const claimed = Option.getOrThrow(
          yield* claimedDeviceAgentLine(yield* deviceDb(userId, deviceId), launch.id).pipe(
            Effect.provide(Layer.succeed(HostedEnvironment, NO_KEYS)),
          ),
        );

        assert.ok("secrets" in claimed);
        const { stdin } = Schema.decodeUnknownSync(deviceAgentLaunchSecretsSchema)(claimed.secrets);

        assert.ok(
          stdin.includes(
            "[recording.mp4 (video/mp4, 50,000,000 bytes) was attached, but it is too large to reach this machine; updating Vespin on it lets such files through]",
          ),
        );
      }),
  );

  it.effect(
    "a local agent goes on on the account's Claude plan once its machine's own login is at its limit, handed the plan's token for that launch where its machine takes it",
    () =>
      Effect.gen(function* () {
        const { userId } = yield* openAgent;
        const task = yield* startTask(userId, { name: "Teammate invitations" });
        const onMac = runnerSandboxApi();

        const machines = agentMachinesLayer({
          run: () => assert.fail("a Mac's launch runs no sandbox checkout"),
        }).pipe(Layer.provide(onMac.layer));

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
            const [launch] = yield* deviceAgentLinesWaiting(yield* deviceDb(userId, deviceId));
            assert.ok(launch?.kind === DEVICE_AGENT_LINE_KIND.LAUNCH);

            const claimed = Option.getOrThrow(
              yield* claimedDeviceAgentLine(yield* deviceDb(userId, deviceId), launch.id).pipe(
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
        assert.deepEqual(yield* launchedOn([DEVICE_CAPABILITY.SCRUBBED_ACCOUNT_CREDENTIALS]), {
          payer: AGENT_PAYER.MAC_SIGN_IN,
          token: undefined,
        });
      }),
  );

  it.effect(
    "an Anthropic key's gateway is the CLI's base URL with the key as its bearer token: a cloud agent passes over a gateway only the member's machine reaches and is handed the public one's token, and a Mac is handed the first gateway's token itself only where its host is new enough to keep it",
    () =>
      Effect.gen(function* () {
        const { userId, agent } = yield* openAgentWithoutPlan;
        const ring = parseKeyRing(Redacted.make(RING));
        assert.ok(Result.isSuccess(ring));

        const owner = {
          userId,
          provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
          kind: PROVIDER_KEY_KIND.API_KEY,
        };

        const onMachine = { url: "http://192.168.1.20:8317", token: "machine-gateway-token" };

        const onCloud = { url: "https://gateway.example.test", token: "cloud-gateway-token" };

        for (const [gateway, add] of [
          [onMachine, false],
          [onCloud, true],
        ] as const) {
          yield* saveProviderKey({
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
        }

        const api = runnerSandboxApi();

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        const opened = yield* deliveredOpen(sessions, yield* writtenLine(agent, "Go."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        const command = api.commands.at(-1);
        assert.ok(command !== undefined);
        assert.deepEqual(
          [
            command.env[GATEWAY_ENV.ANTHROPIC_BASE_URL],
            command.env[GATEWAY_ENV.ANTHROPIC_AUTH_TOKEN],
            command.env[RUNNER_ENV.GATEWAY],
            command.env[RUNNER_ENV.API_KEY],
          ],
          [onCloud.url, onCloud.token, RUNNER_GATEWAY.HANDED, undefined],
        );
        assert.equal(
          JSON.stringify([api.commands, api.sandboxes]).includes(onMachine.token),
          false,
        );

        yield* saveProviderKey({
          userId,
          workspaceId: yield* homeWorkspaceIdOf(userId),
          provider: owner.provider,
          kind: owner.kind,
          sealed: sealProviderKey(
            ring.success,
            owner,
            Redacted.make("plain-key-after-the-gateways"),
          ),
          hint: "…ways",
          fastAccess: null,
          now: new Date(0),
          placement: { add: true },
        });

        const task = yield* startTask(userId, { name: "Teammate invitations" });
        const mac = runnerSandboxApi();

        const machines = agentMachinesLayer({
          run: () => assert.fail("a Mac's launch runs no sandbox checkout"),
        }).pipe(Layer.provide(mac.layer));

        const macSessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(machines),
          Effect.provide(services(mac)),
        );

        const launchedOnMac = (version: string | undefined) =>
          Effect.gen(function* () {
            const deviceId = randomUUID();
            const capabilities = [DEVICE_CAPABILITY.ACCOUNT_CREDENTIALS];
            yield* registerDevice(userId, {
              id: deviceId,
              name: "Studio",
              ...DEVICE_LAYOUT,
              capabilities,
            });

            if (version !== undefined) yield* recordHostVersion(deviceId, version);

            yield* recordDeviceLoginLimit(userId, deviceId, CONVERSATION_RUNTIME.CLAUDE_CODE, {
              resetsAt: new Date(Duration.toMillis(Duration.hours(1))),
              named: true,
            });

            const onMac = yield* createAgent(userId, {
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

            assert.ok(Option.isSome(onMac));

            const sent = yield* deliveredOpen(
              macSessions,
              yield* writtenLine(onMac.value.agent, "Go."),
            );

            if (sent.outcome === SESSION_SEND_OUTCOME.FAILED) return { refused: sent.keyRefusal };

            const [launch] = yield* deviceAgentLinesWaiting(yield* deviceDb(userId, deviceId));
            assert.ok(launch?.kind === DEVICE_AGENT_LINE_KIND.LAUNCH);

            const claimed = Option.getOrThrow(
              yield* claimedDeviceAgentLine(yield* deviceDb(userId, deviceId), launch.id).pipe(
                Effect.provide(Layer.succeed(HostedEnvironment, NO_KEYS)),
              ),
            );

            assert.ok("secrets" in claimed);

            const { env } = Schema.decodeUnknownSync(deviceAgentLaunchSecretsSchema)(
              claimed.secrets,
            );

            return {
              handed: [
                env[GATEWAY_ENV.ANTHROPIC_BASE_URL],
                env[GATEWAY_ENV.ANTHROPIC_AUTH_TOKEN],
                env[RUNNER_ENV.GATEWAY],
              ],
              key: env[RUNNER_ENV.API_KEY],
            };
          });

        const passedOver = {
          handed: [undefined, undefined, undefined],
          key: "plain-key-after-the-gateways",
        };

        assert.deepEqual(yield* launchedOnMac("0.23.0"), {
          handed: [onMachine.url, onMachine.token, RUNNER_GATEWAY.HANDED],
          key: undefined,
        });
        assert.deepEqual(yield* launchedOnMac("0.22.1"), passedOver);
        assert.deepEqual(yield* launchedOnMac(undefined), passedOver);
      }),
  );

  it.effect("a session of another agent takes nothing from this conversation's messages", () =>
    Effect.gen(function* () {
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
    "a launch the sandbox provider refused on a turn's delivery logs the call, its status, and the provider's error, and no secret, and reads as the agent's failed turn",
    () =>
      Effect.gen(function* () {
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

        api.failStart.remaining = 1;
        api.failStart.status = 400;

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
            "A Claude Code launch failed on a turn's delivery: Sandbox cmd call failed: sandbox unavailable: Error: Status code 400 is not ok: the command's start was refused",
          ),
          logged.join("\n"),
        );
        const bearer = api.commands[0]?.env[RUNNER_ENV.BEARER];
        assert.ok(bearer !== undefined);
        const written = logged.join("\n");

        for (const secret of [PLAN_TOKEN, bearer]) {
          assert.equal(written.includes(secret), false);
        }

        assert.deepEqual(yield* newestTurn(agent), {
          status: TURN_STATUS.FAILED,
          failure: AGENT_FAILURE.SANDBOX,
        });
        assert.equal(
          yield* newestFailureDetail(agent),
          `${REPOSITORY_REFUSAL.SANDBOX_UNAVAILABLE} Sandbox cmd call failed: sandbox unavailable: Error: Status code 400 is not ok: the command's start was refused`,
        );
        assert.equal(
          (yield* latestTurnsOfReached([agent.conversationId])).get(agent.conversationId)?.failure,
          TURN_FAILURE.SANDBOX,
        );
      }),
  );

  it.effect(
    "a workspace handover that fails on a turn's delivery settles the turn as a sandbox failure, not a model failure",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;
        api.hooks.runExit = () => 1;
        api.hooks.runStdout = () => "\nVESPIN_BOOT_MS handover=12\nVESPIN_BOOT_FAIL handover 1\n";

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        const opened = yield* sessions.open(yield* writtenLine(agent, "Fix the invitations."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);

        const handed = yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        const latest = yield* latestTurnsOfReached([agent.conversationId]);

        expect({
          handed,
          detail: yield* newestFailureDetail(agent),
          failure: latest.get(agent.conversationId)?.failure,
        }).toEqual({
          handed: TURN_HANDOVER.FAILED,
          detail: expect.stringContaining(REPOSITORY_REFUSAL.SANDBOX_UNAVAILABLE),
          failure: TURN_FAILURE.SANDBOX,
        });
      }),
  );

  it.effect(
    "a saved setup token that cannot be read on a turn's delivery fails the turn as an unreadable plan, not a sandbox failure",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        const opened = yield* sessions.open(yield* writtenLine(agent, "Fix the invitations."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        yield* savePlanSealedWith(userId, `1:${Buffer.alloc(32, 4).toString("base64")}`);

        const handed = yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        expect(handed).toBe(TURN_HANDOVER.FAILED);
        expect(yield* newestTurn(agent)).toEqual({
          status: TURN_STATUS.FAILED,
          failure: AGENT_FAILURE.PLAN_UNREADABLE,
        });
        expect(yield* newestFailureDetail(agent)).toBe(
          HANDOVER_REFUSAL.PLAN[PLAN_REFUSAL.UNREADABLE],
        );
      }),
  );

  it.effect(
    "a launch its sandbox's provider refuses for good fails its turn at once and files no start failure",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;
        const reported: unknown[] = [];
        const recorder = ErrorReporter.make(({ cause }) => reported.push(cause));

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        api.failStart.remaining = 1;
        api.failStart.status = 403;
        const opened = yield* sessions.open(yield* writtenLine(agent, "Fix the invitations."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);

        const handed = yield* sessions
          .deliverTurn(opened.sessionId, agent.conversationId)
          .pipe(Effect.provideService(ErrorReporter.CurrentErrorReporters, new Set([recorder])));

        assert.equal(handed, TURN_HANDOVER.FAILED);
        assert.ok(
          (yield* newestFailureDetail(agent))?.startsWith(REPOSITORY_REFUSAL.SANDBOX_REFUSED),
        );
        assert.deepEqual(reported, []);
      }),
  );

  it.effect(
    "a launch whose agent is deleted before its runner starts is dropped and files no start failure",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;
        const database = yield* Effect.context<DatabaseServices>();
        const reported: unknown[] = [];
        const recorder = ErrorReporter.make(({ cause }) => reported.push(cause));

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        const opened = yield* sessions.open(yield* writtenLine(agent, "Fix the invitations."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);

        api.hooks.onRun = async () => {
          api.hooks.onRun = undefined;
          await Effect.runPromiseWith(database)(discardAgent(userId, agent.id));
        };

        const handed = yield* sessions
          .deliverTurn(opened.sessionId, agent.conversationId)
          .pipe(Effect.provideService(ErrorReporter.CurrentErrorReporters, new Set([recorder])));

        assert.equal(handed, TURN_HANDOVER.UNREACHED);
        assert.deepEqual(reported, []);
      }),
  );

  it.effect.each([
    {
      name: "that its own retry brings up is not reported",
      failures: 1,
      failure: undefined,
      reports: 0,
    },
    {
      name: "that fails again on its own retry is reported once",
      failures: 2,
      failure: BOOT_FAILURE.MACHINE_UNAVAILABLE,
      reports: 1,
    },
  ])("a first boot $name", ({ failures, failure, reports }) =>
    Effect.gen(function* () {
      const api = runnerSandboxApi();
      const { userId, agent } = yield* openAgent;
      const reported: unknown[] = [];
      const recorder = ErrorReporter.make(({ cause }) => reported.push(cause));

      const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(Effect.provide(services(api)));

      api.failCreate.remaining = failures;

      yield* startBoot(sessions, agent, {
        id: randomUUID(),
        sendKey: randomUUID(),
        text: "Fix the invitations.",
        attachments: [],
        line: { sender: { kind: MESSAGE_SENDER.MEMBER, userId } },
      }).pipe(
        Effect.provide(services(api)),
        Effect.provideService(ErrorReporter.CurrentErrorReporters, new Set([recorder])),
      );

      const boot = Option.getOrThrow(yield* agentBootOf(agent.id));

      assert.deepEqual(
        { attempt: boot.attempt, failure: boot.failure, reports: reported.length },
        { attempt: 2, failure, reports },
      );
    }).pipe(TestClock.withLive),
  );

  it.effect("a rate-limited first boot stays starting until the wait its provider asked for", () =>
    Effect.gen(function* () {
      const api = runnerSandboxApi();
      const { userId, agent } = yield* openAgent;
      const reported: unknown[] = [];
      const recorder = ErrorReporter.make(({ cause }) => reported.push(cause));

      const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(Effect.provide(services(api)));

      api.failCreate.remaining = 1;
      api.failCreate.retryAfterSeconds = 31;
      const before = yield* Clock.currentTimeMillis;

      yield* startBoot(sessions, agent, {
        id: randomUUID(),
        sendKey: randomUUID(),
        text: "Fix the invitations.",
        attachments: [],
        line: { sender: { kind: MESSAGE_SENDER.MEMBER, userId } },
      }).pipe(
        Effect.provide(services(api)),
        Effect.provideService(ErrorReporter.CurrentErrorReporters, new Set([recorder])),
      );

      const boot = Option.getOrThrow(yield* agentBootOf(agent.id));
      const waitedMs = boot.deadlineAt.getTime() - before;

      assert.deepEqual(
        { attempt: boot.attempt, phase: boot.phase, failure: boot.failure, reports: reported },
        { attempt: 1, phase: BOOT_PHASE.STARTING, failure: undefined, reports: [] },
      );
      assert.ok(waitedMs >= 31_000 && waitedMs < 60_000, `asked again after ${waitedMs} ms`);
    }).pipe(TestClock.withLive),
  );

  it.effect(
    "a launch that keeps failing in a way worth another try fails its turn with that cause once its line has waited past the retry window",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        api.failStart.remaining = Number.MAX_SAFE_INTEGER;
        api.failStart.status = 429;
        const opened = yield* sessions.open(yield* writtenLine(agent, "Fix the invitations."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);

        const early = yield* Effect.result(
          sessions.deliverTurn(opened.sessionId, agent.conversationId),
        );

        assert.ok(Result.isFailure(early));
        assert.equal((yield* newestTurn(agent)).status, TURN_STATUS.QUEUED);
        yield* TestClock.adjust(Duration.minutes(3));
        const handed = yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        assert.equal(handed, TURN_HANDOVER.FAILED);
        assert.equal(
          yield* newestFailureDetail(agent),
          `${REPOSITORY_REFUSAL.SANDBOX_UNAVAILABLE} Sandbox cmd call failed: sandbox unavailable: Error: Status code 429 is not ok: the command's start was refused`,
        );
      }),
  );

  it.effect(
    "a launch whose store fails to forget the sandbox's readied runner is taken again and leaves its turn queued",
    () =>
      Effect.gen(function* () {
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
        yield* runnerTook(agent.id);
        const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
        yield* settleRunnerLostTurns(
          writer,
          agent.conversationId,
          yield* Clock.currentTimeMillis,
          TURN_FAILURE.MODEL,
        );
        api.idleStop();
        yield* TestClock.adjust(Duration.seconds(1));
        yield* sessions.send(opened.sessionId, yield* writtenLine(agent, "Now the emails."));

        yield* Database.use((db) =>
          db.execute(
            sql.raw(`
              CREATE FUNCTION readied_unforgotten() RETURNS trigger AS $$
              BEGIN RAISE EXCEPTION 'the store is away'; END;
              $$ LANGUAGE plpgsql`),
          ),
        );
        yield* Database.use((db) =>
          db.execute(
            sql.raw(
              "CREATE TRIGGER readied_unforgotten BEFORE UPDATE OF readied_runner ON agent_session_sandbox FOR EACH ROW WHEN (NEW.readied_runner IS NULL) EXECUTE FUNCTION readied_unforgotten()",
            ),
          ),
        );

        const failed = yield* Effect.result(
          sessions.deliverTurn(opened.sessionId, agent.conversationId),
        );

        yield* Database.use((db) =>
          db.execute(sql.raw("DROP TRIGGER readied_unforgotten ON agent_session_sandbox")),
        );

        expect(Result.isFailure(failed)).toBe(true);
        expect((yield* newestTurn(agent)).status).toBe(TURN_STATUS.QUEUED);

        const handed = yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        expect(handed).not.toBe(TURN_HANDOVER.FAILED);
        expect((yield* newestTurn(agent)).status).toBe(TURN_STATUS.QUEUED);
      }),
  );

  it.effect(
    "a message whose sender was killed before it reached the sandbox is sent once by its turn's delivery, after the dead hand-over's claim expires",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;
        const target = { userId, conversationId: agent.conversationId };

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        const booted = yield* sessions.boot(agent.conversationId, FIRST_BOOT_ATTEMPT);
        assert.ok(booted.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        yield* booted.up;

        const writer = yield* storeWriter({ tools: CODER_TOOL_SET });

        yield* Effect.exit(
          writer.writeAwaitingLine(
            target,
            {
              text: "Fix the invitations.",
              clientKey: randomUUID(),
              sender: { kind: MESSAGE_SENDER.APP },
            },
            Effect.die("killed"),
          ),
        );
        yield* takeDispatchClaim(agent.conversationId, 0);

        const early = yield* Effect.forkChild(
          sessions.deliverTurn(booted.sessionId, agent.conversationId),
        );

        while (early.pollUnsafe() === undefined) {
          yield* TestClock.adjust(Duration.millis(400));
          yield* newestTurn(agent);
        }

        const first = api.commands[0];
        assert.ok(first !== undefined);
        expect(yield* Fiber.join(early)).toBe(TURN_HANDOVER.AWAITED);
        expect((yield* sandboxLaunch(userId, first)).texts).toEqual([]);

        yield* TestClock.adjust(DISPATCH_CLAIM.EXPIRY);
        yield* sessions.deliverTurn(booted.sessionId, agent.conversationId);
        yield* sessions.deliverTurn(booted.sessionId, agent.conversationId);

        const running = api.commands.at(-1);
        assert.ok(running !== undefined);
        expect((yield* sandboxLaunch(userId, running)).texts).toEqual(["Fix the invitations."]);
        expect((yield* newestTurn(agent)).status).toBe(TURN_STATUS.QUEUED);
      }),
  );

  it.effect("a turn whose sender was killed mid hand-over is delivered without the reconcile", () =>
    Effect.gen(function* () {
      const api = runnerSandboxApi();
      const { userId, agent } = yield* openAgent;

      const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(Effect.provide(services(api)));
      const booted = yield* sessions.boot(agent.conversationId, FIRST_BOOT_ATTEMPT);
      assert.ok(booted.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
      yield* booted.up;

      yield* turnQueuedFor(agent, sessions, () => Effect.die("killed"));

      const running = api.commands.at(-1);
      assert.ok(running !== undefined);
      expect((yield* sandboxLaunch(userId, running)).texts).toEqual(["Fix the invitations."]);
      expect((yield* newestTurn(agent)).status).toBe(TURN_STATUS.QUEUED);
    }),
  );

  it.effect("a turn handed over keeps its one runner, however slowly that runner boots", () =>
    Effect.gen(function* () {
      const api = runnerSandboxApi();
      const { userId, agent } = yield* openAgent;

      const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(Effect.provide(services(api)));

      yield* turnQueuedFor(agent, sessions, (line) =>
        sessions.open(line).pipe(
          Effect.map(({ outcome }) => outcome === SESSION_SEND_OUTCOME.ACCEPTED),
          Effect.orDie,
        ),
      );

      const [launched, ...again] = api.commands;
      assert.ok(launched !== undefined);
      expect(again).toEqual([]);
      expect((yield* sandboxLaunch(userId, launched)).texts).toEqual(["Fix the invitations."]);
    }),
  );

  it.effect(
    "a line sent again on a new turn after its launch failed waits its own full retry window",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        api.failStart.remaining = Number.MAX_SAFE_INTEGER;
        api.failStart.status = 429;
        const written = yield* writtenLine(agent, "Fix the invitations.");
        const opened = yield* sessions.open(written);
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        const pastRetries = Duration.sum(TURN_DELIVERY.LAUNCH_RETRIES_FOR, Duration.minutes(1));
        yield* TestClock.adjust(pastRetries);
        const first = yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
        const context = yield* Effect.context<DatabaseServices>();

        const resent = yield* writer.resendLostLines(
          { userId: agent.userId, conversationId: agent.conversationId },
          () =>
            sessions.open(written).pipe(
              Effect.map((sent) => sent.outcome === SESSION_SEND_OUTCOME.ACCEPTED),
              Effect.orDie,
              Effect.provide(context),
            ),
        );

        assert.ok(Result.isSuccess(resent));
        assert.equal(resent.success.taken.length, 1);

        const again = yield* Effect.result(
          sessions.deliverTurn(opened.sessionId, agent.conversationId),
        );

        const afterResend = (yield* newestTurn(agent)).status;
        yield* TestClock.adjust(pastRetries);
        const last = yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        assert.equal(first, TURN_HANDOVER.FAILED);
        assert.ok(Result.isFailure(again));
        assert.equal(afterResend, TURN_STATUS.QUEUED);
        assert.equal(last, TURN_HANDOVER.FAILED);
      }),
  );

  it.effect(
    "a waiting line's file kept in the blob store is fetched onto the sandbox from its presigned address, and every kept file is tombstoned when the row goes",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const blobs = memoryBlobStore();
        const { userId, agent } = yield* openAgent;

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(Layer.merge(services(api), blobs.layer)),
        );

        const report = "%PDF-1.7 the quarterly report";
        const written = yield* writtenLine(agent, "Read the report.");

        const opened = yield* sessions.open({
          ...written,
          message: [
            { type: "text", text: "Read the report." },
            {
              type: "file",
              mediaType: "application/pdf",
              filename: "report.pdf",
              data: Buffer.from(report).toString("base64"),
            },
          ],
        });

        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);

        const inline = yield* Effect.flatMap(Database, (db) =>
          db.select({ files: runnerLine.files }).from(runnerLine),
        );

        const [carried] = inline.flatMap((row) => row.files ?? []);
        assert.ok(carried !== undefined);
        const blobKey = "runner-line-files/kept";
        const goneKey = "runner-line-files/gone";

        yield* Effect.flatMap(BlobStore, (store) =>
          store.put(blobKey, Buffer.from(report), "application/pdf"),
        ).pipe(Effect.provide(blobs.layer));

        yield* Effect.flatMap(Database, (db) =>
          db
            .update(runnerLine)
            .set({
              files: [
                { path: carried.path, mode: carried.mode, blobKey, byteCount: report.length },
                { path: "/tmp/gone.txt", mode: carried.mode, blobKey: goneKey, byteCount: 4 },
              ],
            })
            .where(eq(runnerLine.agentId, agent.id)),
        );

        const handed = yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        assert.notEqual(handed, TURN_HANDOVER.FAILED);

        const fetched = api.runs.flatMap((run) => {
          const url = run.env.VESPIN_FETCH_URL;

          return url === undefined || !run.args.includes(carried.path)
            ? []
            : [new URL(url).pathname];
        });

        assert.deepEqual(fetched, [`/${blobKey}`]);

        const tombstones = yield* Effect.flatMap(Database, (db) =>
          Effect.andThen(
            db.delete(runnerLine).where(eq(runnerLine.agentId, agent.id)),
            db.select({ key: attachmentBlobTombstone.key }).from(attachmentBlobTombstone),
          ),
        );

        assert.deepEqual(tombstones.map((each) => each.key).sort(), [goneKey, blobKey]);
      }),
  );

  it.effect(
    "a host VM agent's send that the sandbox refuses for now stays queued while its Mac is fresh, past the cloud's launch retries, and fails on the Mac's name once the Mac has lapsed",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;
        yield* movedOntoHostVm(userId, agent.id, "Studio Mac");

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        api.failStart.remaining = Number.MAX_SAFE_INTEGER;
        api.failStart.status = 429;
        const opened = yield* sessions.open(yield* writtenLine(agent, "Fix the invitations."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);

        const whileFresh = yield* Effect.result(
          sessions.deliverTurn(opened.sessionId, agent.conversationId),
        );

        const queued = (yield* newestTurn(agent)).status;
        yield* TestClock.adjust(
          Duration.sum(TURN_DELIVERY.LAUNCH_RETRIES_FOR, Duration.minutes(1)),
        );

        const pastCloudRetries = yield* Effect.result(
          sessions.deliverTurn(opened.sessionId, agent.conversationId),
        );

        const stillQueued = (yield* newestTurn(agent)).status;
        yield* TestClock.adjust(DEVICE_LEASE.MS);
        const lapsed = yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        assert.ok(Result.isFailure(whileFresh));
        assert.ok(Result.isFailure(pastCloudRetries));
        assert.deepEqual(
          [
            queued,
            stillQueued,
            lapsed,
            (yield* newestTurn(agent)).status,
            yield* newestFailureDetail(agent),
          ],
          [
            TURN_STATUS.QUEUED,
            TURN_STATUS.QUEUED,
            TURN_HANDOVER.FAILED,
            TURN_STATUS.FAILED,
            HOST_VM_AWAY_DETAIL,
          ],
        );
      }),
  );

  it.effect(
    "a send whose sandbox image outlasts one open's wait stays queued and launches once the image is built, and one whose image never comes fails before its pickup lapses",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;
        const fixture = fixtureAgentImage(RUNNER_FILES);
        let built = false;
        let refusals = 0;

        const image = Layer.succeed(AgentImage, {
          ...fixture,
          fromBase: (vcpus, published) => (create) =>
            Effect.suspend(() => {
              if (built) return fixture.fromBase(vcpus, published)(create);
              refusals += 1;

              return Effect.fail(new ImageNotReady({ buildingForMinutes: 3 }));
            }),
        });

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(Layer.merge(services(api), image)),
        );

        const delivered = (sessionId: string) =>
          Effect.gen(function* () {
            const delivering = yield* Effect.forkChild(
              Effect.result(sessions.deliverTurn(sessionId, agent.conversationId)),
            );

            while (delivering.pollUnsafe() === undefined) {
              yield* Effect.promise(() => new Promise<void>((resolve) => setImmediate(resolve)));

              if (refusals === 0) continue;
              refusals = 0;
              yield* TestClock.adjust(Duration.seconds(10));
            }

            return yield* Fiber.join(delivering);
          });

        const first = yield* sessions.open(yield* writtenLine(agent, "Fix the invitations."));
        assert.ok(first.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        const sentAt = yield* Clock.currentTimeMillis;
        const whileBuilding = yield* delivered(first.sessionId);
        const queued = (yield* newestTurn(agent)).status;
        const again = yield* delivered(first.sessionId);
        const waited = (yield* Clock.currentTimeMillis) - sentAt;
        const lapsed = yield* newestTurn(agent);

        assert.ok(Result.isFailure(whileBuilding));
        assert.equal(queued, TURN_STATUS.QUEUED);
        assert.deepEqual(again, Result.succeed(TURN_HANDOVER.FAILED));
        assert.equal(lapsed.status, TURN_STATUS.FAILED);
        assert.ok(waited < TURN_DEADLINE.PICKUP_MS);

        const second = yield* sessions.open(yield* writtenLine(agent, "Try that again."));
        assert.ok(second.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        assert.ok(Result.isFailure(yield* delivered(second.sessionId)));
        built = true;

        assert.deepEqual(yield* delivered(second.sessionId), Result.succeed(TURN_HANDOVER.HANDED));
      }),
  );

  it.effect(
    "a video kept in storage reaches the sandbox by a presigned GET it fetches itself, never by upload or in a command's words, and one whose fetch fails is named to the agent as not passed",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const blobs = memoryBlobStore();
        const { userId, agent } = yield* openAgent;
        const blobKey = "attachments/recording";
        const recording = new Uint8Array(5_000_000);

        yield* Effect.flatMap(BlobStore, (store) =>
          Effect.andThen(
            store.put(blobKey, recording, "video/mp4"),
            store.put("attachments/broken", recording, "video/mp4"),
          ),
        ).pipe(Effect.provide(blobs.layer));

        api.hooks.runExit = (args) => (args.some((arg) => arg.endsWith("broken.mp4")) ? 1 : 0);

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(Layer.merge(services(api), blobs.layer)),
        );

        const written = yield* writtenLine(agent, "Watch the recording.");

        const opened = yield* sessions.open({
          ...written,
          message: [
            { type: "text", text: "Watch the recording." },
            {
              type: "file",
              mediaType: "video/mp4",
              filename: "recording.mp4",
              data: "",
              providerOptions: {
                [STORED_FILE_OPTION]: { blobKey, byteCount: recording.byteLength },
              },
            },
            {
              type: "file",
              mediaType: "video/mp4",
              filename: "broken.mp4",
              data: "",
              providerOptions: {
                [STORED_FILE_OPTION]: {
                  blobKey: "attachments/broken",
                  byteCount: recording.byteLength,
                },
              },
            },
          ],
        });

        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        const handed = yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        assert.notEqual(handed, TURN_HANDOVER.FAILED);

        const fetched = api.runs.flatMap((run) =>
          run.args.some((arg) => arg.endsWith("recording.mp4")) ? [run] : [],
        );

        assert.equal(fetched.length, 1);
        const url = new URL(fetched[0]?.env.VESPIN_FETCH_URL ?? "");

        assert.deepEqual(
          [url.pathname, url.searchParams.get("operation")],
          [`/${blobKey}`, BLOB_STORE_OPERATION.PRESIGN_GET],
        );
        assert.ok(api.runs.every((run) => run.args.every((arg) => !arg.includes(url.host))));
        assert.ok(
          api.uploads.every((files) =>
            [...files.keys()].every((path) => !path.endsWith("recording.mp4")),
          ),
        );

        const read = (yield* Effect.flatMap(Database, (db) =>
          db.select({ text: runnerLine.text }).from(runnerLine),
        ))
          .map((row) => row.text)
          .join("\n");

        assert.deepEqual(
          [
            read.includes("[recording.mp4 (video/mp4, 5,000,000 bytes) was attached: it is at "),
            read.includes(
              "[broken.mp4 (video/mp4, 5,000,000 bytes) was attached, but it could not be passed to this machine]",
            ),
          ],
          [true, true],
        );
      }),
  );

  it.effect(
    "inline chat attachments on a cloud sandbox arrive via presigned GET, never hit writeFiles, leak no URL into args, and clean up their staged blobs",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const blobs = memoryBlobStore();
        const { userId, agent } = yield* openAgent;
        const svg = "<svg xmlns='http://www.w3.org/2000/svg'></svg>";
        const report = "%PDF-1.7 inline report";
        const broken = "<svg>broken</svg>";

        api.hooks.runExit = (args) => (args.some((arg) => arg.endsWith("broken.svg")) ? 1 : 0);

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(Layer.merge(services(api), blobs.layer)),
        );

        const written = yield* writtenLine(agent, "Inspect the inline attachments.");

        const opened = yield* sessions.open({
          ...written,
          message: [
            { type: "text", text: "Inspect the inline attachments." },
            {
              type: "image",
              mediaType: "image/svg+xml",
              image: Buffer.from(svg).toString("base64"),
            },
            {
              type: "file",
              mediaType: "application/pdf",
              filename: "report.pdf",
              data: Buffer.from(report).toString("base64"),
            },
            {
              type: "file",
              mediaType: "image/svg+xml",
              filename: "broken.svg",
              data: Buffer.from(broken).toString("base64"),
            },
          ],
        });

        expect(opened.outcome).toBe(SESSION_SEND_OUTCOME.ACCEPTED);

        if (opened.outcome !== SESSION_SEND_OUTCOME.ACCEPTED) return;

        const handed = yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        expect(handed).not.toBe(TURN_HANDOVER.FAILED);

        const fetches = api.runs.filter((run) => run.env.VESPIN_FETCH_URL !== undefined);
        expect(fetches).toHaveLength(3);

        for (const run of fetches) {
          const url = new URL(run.env.VESPIN_FETCH_URL ?? "");
          expect(url.pathname.startsWith("/sandbox-fetches/")).toBe(true);
          expect(url.searchParams.get("operation")).toBe(BLOB_STORE_OPERATION.PRESIGN_GET);
          expect(api.runs.every((each) => each.args.every((arg) => !arg.includes(url.host)))).toBe(
            true,
          );
          expect(api.runs.every((each) => each.args.every((arg) => !arg.includes(url.href)))).toBe(
            true,
          );
        }

        expect(
          api.uploads.every((files) =>
            [...files.keys()].every(
              (path) =>
                !path.endsWith("report.pdf") &&
                !path.endsWith("an-image") &&
                !path.endsWith("broken.svg"),
            ),
          ),
        ).toBe(true);
        expect(blobs.objects.size).toBe(0);

        const read = (yield* Effect.flatMap(Database, (db) =>
          db.select({ text: runnerLine.text }).from(runnerLine),
        ))
          .map((row) => row.text)
          .join("\n");

        expect(read).toContain(
          `[an image (image/svg+xml, ${svg.length} bytes) was attached: it is at `,
        );
        expect(read).toContain(
          `[report.pdf (application/pdf, ${report.length} bytes) was attached: it is at `,
        );
        expect(read).toContain(
          `[broken.svg (image/svg+xml, ${broken.length} bytes) was attached, but it could not be passed to this machine]`,
        );
      }),
  );

  it.effect(
    "a local Mac host without fetch-file still receives inline chat attachments over writeFiles without touching BlobStore",
    () =>
      Effect.gen(function* () {
        const { userId } = yield* openAgent;
        const blobs = memoryBlobStore();
        const task = yield* startTask(userId, { name: "Mac inline attachment" });
        const deviceId = randomUUID();
        yield* registerDevice(userId, { id: deviceId, name: "Studio", ...DEVICE_LAYOUT });

        const started = yield* createAgent(userId, {
          taskId: task.id,
          idempotencyKey: "mac-inline-key",
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          descriptionSnapshot: "# Mac inline attachment\n",
          prompt: null,
          repository: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          payer: AGENT_PAYER.MAC_SIGN_IN,
          machine: AGENT_MACHINE.DEVICE,
          deviceId,
        });

        expect(Option.isSome(started)).toBe(true);

        if (Option.isNone(started)) return;
        const agent = started.value.agent;
        const onMac = runnerSandboxApi();

        const machines = agentMachinesLayer({
          run: () => assert.fail("a Mac's launch runs no sandbox checkout"),
        }).pipe(Layer.provide(onMac.layer));

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(machines),
          Effect.provide(Layer.merge(services(onMac), blobs.layer)),
        );

        const svg = "<svg xmlns='http://www.w3.org/2000/svg'></svg>";
        const written = yield* writtenLine(agent, "Inspect the diagram.");

        const opened = yield* deliveredOpen(sessions, {
          ...written,
          message: [
            { type: "text", text: "Inspect the diagram." },
            {
              type: "image",
              mediaType: "image/svg+xml",
              image: Buffer.from(svg).toString("base64"),
            },
          ],
        });

        expect(opened.outcome).toBe(SESSION_SEND_OUTCOME.ACCEPTED);

        const waiting = yield* deviceAgentLinesWaiting(yield* deviceDb(userId, deviceId));
        expect(waiting.some((line) => line.kind === DEVICE_AGENT_LINE_KIND.FILES)).toBe(true);
        expect(blobs.objects.size).toBe(0);
      }),
  );

  it.effect(
    "when a configured BlobStore rejects staging an inline attachment, the message still reaches the cloud runner via writeFiles",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const blobs = memoryBlobStore();

        const failingStore = Layer.effect(
          BlobStore,
          Effect.map(BlobStore, (inner) => ({
            ...inner,
            put: (pathname: string) =>
              Effect.fail(
                new BlobStoreFailure({
                  operation: BLOB_STORE_OPERATION.PUT,
                  reason: BLOB_STORE_FAILURE.REQUEST,
                  pathnames: [pathname],
                }),
              ),
          })),
        ).pipe(Layer.provide(blobs.layer));

        const { userId, agent } = yield* openAgent;
        const report = "%PDF-1.7 fallback report";

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(Layer.merge(services(api), failingStore)),
        );

        const written = yield* writtenLine(agent, "Read the fallback report.");

        const opened = yield* sessions.open({
          ...written,
          message: [
            { type: "text", text: "Read the fallback report." },
            {
              type: "file",
              mediaType: "application/pdf",
              filename: "fallback.pdf",
              data: Buffer.from(report).toString("base64"),
            },
          ],
        });

        expect(opened.outcome).toBe(SESSION_SEND_OUTCOME.ACCEPTED);

        if (opened.outcome !== SESSION_SEND_OUTCOME.ACCEPTED) return;

        const handed = yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        expect(handed).not.toBe(TURN_HANDOVER.FAILED);

        const uploaded = api.uploads
          .flatMap((files) => [...files.entries()])
          .find(([path]) => path.endsWith("fallback.pdf"));

        expect(uploaded?.[1]).toBe(report);
      }),
  );

  it.effect(
    "a repository agent's sandbox opens with the write token in its clone's command alone, never written into the agent's home or any other command",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { agent, sessions } = yield* repositoryAgent(api);
        const runsAtStart: number[] = [];
        api.hooks.onStart = async () => {
          runsAtStart.push(api.runs.length);
        };

        const opened = yield* deliveredOpen(sessions, yield* writtenLine(agent, "Push a branch."));

        assert.equal(opened.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        const clone = api.runs.findIndex(isClone);
        assert.ok(clone >= 0 && clone < (runsAtStart[0] ?? -1));
        const writeHeader = `Basic ${Buffer.from(`x-access-token:${GITHUB_FIXTURE_INSTALLATION_TOKEN}`).toString("base64")}`;
        const written = api.uploads.flatMap((upload) => [...upload.values()]);
        assert.equal(
          written.some((each) => each.includes(GITHUB_FIXTURE_INSTALLATION_TOKEN)),
          false,
        );
        assert.ok(JSON.stringify(api.runs[clone]?.env).includes(writeHeader));
        assert.equal(api.commands.length, 1);

        const visible = JSON.stringify([
          api.commands,
          api.runs.filter((_, at) => at !== clone),
          api.sandboxes,
        ]);

        assert.equal(visible.includes(GITHUB_FIXTURE_INSTALLATION_TOKEN), false);
        assert.equal(visible.includes(writeHeader), false);
      }),
  );

  it.effect(
    "a host VM agent's sandbox opens on the host from its image, with no fork and no fill, on the VM's own disk, its runner held no Mac's warm window and its GitHub credentials sent sealed into the VM and written into its agent's home, never in a command, a row, a log or a span",
    () =>
      Effect.gen(function* () {
        const logged: string[] = [];
        const spans: Tracer.NativeSpan[] = [];

        const tracer = Tracer.make({
          span: (options) => {
            const span = new Tracer.NativeSpan(options);
            spans.push(span);

            return span;
          },
        });

        const logger = Logger.layer([
          Logger.make((options) => {
            logged.push([options.message].flat().map(String).join(" "));
          }),
        ]);

        const onHostApi = runnerSandboxApi();
        const installation = relayInstallation();
        const host = yield* repositoryAgent(onHostApi, installation, true);

        const onHost = yield* host
          .onHost(deliveredOpen(host.sessions, yield* writtenLine(host.agent, "Push a branch.")))
          .pipe(Effect.provide(logger), Effect.withTracer(tracer));

        const inCloudApi = runnerSandboxApi();
        const cloud = yield* repositoryAgent(inCloudApi);

        const inCloud = yield* deliveredOpen(
          cloud.sessions,
          yield* writtenLine(cloud.agent, "Push a branch."),
        );

        const cloudRunner = inCloudApi.commands.find((command) => command.command === "node");

        const cloudRouting = Option.getOrThrow(
          yield* readAgentRouting(cloud.userId, cloud.agent.id),
        );

        const cloudBearer = cloudRunner?.env[RUNNER_ENV.BEARER];

        const requests = host.mac.seen.map(requestOf);

        const runner = requests.find(
          (request) =>
            request.kind === SANDBOX_REQUEST_KIND.START_COMMAND &&
            request.args.env[RUNNER_ENV.LINES_URL] !== undefined,
        );

        assert.ok(runner?.kind === SANDBOX_REQUEST_KIND.START_COMMAND);

        const hostConfig = yield* launchConfig(
          { agentId: host.agent.id, env: runner.args.env },
          readClaudeCodeConfig,
        );

        assert.ok(cloudRunner !== undefined);

        const cloudConfig = yield* launchConfig(
          { agentId: cloud.agent.id, env: cloudRunner.env },
          readClaudeCodeConfig,
        );

        const hostRouting = Option.getOrThrow(yield* readAgentRouting(host.userId, host.agent.id));
        const hostBearer = runner.args.env[RUNNER_ENV.BEARER];

        const written = requests.flatMap((request) =>
          request.kind === SANDBOX_REQUEST_KIND.WRITE_FILES
            ? request.args.files.map((file) => new TextDecoder().decode(file.contents))
            : [],
        );

        const commands = requests.flatMap((request) =>
          request.kind === SANDBOX_REQUEST_KIND.RUN ||
          request.kind === SANDBOX_REQUEST_KIND.START_COMMAND
            ? [request.args.command.join(" ")]
            : [],
        );

        const [ask] = host.created;
        assert.ok(ask !== undefined);

        const [cloudAsk] = cloud.created;
        assert.ok(cloudAsk !== undefined);

        const listingToken = `ghs_fixture_listing_${installation.id}`;

        const writeHeader = `Basic ${Buffer.from(`x-access-token:${GITHUB_FIXTURE_INSTALLATION_TOKEN}`).toString("base64")}`;

        assert.equal(onHost.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        assert.equal(inCloud.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        assert.equal(ask.provider, SANDBOX_PROVIDER.HOST);
        assert.deepEqual(ask.from, { blank: true });
        assert.ok(!("drive" in ask));
        assert.ok(Option.isSome(yield* hostSandboxNamed(ask.label)));
        assert.equal(hostConfig.warmForMs, undefined);
        assert.equal(hostConfig.executable, "/usr/local/bin/claude");
        assert.equal(
          cloudConfig.executable,
          "/opt/agent/claude-agent-sdk/node_modules/@anthropic-ai/claude-agent-sdk-linux-x64/claude",
        );
        assert.equal(runner.args.env[RUNNER_ENV.CLAUDE_TOKEN], PLAN_TOKEN);
        assert.ok(
          hostBearer !== undefined && hostRouting.runnerTokenHash === runnerTokenDigest(hostBearer),
        );
        assert.ok(runner.args.env[RUNNER_ENV.LINES_URL]?.startsWith(LINES_URL));
        assert.ok(
          commands.every((line) => !line.includes(hostBearer) && !line.includes(LINES_URL)),
        );
        assert.ok(
          written.some(
            (text) =>
              text.includes('[http "https://github.com/"]') &&
              text.includes(`Authorization: ${writeHeader}`),
          ),
        );
        assert.ok(written.includes(GITHUB_FIXTURE_INSTALLATION_TOKEN));
        assert.ok(
          written.some(
            (text) =>
              text.startsWith("#!/usr/bin/env bash") &&
              text.includes(`'-n' '-H' '-u' '${AGENT_USER}'`),
          ),
        );
        assert.equal(cloudRunner?.env[RUNNER_ENV.CLAUDE_TOKEN], PLAN_TOKEN);
        assert.ok(
          cloudBearer !== undefined &&
            cloudRouting.runnerTokenHash === runnerTokenDigest(cloudBearer),
        );
        assert.equal(cloudAsk.provider, undefined);

        const rows = JSON.stringify([
          yield* hostSandboxNamed(ask.label),
          host.mac.seen.map((each) => each.sealed),
        ]);

        const spanned = spans.flatMap((span) =>
          [span.name, ...span.attributes.values()].map(String),
        );

        for (const said of [...commands, rows, ...logged, ...spanned]) {
          for (const secret of [
            GITHUB_FIXTURE_INSTALLATION_TOKEN,
            listingToken,
            writeHeader,
            PLAN_TOKEN,
          ]) {
            assert.ok(!said.includes(secret), said);
          }
        }
      }),
  );

  const gatheringManager = Effect.gen(function* () {
    const api = runnerSandboxApi();
    const blobs = memoryBlobStore();
    const { userId, agent } = yield* openAgent;
    yield* madeManagerInPlace(agent.id);
    const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(Effect.provide(services(api)));
    const opened = yield* deliveredOpen(sessions, yield* writtenLine(agent, "Hello."));
    assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
    yield* runnerTook(agent.id);
    yield* Database.use((db) =>
      db
        .update(messages)
        .set({ turnId: messages.awaitsTurnId })
        .where(eq(messages.conversationId, agent.conversationId)),
    );
    yield* openTurnsEnded(agent);
    const manager = Option.getOrThrow(yield* readAgent(agent.userId, agent.id));
    const published: { readonly turnId: string; readonly how: string }[] = [];

    const queue: TurnQueueService = {
      publish: ({ turnId }, how) =>
        Effect.sync(() => {
          published.push({ turnId, how });

          return TURN_SENT.SENT;
        }),
    };

    const steered = (line: Omit<SteerLine, "clientKey">) =>
      steerAgent(sessions, storeWriter({ tools: CODER_TOOL_SET }), agent.userId, manager, {
        ...line,
        clientKey: randomUUID(),
      }).pipe(
        Effect.provideService(TurnQueue, queue),
        Effect.provide(Layer.merge(services(api), blobs.layer)),
      );

    const reported = (from: Agent, text: string, attachments: SteerLine["attachments"] = []) =>
      steered({
        text,
        attachments,
        sender: agentLineSender(from),
        metadata: { channel: MESSAGE_CHANNEL.AGENT_MESSAGE, origins: [`origin of ${text}`] },
        gathers: true,
      });

    const handed = Effect.gen(function* () {
      const [launch] = api.commands;
      assert.ok(launch !== undefined);

      return (yield* sandboxLaunch(agent.userId, launch)).texts;
    });

    const stored = Database.use((db) =>
      db
        .select({
          sender: messages.senderAgentId,
          awaits: messages.awaitsTurnId,
          metadata: messages.metadata,
          parts: messages.parts,
        })
        .from(messages)
        .where(
          and(eq(messages.conversationId, agent.conversationId), isNotNull(messages.senderAgentId)),
        )
        .orderBy(asc(messages.seq)),
    );

    return {
      manager,
      published,
      steered,
      reported,
      handed,
      stored,
      delivered: sessions
        .deliverTurn(opened.sessionId, agent.conversationId)
        .pipe(Effect.provide(blobs.layer)),
    };
  });

  it.effect(
    "agents' messages to an idle Manager gather behind one delayed delivery, then go to its runner together in order, each keeping its sender, origins, and picture",
    () =>
      Effect.gen(function* () {
        const { published, reported, handed, stored, delivered } = yield* gatheringManager;
        const { agent: first } = yield* openAgent;
        const { agent: second } = yield* openAgent;
        const before = yield* handed;

        yield* reported(first, "The fix is up.");
        yield* reported(second, "The tests are red.", [
          { name: "red.png", mediaType: "image/png", data: ONE_PIXEL_PNG },
        ]);
        yield* reported(first, "The fix is merged.");

        const lines = yield* stored;
        const [turnId] = lines.map((line) => line.awaits);
        assert.deepEqual(yield* handed, before);
        assert.deepEqual(
          published.filter(({ how }) => how !== TURN_PUBLISH.GUARD),
          [{ turnId, how: TURN_PUBLISH.GATHERED }],
        );
        assert.deepEqual(
          lines.map(({ sender, awaits, metadata }) => ({ sender, awaits, metadata })),
          [
            [first.id, "The fix is up."],
            [second.id, "The tests are red."],
            [first.id, "The fix is merged."],
          ].map(([sender, text]) => ({
            sender,
            awaits: turnId,
            metadata: {
              channel: MESSAGE_CHANNEL.AGENT_MESSAGE,
              origins: [`origin of ${text}`],
            },
          })),
        );
        assert.equal(
          lines[1]?.parts.some((part) => part.type === "file"),
          true,
        );

        yield* delivered;
        const texts = (yield* handed).slice(before.length);
        const [picture] = texts.splice(2, 1);
        assert.match(picture ?? "", /^Image red\.png is attachment [0-9a-f-]{36}$/u);
        assert.deepEqual(texts, ["The fix is up.", "The tests are red.", "The fix is merged."]);

        yield* delivered;
        assert.equal((yield* handed).length, before.length + 4);
      }),
  );

  it.effect(
    "a member's message to a Manager gathering agents' messages goes at once behind them, and an agent's message after it waits no more",
    () =>
      Effect.gen(function* () {
        const { manager, published, steered, reported, handed, delivered } =
          yield* gatheringManager;

        const { agent: worker } = yield* openAgent;
        const before = yield* handed;

        yield* reported(worker, "The fix is up.");
        yield* steered({
          text: "Where does this stand?",
          sender: { kind: MESSAGE_SENDER.MEMBER, userId: manager.userId },
        });
        yield* reported(worker, "The fix is merged.");

        const texts = (yield* handed).slice(before.length);
        assert.equal(texts[0], "The fix is up.");
        assert.ok(texts.includes("Where does this stand?"), JSON.stringify(texts));
        assert.equal(texts.at(-1), "The fix is merged.");
        yield* delivered;
        assert.deepEqual((yield* handed).slice(before.length), texts);
        assert.equal(texts.filter((text) => text === "The fix is up.").length, 1);
        assert.equal(published.filter(({ how }) => how === TURN_PUBLISH.GATHERED).length, 1);
      }),
  );

  it.effect(
    "a Manager's runner gone idle after a member's message stays warm for five minutes, and its sandbox stops once the runner ends",
    () =>
      Effect.gen(function* () {
        const { api, target, agent, sessionId, idled, warmForMs } = yield* idledAs(
          AGENT_KIND.MANAGER,
          true,
        );

        yield* TestClock.adjust(Duration.minutes(4));
        const after = keptAfterResponse();
        yield* Effect.andThen(dueSandboxesChecked, after.run).pipe(
          Effect.provide(Layer.merge(api.layer, after.layer)),
        );

        const stoppedAtIdle = api.memory.state.stopped.length;

        const ended = yield* runnerEnded({
          target,
          sessionId,
          sequence: 2,
          reason: RUNNER_END.IDLED,
          launch: yield* runnerLaunchOf(agent.id),
        }).pipe(Effect.provide(services(api)));

        assert.equal(warmForMs, Duration.toMillis(Duration.minutes(5)));
        assert.equal(idled, false);
        assert.equal(stoppedAtIdle, 0);
        assert.equal(ended, RUNNER_ENDED.LEFT);
        assert.equal(api.memory.state.stopped.length, 1);
      }),
  );

  it.effect.each([
    {
      name: "a Manager's turn no member's message opened",
      kind: AGENT_KIND.MANAGER,
      fromMember: false,
    },
    {
      name: "a coding agent's turn a member's message opened",
      kind: AGENT_KIND.CODER,
      fromMember: true,
    },
  ])("a runner gone idle after $name stops its sandbox at once", (row) =>
    Effect.gen(function* () {
      const { api, idled } = yield* idledAs(row.kind, row.fromMember);

      assert.equal(idled, true);
      assert.equal(api.memory.state.stopped.length, 1);
    }),
  );

  it.effect("a host VM agent's runner gone idle stops its VM at once, with no sweep run", () =>
    Effect.gen(function* () {
      const host = yield* repositoryAgent(runnerSandboxApi(), relayInstallation(), true);

      const opened = yield* host.onHost(
        deliveredOpen(host.sessions, yield* writtenLine(host.agent, "Push a branch.")),
      );

      assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
      yield* runnerTook(host.agent.id);
      yield* openTurnsEnded(host.agent);
      const target = { userId: host.userId, conversationId: host.agent.conversationId };

      const idled = yield* host.onHost(
        runnerIdled({ target, sessionId: opened.sessionId, sequence: 1 }).pipe(
          Effect.provide(host.github),
        ),
      );

      const stopped = host.mac.seen
        .map(requestOf)
        .filter((request) => request.kind === SANDBOX_REQUEST_KIND.STOP);

      assert.equal(idled, true);
      assert.equal(stopped.length, 1);
    }),
  );

  it.effect(
    "a host VM agent's session is recorded on the host, and opens its standing VM on the Mac with no create and no cloud call, stops there, and is deleted there",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const host = yield* repositoryAgent(api, relayInstallation(), true);

        const first = yield* host.onHost(
          deliveredOpen(host.sessions, yield* writtenLine(host.agent, "Push a branch.")),
        );

        assert.ok(first.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        yield* runnerTook(host.agent.id);
        yield* openTurnsEnded(host.agent);
        const db = yield* Database;

        const [recorded] = yield* db
          .select()
          .from(agentSessionSandboxTable)
          .where(eq(agentSessionSandboxTable.sessionId, first.sessionId));

        assert.ok(recorded !== undefined);
        assert.equal(recorded.provider, SANDBOX_PROVIDER.HOST);
        assert.ok(Option.isSome(yield* hostSandboxNamed(recorded.instanceId)));
        host.mac.seen.splice(0);
        const target = { userId: host.userId, conversationId: host.agent.conversationId };

        const idled = yield* host.onHost(
          runnerIdled({ target, sessionId: first.sessionId, sequence: 1 }).pipe(
            Effect.provide(host.github),
          ),
        );

        const reopened = yield* host.onHost(
          openAgentSandbox({
            sessionId: first.sessionId,
            agentId: host.agent.id,
            tags: {},
            vcpus: undefined,
            provider: SANDBOX_PROVIDER.HOST,
          }).pipe(Effect.provide(FIXTURE_IMAGE)),
        );

        yield* host.onHost(
          Effect.flatMap(hostVmSandbox, (sandbox) => sandbox.delete(recorded.instanceId)),
        );
        const kinds = host.mac.seen.map((each) => requestOf(each).kind);
        const { state } = api.memory;

        assert.equal(idled, true);
        assert.deepEqual([reopened.sandbox.name, reopened.created], [recorded.instanceId, false]);
        assert.ok(!kinds.includes(SANDBOX_REQUEST_KIND.CREATE));
        assert.ok(kinds.includes(SANDBOX_REQUEST_KIND.STOP));
        assert.equal(kinds.at(-1), SANDBOX_REQUEST_KIND.DELETE);
        assert.deepEqual(
          [state.made, state.resumed, state.stopped, state.deleted, state.touched],
          [[], [], [], [], []],
        );
      }),
  );

  it.effect(
    "a host VM agent is handed its key's public https gateway token itself in its sealed launch, never a gateway only the member's network reaches, and with no other key is refused as unreached",
    () =>
      Effect.gen(function* () {
        assert.deepEqual(yield* gatewayLaunchedOnVm([ON_LAN, ON_INTERNET]), {
          handed: [ON_INTERNET.url, ON_INTERNET.token],
        });
        assert.deepEqual(yield* gatewayLaunchedOnVm([ON_LAN]), {
          refused: KEY_REFUSAL.GATEWAY_UNREACHED,
        });
        assert.deepEqual(yield* gatewayLaunchedOnVm([ON_LOOPBACK]), {
          refused: KEY_REFUSAL.GATEWAY_UNREACHED,
        });
      }),
  );

  it.effect(
    "a host VM agent on a host that reaches its own loopback is handed an http gateway there before a public one behind it, still never one on the member's LAN",
    () =>
      Effect.gen(function* () {
        assert.deepEqual(
          yield* gatewayLaunchedOnVm(
            [ON_LAN, ON_LOOPBACK, ON_INTERNET],
            HOST_REACHING_ITS_LOOPBACK,
            relayInstallation(),
          ),
          { handed: [ON_LOOPBACK.url, ON_LOOPBACK.token] },
        );
      }),
  );

  it.effect(
    "a Manager whose sandbox cannot be created leaves no workspace GitHub token being minted",
    () =>
      Effect.gen(function* () {
        const released = Promise.withResolvers<void>();

        const github = githubReaching([relayInstallation()], undefined, {}, async (sent) => {
          if (!INSTALLATION_READ.test(new URL(sent.url).pathname)) return undefined;
          await released.promise;

          return undefined;
        });

        const refusing = memorySandbox({
          refuse: (call) =>
            call === MEMORY_CALL.CREATE
              ? { status: 403, message: "the create was refused" }
              : undefined,
        });

        const { agent, sessions } = yield* repositoryAgent(
          runnerSandboxApi(),
          relayInstallation(),
          false,
          savePlan,
          Layer.empty,
          refusing.layer,
          github,
        );

        yield* madeManagerInPlace(agent.id, { repository: null });

        yield* Effect.exit(deliveredOpen(sessions, yield* writtenLine(agent, "Triage the inbox.")));

        const minting = github.sent.filter((sent) =>
          INSTALLATION_READ.test(new URL(sent.url).pathname),
        );

        released.resolve();

        assert.deepEqual(
          minting.filter((sent) => sent.signal?.aborted !== true),
          [],
        );
      }),
  );

  it.effect(
    "a second message sent while a new repository agent's sandbox is still cloning starts no runner until the clone is done",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { agent, sessions } = yield* repositoryAgent(api);
        const cloning = Promise.withResolvers<void>();
        const cloned = Promise.withResolvers<void>();
        const startsAtClone: number[] = [];

        api.hooks.onRun = async (env) => {
          if (!isClone({ env })) return;
          startsAtClone.push(api.commands.length);
          cloning.resolve();
          await cloned.promise;
        };

        const first = yield* Effect.forkChild(
          deliveredOpen(sessions, yield* writtenLine(agent, "Push a branch.")),
        );

        yield* Effect.promise(() => cloning.promise);

        const second = yield* Effect.forkChild(
          deliveredOpen(sessions, yield* writtenLine(agent, "And open a pull request.")),
        );

        yield* TestClock.adjust(Duration.seconds(5));

        assert.equal(api.commands.length, 0);

        cloned.resolve();
        yield* Fiber.join(first);
        yield* Fiber.join(second);

        assert.deepEqual(startsAtClone, [0]);
        assert.equal(api.runs.filter(isClone).length, 1);
        assert.ok(api.commands.length > 0);
      }),
  );

  it.effect.each([
    { name: "fails", fails: true },
    { name: "succeeds", fails: false },
  ])(
    "a new repository agent whose clone $name asks for its other repositories' copy only after it",
    (row) =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const asked: string[] = [];

        const copies = Layer.succeed(AgentRepositoryCopies, {
          inBackground: false,
          started: (agentId) => Effect.sync(() => asked.push(agentId) > 0),
        });

        const { agent, sessions } = yield* repositoryAgent(
          api,
          relayInstallation(),
          false,
          savePlan,
          copies,
        );

        const failing = new WeakSet<readonly string[]>();

        api.hooks.onRun = async (env, _command, args) => {
          if (row.fails && isClone({ env })) {
            failing.add(args);
          }
        };

        api.hooks.runExit = (args) => (failing.has(args) ? 1 : 0);

        const opened = yield* Effect.forkChild(
          Effect.exit(deliveredOpen(sessions, yield* writtenLine(agent, "Push a branch."))),
        );

        yield* TestClock.adjust(Duration.minutes(10));
        yield* Fiber.await(opened);

        assert.ok(api.runs.some(isClone));
        assert.deepEqual(asked, row.fails ? [] : [agent.id]);
      }),
  );

  it.effect(
    "a new repository agent with no seed, on a deployment that copies in the background, starts its runner without cloning, its commit identity on the whole sandbox, and leaves its checkout and that checkout's identity to that copy",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const asked: string[] = [];

        const copies = Layer.succeed(AgentRepositoryCopies, {
          inBackground: true,
          started: (agentId) => Effect.sync(() => asked.push(agentId) > 0),
        });

        const { agent, sessions } = yield* repositoryAgent(
          api,
          relayInstallation(),
          false,
          savePlan,
          copies,
        );

        yield* deliveredOpen(sessions, yield* writtenLine(agent, "Push a branch."));

        const handsIdentity = (env: Readonly<Record<string, string>>) =>
          Object.hasOwn(env, CHECKOUT_IDENTITY_VARIABLE.EMAIL);

        expect({
          cloned: api.runs.some(isClone),
          identitySetAtBoot: api.runs
            .filter((run) => handsIdentity(run.env))
            .map((run) => run.args.some((arg) => arg.endsWith("/bootstrap.sh"))),
          identityAwaitsCheckout: api.commands.some(
            (command) =>
              handsIdentity(command.env) &&
              command.cwd === REPOSITORY_SANDBOX_CONTRACT.PATH.CHECKOUT &&
              command.args.some((arg) => arg.includes("until [ -e '/workspace/repository/.git' ]")),
          ),
          asked,
        }).toEqual({
          cloned: false,
          identitySetAtBoot: [true],
          identityAwaitsCheckout: true,
          asked: [agent.id],
        });
      }),
  );

  it.effect(
    "a message sent under Ask while a warm launch on full access holds the lease is never handed to that launch, and goes to one that asks",
    () =>
      Effect.gen(function* () {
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
        api.idleStop();
        sequence.next = 2;
        const warmStart = heldAtStart(api);

        const warming = yield* Effect.forkChild(
          sessions.warm(opened.sessionId, agent.conversationId),
        );

        yield* warmStart.reached;
        yield* updateAgentPermissionModeCommitted(
          yield* memberDb(userId),
          agent.id,
          AGENT_PERMISSION_MODE.ASK,
        );

        const sent = yield* sessions.send(
          opened.sessionId,
          yield* writtenLine(agent, "Now the emails."),
        );

        assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        yield* warmStart.release;
        yield* Fiber.join(warming);
        const warm = api.commands[1];
        assert.ok(warm !== undefined);
        assert.equal((yield* launchConfig(warm, readClaudeCodeConfig)).permissionMode, undefined);
        assert.deepEqual((yield* sandboxLaunch(userId, warm)).texts, []);

        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        const asking = api.commands[2];
        assert.ok(asking !== undefined);

        assert.equal(
          (yield* launchConfig(asking, readClaudeCodeConfig)).permissionMode,
          PERMISSION_MODE.ASK,
        );
        assert.deepEqual((yield* sandboxLaunch(userId, asking)).texts, ["Now the emails."]);
      }),
  );

  it.effect(
    "an agent's first launch, numbered as a line for any launch is, takes no message on full access once the agent asks, and its delivery comes again for a launch that asks",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;

        const sessions = yield* sessionsFor(userId, { next: ANY_LAUNCH }).pipe(
          Effect.provide(services(api)),
        );

        const opened = yield* sessions.open(yield* writtenLine(agent, "Fix the invitations."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        const start = heldAtStart(api);

        const delivering = yield* Effect.forkChild(
          sessions.deliverTurn(opened.sessionId, agent.conversationId),
        );

        yield* start.reached;
        yield* updateAgentPermissionModeCommitted(
          yield* memberDb(userId),
          agent.id,
          AGENT_PERMISSION_MODE.ASK,
        );

        const sent = yield* sessions.send(
          opened.sessionId,
          yield* writtenLine(agent, "Now the emails."),
        );

        assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        yield* start.release;
        const handover = yield* Fiber.join(delivering);
        const first = api.commands[0];
        assert.ok(first !== undefined);
        const config = yield* launchConfig(first, readClaudeCodeConfig);
        assert.deepEqual([config.firstSequence, config.permissionMode], [ANY_LAUNCH, undefined]);
        assert.deepEqual((yield* sandboxLaunch(userId, first)).texts, []);
        assert.equal(handover, TURN_HANDOVER.AWAITED);
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        const asking = api.commands[1];
        assert.ok(asking !== undefined);

        assert.equal(
          (yield* launchConfig(asking, readClaudeCodeConfig)).permissionMode,
          PERMISSION_MODE.ASK,
        );
        assert.deepEqual((yield* sandboxLaunch(userId, asking)).texts, [
          "Fix the invitations.",
          "Now the emails.",
        ]);
      }),
  );

  it.effect(
    "a message written for an idle runner on full access is never handed to it once the agent asks before it reads, and goes to a launch that asks",
    () =>
      Effect.gen(function* () {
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
        const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
        yield* settleRunnerLostTurns(
          writer,
          agent.conversationId,
          yield* Clock.currentTimeMillis,
          TURN_FAILURE.MODEL,
        );

        const sent = yield* sessions.send(
          opened.sessionId,
          yield* writtenLine(agent, "Now the emails."),
        );

        assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        yield* updateAgentPermissionModeCommitted(
          yield* memberDb(userId),
          agent.id,
          AGENT_PERMISSION_MODE.ASK,
        );
        const warm = api.commands[0];
        assert.ok(warm !== undefined);
        assert.deepEqual((yield* sandboxLaunch(userId, warm)).texts, []);
        sequence.next = 2;
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        const asking = api.commands[1];
        assert.ok(asking !== undefined);

        assert.equal(
          (yield* launchConfig(asking, readClaudeCodeConfig)).permissionMode,
          PERMISSION_MODE.ASK,
        );
        assert.deepEqual((yield* sandboxLaunch(userId, asking)).texts, ["Now the emails."]);
      }),
  );

  it.effect(
    "a message whose delivery was acknowledged for a launch on full access goes to a launch that asks once the agent asks before its runner reads",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        const opened = yield* sessions.open(yield* writtenLine(agent, "Fix the invitations."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        const handed = yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        assert.equal(handed, TURN_HANDOVER.HANDED);
        const published: QueuedAgentTurn[] = [];

        const queue: TurnQueueService = {
          publish: (turn) =>
            Effect.sync(() => {
              published.push(turn);

              return TURN_SENT.SENT;
            }),
        };

        yield* changedAgent(yield* memberDb(userId), agent, {
          permissionMode: AGENT_PERMISSION_MODE.ASK,
        }).pipe(Effect.provideService(TurnQueue, queue));

        const first = api.commands[0];
        assert.ok(first !== undefined);
        assert.deepEqual((yield* sandboxLaunch(userId, first)).texts, []);
        assert.deepEqual(
          published.map((turn) => turn.conversationId),
          [agent.conversationId],
        );

        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        const asking = api.commands[1];
        assert.ok(asking !== undefined);

        assert.equal(
          (yield* launchConfig(asking, readClaudeCodeConfig)).permissionMode,
          PERMISSION_MODE.ASK,
        );
        assert.deepEqual((yield* sandboxLaunch(userId, asking)).texts, ["Fix the invitations."]);
      }),
  );

  it.effect(
    "a launch's workspace seed build starts once its turn runs, never while it is queued",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const asked: string[] = [];

        const builds = Layer.succeed(WorkspaceDriveBuilds, {
          started: (workspaceId) => Effect.sync(() => void asked.push(workspaceId)),
        });

        const { userId, agent, sessions, github } = yield* repositoryAgent(
          api,
          relayInstallation(),
          false,
          savePlan,
          builds,
        );

        const sent = yield* writtenLine(agent, "Push a branch.");
        const opened = yield* deliveredOpen(sessions, sent);
        assert.equal(opened.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        const queued = [...asked];

        const launch = api.commands.find((command) => launchBearer(command) !== undefined);
        assert.ok(launch !== undefined);
        const launched = yield* sandboxLaunch(userId, launch);

        const reached = Layer.succeed(NativeAgentSessions, {
          sessions: (_runtime, account) =>
            account === userId ? Option.some(Effect.succeed(sessions)) : Option.none(),
        });

        const post = yield* eventsRoute(reached, Layer.empty, Layer.empty, {
          options: {
            turnStarted: (started) =>
              startedTurnDriveBuilt(started).pipe(
                Effect.provide(Layer.merge(FIXTURE_IMAGE, builds)),
              ),
          },
          github,
        });

        const took = numbered(launched.firstSequence, [
          { type: RUNNER_EVENT.ACCEPTED, uuid: sent.lineId },
        ]);

        assert.equal(yield* post(launched, took), 200);
        assert.deepEqual([queued, asked], [[], [agent.organizationId]]);
      }),
  );

  it.effect(
    "a launch the plan limit refuses waits out its workspace's live seed builder across every round, stays queued while the builder cannot be read, and fails at once without one",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi({ machines: 1 });
        const { userId, agent } = yield* openAgent;

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        const machineMade = (label: string) =>
          Effect.flatMap(Sandbox, (sandbox) =>
            sandbox.create({ label, from: { blank: true }, tags: {}, env: {} }),
          ).pipe(Effect.provide(api.sandboxLayer));

        const builder = yield* machineMade(mintedSeedBuilderName());

        const inSecondRound = Duration.sum(DRIVE_BUILD_BOUNDS.ROUND_LIMIT, Duration.hours(1));

        const startedAt = new Date(
          (yield* Clock.currentTimeMillis) - Duration.toMillis(inSecondRound),
        );

        yield* recordSandboxOwner({
          sandboxName: builder.name,
          organizationId: agent.organizationId,
          agentId: null,
          userId: null,
          createdAt: startedAt,
        });

        const opened = yield* sessions.open(yield* writtenLine(agent, "Push a branch."));
        assert.equal(opened.outcome, SESSION_SEND_OUTCOME.ACCEPTED);

        const queuedTurn = Effect.flatMap(Database, (db) =>
          db
            .select({ status: turns.status, leaseUntil: turns.leaseUntil })
            .from(turns)
            .where(eq(turns.conversationId, agent.conversationId)),
        );

        api.unreadable.add(builder.name);

        const unread = yield* Effect.result(
          sessions.deliverTurn(opened.sessionId, agent.conversationId),
        );

        const [heldUnread] = yield* queuedTurn;

        assert.ok(Result.isFailure(unread) && unread.failure instanceof SandboxUnavailable);
        assert.match(unread.failure.message, /seed builder could not be read/u);
        assert.equal(heldUnread?.status, TURN_STATUS.QUEUED);

        api.unreadable.delete(builder.name);

        const waited = yield* Effect.result(
          sessions.deliverTurn(opened.sessionId, agent.conversationId),
        );

        const [queued] = yield* queuedTurn;

        assert.ok(Result.isFailure(waited) && waited.failure instanceof SandboxUnavailable);
        assert.match(waited.failure.message, /the workspace's seed is still building/u);
        assert.deepEqual(queued, {
          status: TURN_STATUS.QUEUED,
          leaseUntil: new Date(
            startedAt.getTime() +
              Duration.toMillis(
                Duration.times(DRIVE_BUILD_BOUNDS.ROUND_LIMIT, DRIVE_BUILD_BOUNDS.ROUNDS),
              ),
          ),
        });

        yield* Effect.flatMap(Sandbox, (sandbox) => sandbox.delete(builder.name)).pipe(
          Effect.provide(api.sandboxLayer),
        );
        yield* machineMade("someone-elses-machine");

        const refused = yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        assert.equal(refused, TURN_HANDOVER.FAILED);
        assert.equal((yield* newestTurn(agent)).status, TURN_STATUS.FAILED);
        assert.match((yield* newestFailureDetail(agent)) ?? "", /plan limit/u);
      }),
  );

  it.effect(
    "a workspace's new size stops a sandbox whose provider takes sizes and tells its agent, and leaves a plan-sized one alone",
    () =>
      Effect.gen(function* () {
        const { api, agent } = yield* openedIdle;
        const target = { userId: agent.userId, conversationId: agent.conversationId };

        const running = () =>
          api.sandboxes.some((each) => !each.deleted && each.status === "running");

        const moved = (sandboxes: Layer.Layer<SandboxRegistry>) =>
          Effect.gen(function* () {
            const after = keptAfterResponse();

            yield* sandboxesMovedTo(agent.organizationId, 2, 4).pipe(
              Effect.andThen(after.run),
              Effect.provide(Layer.mergeAll(api.layer, sandboxes, after.layer)),
            );
          });

        yield* moved(
          registrySlowed((each) => ({
            ...each,
            capabilities: { ...each.capabilities, sizes: false },
          })).pipe(Layer.provide(api.layer)),
        );

        assert.equal(running(), true);
        assert.equal((yield* readNativeTurnHanded(target)).resized, undefined);

        yield* moved(registrySlowed((each) => each).pipe(Layer.provide(api.layer)));

        assert.equal(running(), false);
        assert.notEqual((yield* readNativeTurnHanded(target)).resized, undefined);
      }),
  );

  it.effect(
    "an agent placed on a second provider opens, runs, and is released there, never reaching the deployment's default",
    () =>
      Effect.gen(function* () {
        const fallback = runnerSandboxApi();
        const placed = runnerSandboxApi();
        const sandboxes = onTwoProviders(fallback, placed);
        const { userId, agent } = yield* openAgent;
        yield* placedOn(agent.id, SANDBOX_PROVIDER.HOST);

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(placed, sandboxes)),
        );

        const opened = yield* deliveredOpen(
          sessions,
          yield* writtenLine(agent, "Fix the invitations."),
        );

        assert.equal(opened.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        assert.ok(placed.commands.length > 0);

        const swept = yield* idledAndReleased(agent).pipe(Effect.provide(sandboxes));

        assert.equal(swept.published, 1);
        assert.ok(placed.sandboxes.length > 0);
        assert.ok(placed.sandboxes.every((each) => each.deleted));
        assert.deepEqual(untouched(fallback), [0, 0, 0, 0, 0]);
      }),
  );

  it.effect(
    "two agents of one workspace on two providers never open from each other's seed, and releasing one leaves the other's sandbox and seed",
    () =>
      Effect.gen(function* () {
        const ownApi = runnerSandboxApi();
        const otherApi = runnerSandboxApi();
        const sandboxes = onTwoProviders(ownApi, otherApi);

        const {
          userId,
          agent: own,
          sessions,
        } = yield* repositoryAgent(
          ownApi,
          relayInstallation(),
          false,
          savePlan,
          Layer.empty,
          sandboxes,
        );

        const taskId = own.taskId;
        assert.ok(taskId !== null);

        const other = Option.getOrThrow(
          yield* createAgent(userId, {
            taskId,
            idempotencyKey: "start-2",
            model: "anthropic/claude-opus-5.5",
            effort: "high",
            descriptionSnapshot: "# Relay\n",
            prompt: null,
            repository: RELAY_FULL_NAME,
            runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          }),
        ).agent;

        yield* placedOn(own.id, SANDBOX_PROVIDER.VERCEL);
        yield* placedOn(other.id, SANDBOX_PROVIDER.HOST);
        const seed = `snap_seed_${randomUUID()}`;
        const seedKey = { provider: SANDBOX_PROVIDER.VERCEL, namespace: "" };

        yield* recordWorkspaceSeed(own.organizationId, {
          ...seedKey,
          baseSnapshotId: FIXTURE_BASE_SNAPSHOT,
          snapshotId: seed,
          builtAt: new Date(yield* Clock.currentTimeMillis),
        });

        for (const each of [own, other]) {
          const opened = yield* deliveredOpen(sessions, yield* writtenLine(each, "Push a branch."));
          assert.equal(opened.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        }

        assert.deepEqual(
          [ownApi.sandboxes, otherApi.sandboxes].map((made) =>
            made.map((each) => each.sourceSnapshotId),
          ),
          [[seed], [undefined]],
        );

        const swept = yield* idledAndReleased(other).pipe(Effect.provide(sandboxes));

        assert.equal(swept.published, 1);
        assert.ok(otherApi.sandboxes.every((each) => each.deleted));
        assert.ok(ownApi.sandboxes.every((each) => !each.deleted));
        assert.deepEqual(
          Option.map(
            yield* workspaceSeedOf(own.organizationId, seedKey),
            (each) => each.snapshotId,
          ),
          Option.some(seed),
        );
        assert.ok(!ownApi.memory.state.goneSnapshots.has(seed));
      }),
  );

  it.effect("the sweep puts an idle sandbox away whose snapshot outlasts half a minute", () =>
    Effect.gen(function* () {
      const { api } = yield* openedIdle;
      yield* TestClock.adjust(Duration.sum(SANDBOX_LEASE_TTL, Duration.minutes(1)));

      const reached = yield* Deferred.make<void>();
      const after = keptAfterResponse();

      const swept = yield* Effect.andThen(dueSandboxesChecked, after.run).pipe(
        Effect.provide(snapshotsSlowly(reached)),
        Effect.provide(Layer.merge(api.layer, after.layer)),
        Effect.forkChild,
      );

      yield* Deferred.await(reached);
      yield* TestClock.adjust(Duration.sum(SLOW_SNAPSHOT, Duration.seconds(1)));
      yield* Fiber.join(swept);

      assert.equal(api.memory.state.snapshots.length, 1);
      assert.ok(api.sandboxes.every((each) => each.deleted));
    }),
  );

  it.effect.each([
    {
      name: "records and deletes the sandbox once its snapshot is taken",
      status: MEMORY_SNAPSHOT_STATUS.READY,
      saved: true,
      later: Duration.minutes(2),
    },
    {
      name: "forgets and releases once its snapshot failed",
      status: MEMORY_SNAPSHOT_STATUS.FAILED,
      saved: false,
      later: Duration.minutes(2),
    },
    {
      name: "forgets and releases a snapshot still being taken past the limit",
      status: MEMORY_SNAPSHOT_STATUS.PENDING,
      saved: false,
      later: Duration.minutes(30),
    },
    {
      name: "forgets and releases a snapshot past the limit that its provider does not list yet",
      status: MEMORY_SNAPSHOT_STATUS.PENDING,
      unlisted: true,
      saved: false,
      later: Duration.minutes(30),
    },
  ])("a put-away whose snapshot outlives the sweep that started it: a later sweep $name", (row) => {
    const armed: DueCheck[] = [];

    return Effect.gen(function* () {
      const { api, sessionId } = yield* openedIdleOn({ snapshotsPending: true });
      yield* TestClock.adjust(Duration.sum(SANDBOX_LEASE_TTL, Duration.minutes(1)));
      const after = keptAfterResponse();
      const polled = yield* Deferred.make<void>();

      const polling = registrySlowed((sandbox) => ({
        ...sandbox,
        snapshotProgress: (name, taking) =>
          Effect.andThen(
            Deferred.succeed(polled, undefined),
            sandbox.snapshotProgress(name, taking),
          ).pipe(
            Effect.map((progress) =>
              row.unlisted === true && progress.status === SNAPSHOT_PROGRESS.TAKING
                ? { ...progress, snapshotId: undefined }
                : progress,
            ),
          ),
      }));

      const swept = Effect.andThen(dueSandboxesChecked, after.run).pipe(
        Effect.provide(polling),
        Effect.provide(Layer.merge(api.layer, after.layer)),
      );

      const first = yield* Effect.forkChild(swept);
      yield* Deferred.await(polled);
      yield* TestClock.adjust(Duration.minutes(5));
      yield* Fiber.join(first);

      const taken = api.memory.state.snapshots.at(-1);
      assert.ok(taken !== undefined);

      const takingAfterFirst = Option.isSome(
        yield* sessionSnapshotTakingOf(sessionId, homeOf(api.memory.service)),
      );

      taken.status = row.status;
      yield* TestClock.adjust(row.later);
      armed.length = 0;
      yield* swept;

      assert.deepEqual(
        {
          takingAfterFirst,
          taking: Option.isSome(
            yield* sessionSnapshotTakingOf(sessionId, homeOf(api.memory.service)),
          ),
          savedAs: Option.getOrUndefined(yield* sessionSandboxOf(sessionId))?.snapshotId,
          deleted: api.sandboxes.every((each) => each.deleted),
          released: api.memory.state.goneSnapshots.has(taken.id),
          idleCheckArmed: armed.map(({ kind }) => kind),
        },
        {
          takingAfterFirst: true,
          taking: false,
          savedAs: row.saved ? taken.id : null,
          deleted: row.saved,
          released: !row.saved,
          idleCheckArmed: row.saved ? [] : [DUE_CHECK_KIND.SANDBOX_IDLE],
        },
      );
    }).pipe(hearingDueChecks(armed));
  });

  it.effect(
    "its last use's check puts an idle sandbox away with no reconcile, after a turn ends",
    () => {
      const armed: DueCheck[] = [];

      return Effect.gen(function* () {
        const { api, agent } = yield* openedIdle;
        const check = armed.findLast(({ kind }) => kind === DUE_CHECK_KIND.SANDBOX_IDLE);
        assert.ok(check !== undefined);

        const [row] = yield* Database.use((db) =>
          db
            .select({ usedAt: agentSandboxTable.usedAt })
            .from(agentSandboxTable)
            .where(eq(agentSandboxTable.sandboxName, check.id)),
        );

        const checkedAt = (dueAt: number) =>
          Effect.gen(function* () {
            yield* TestClock.setTime(dueAt);

            return yield* DUE_CHECK_HANDLERS[DUE_CHECK_KIND.SANDBOX_IDLE].handle(check.id, dueAt);
          }).pipe(Effect.provide(Layer.merge(api.layer, noNetwork)));

        const leaseTtl = Duration.toMillis(SANDBOX_LEASE_TTL);
        yield* turnOpenBehindEnded(agent, TURN_STATUS.RUNNING);
        const whileRunning = yield* checkedAt(check.dueAt);
        const upWhileRunning = api.sandboxes.every((each) => !each.deleted);
        yield* openTurnsEnded(agent);
        const afterTurn = yield* checkedAt(check.dueAt + leaseTtl);
        const afterPutAway = yield* checkedAt(check.dueAt + 2 * leaseTtl);

        assert.equal(check.dueAt, (row?.usedAt.getTime() ?? 0) + leaseTtl);
        assert.deepEqual(
          whileRunning,
          dueCheckMoved(Math.ceil((check.dueAt + 1) / leaseTtl) * leaseTtl),
        );
        assert.equal(upWhileRunning, true);
        assert.deepEqual([afterTurn, afterPutAway], [DUE_CHECK_ACTED, DUE_CHECK_SETTLED]);
        assert.ok(api.sandboxes.every((each) => each.deleted));
      }).pipe(hearingDueChecks(armed));
    },
  );

  it.effect(
    "the sweep does not re-claim a natively paused sandbox on the next sweep until it is used again",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi({ pauses: true });
        const { userId, agent } = yield* openAgent;

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        const opened = yield* deliveredOpen(
          sessions,
          yield* writtenLine(agent, "Fix the invitations."),
        );

        expect(opened.outcome).toBe(SESSION_SEND_OUTCOME.ACCEPTED);

        if (opened.outcome !== SESSION_SEND_OUTCOME.ACCEPTED) return;

        yield* runnerTook(agent.id);
        yield* openTurnsEnded(agent);

        const after = keptAfterResponse();

        const sweep = dueSandboxesChecked
          .pipe(Effect.tap(() => after.run))
          .pipe(Effect.provide(Layer.merge(api.layer, after.layer)));

        yield* TestClock.adjust(Duration.sum(SANDBOX_LEASE_TTL, Duration.minutes(1)));
        expect(yield* sweep).toBe(1);
        expect(api.memory.state.snapshots.length).toBe(0);
        expect(api.sandboxes.every((each) => !each.deleted)).toBe(true);
        expect(api.sandboxes.every((each) => each.status === SANDBOX_STATUS.STOPPED)).toBe(true);

        yield* TestClock.adjust(Duration.minutes(1));
        expect(yield* sweep).toBe(0);

        const sent = yield* sessions.send(
          opened.sessionId,
          yield* writtenLine(agent, "Now the emails."),
        );

        expect(sent.outcome).toBe(SESSION_SEND_OUTCOME.ACCEPTED);
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        yield* runnerTook(agent.id);
        yield* openTurnsEnded(agent);

        yield* TestClock.adjust(Duration.sum(SANDBOX_LEASE_TTL, Duration.minutes(1)));
        expect(yield* sweep).toBe(1);
        expect(api.sandboxes.every((each) => each.status === SANDBOX_STATUS.STOPPED)).toBe(true);

        yield* TestClock.adjust(Duration.minutes(1));
        expect(yield* sweep).toBe(0);
      }),
  );

  it.effect(
    "an idle runner put away on a sandbox that pauses in place is ended first, so it does not wake with the sandbox beside the next launch",
    () =>
      Effect.gen(function* () {
        const { api, agent, sessionId } = yield* openedIdleOn({ pauses: true });
        const after = keptAfterResponse();
        const running = api.commands.filter((command) => command.exitCode === null);

        const stopped = yield* sandboxStoppedIfUnheld({
          userId: agent.userId,
          agentId: agent.id,
          sessionId,
        }).pipe(
          Effect.tap(() => after.run),
          Effect.provide(Layer.merge(api.layer, after.layer)),
        );

        expect(stopped).toBe(true);
        expect(running.length).toBeGreaterThan(0);
        expect(running.filter((command) => command.exitCode === null)).toEqual([]);
      }),
  );

  it.effect(
    "an idle runner on a sandbox whose pause keeps its memory is frozen with its sandbox, and the next message wakes it rather than launching another",
    () =>
      Effect.gen(function* () {
        const placed = runnerSandboxApi({ pauses: true, pauseKeepsMemory: true });

        const sandboxes = onTwoProviders(runnerSandboxApi(), placed, {
          ...memorySandboxEntry(SANDBOX_PROVIDER.SAIL, placed.memory, true),
          sessionOf: (_instance, info) => String(info.createdAt.getTime()),
        });

        const { userId, agent } = yield* openAgent;
        yield* placedOn(agent.id, SANDBOX_PROVIDER.SAIL);

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(placed, sandboxes)),
        );

        const opened = yield* deliveredOpen(
          sessions,
          yield* writtenLine(agent, "Fix the invitations."),
        );

        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        yield* runnerTook(agent.id);
        yield* openTurnsEnded(agent);
        const bearer = Option.getOrThrow(yield* readAgentRouting(userId, agent.id)).runnerTokenHash;

        const idled = yield* runnerIdled({
          target: { userId, conversationId: agent.conversationId },
          sessionId: opened.sessionId,
          sequence: 1,
        }).pipe(Effect.provide(services(placed, sandboxes)));

        const atIdle = {
          idled,
          statuses: placed.sandboxes.map((each) => each.status),
          alive: placed.commands.map((command) => command.exitCode === null),
          bearer: Option.getOrThrow(yield* readAgentRouting(userId, agent.id)).runnerTokenHash,
        };

        yield* TestClock.adjust(Duration.hours(2));

        const sent = yield* sessions.send(
          opened.sessionId,
          yield* writtenLine(agent, "Now the emails."),
        );

        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        const [runner] = placed.commands;
        assert.ok(runner !== undefined);
        const { config } = yield* launchRead(runner, readClaudeCodeConfig);

        assert.notEqual(bearer, null);
        assert.deepEqual(atIdle, {
          idled: true,
          statuses: [SANDBOX_STATUS.STOPPED],
          alive: [true],
          bearer,
        });
        assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        assert.deepEqual(
          placed.sandboxes.map((each) => each.status),
          [SANDBOX_STATUS.RUNNING],
        );
        assert.deepEqual(
          placed.commands.map((command) => command.exitCode === null),
          [true],
        );
        assert.ok((config.warmForMs ?? 0) > Duration.toMillis(Duration.hours(24)));
      }),
  );

  const TEMP_RUN = {
    PACKED: "temp-packed",
    THAWED: "temp-thawed",
    UNPACKED: "temp-unpacked",
  } as const;

  const pausedADay = Effect.gen(function* () {
    yield* Database.use((db) =>
      db
        .update(agentSandboxTable)
        .set({ state: AGENT_SANDBOX_STATE.RELEASED })
        .where(eq(agentSandboxTable.state, AGENT_SANDBOX_STATE.LIVE)),
    );

    const placed = runnerSandboxApi({
      pauses: true,
      pauseKeepsMemory: true,
      snapshotKeepsSource: true,
      snapshotsPending: true,
    });

    const sandboxes = onTwoProviders(runnerSandboxApi(), placed, {
      ...memorySandboxEntry(SANDBOX_PROVIDER.INSTABOX, placed.memory, true),
      pausedSavedAfter: Duration.days(1),
      sessionOf: (_instance, info) => String(info.createdAt.getTime()),
    });

    const { userId, agent } = yield* openAgent;
    yield* placedOn(agent.id, SANDBOX_PROVIDER.INSTABOX);

    const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
      Effect.provide(services(placed, sandboxes)),
    );

    const opened = yield* deliveredOpen(
      sessions,
      yield* writtenLine(agent, "Fix the invitations."),
    );

    assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
    const { sessionId } = opened;
    yield* runnerTook(agent.id);
    yield* openTurnsEnded(agent);

    yield* runnerIdled({
      target: { userId, conversationId: agent.conversationId },
      sessionId,
      sequence: 1,
    }).pipe(Effect.provide(services(placed, sandboxes)));

    const sweptOver = (slowed: ReturnType<typeof registrySlowed>) =>
      Effect.gen(function* () {
        const after = keptAfterResponse();
        yield* Effect.andThen(dueSandboxesChecked, after.run).pipe(
          Effect.provide(slowed),
          Effect.provide(Layer.merge(services(placed, sandboxes), after.layer)),
        );
      });

    const swept = sweptOver(registrySlowed((api) => api));

    const openedOver = (slowed: ReturnType<typeof registrySlowed>) =>
      openAgentSandbox({
        sessionId,
        agentId: agent.id,
        tags: {},
        vcpus: undefined,
        provider: undefined,
      }).pipe(Effect.provide(slowed), Effect.provide(services(placed, sandboxes)));

    const openedElsewhere = openedOver(registrySlowed((api) => api));

    const messaged = Effect.gen(function* () {
      const sent = yield* sessions.send(sessionId, yield* writtenLine(agent, "Now the emails."));
      assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
      yield* sessions.deliverTurn(sessionId, agent.conversationId);
    });

    const messagedRefused = Effect.gen(function* () {
      const sent = yield* sessions.send(sessionId, yield* writtenLine(agent, "Now the emails."));
      assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);

      yield* Database.use((db) =>
        db.update(agentTable).set({ model: "unknown" }).where(eq(agentTable.id, agent.id)),
      );

      return yield* sessions.deliverTurn(sessionId, agent.conversationId);
    });

    const messagedAgain = Effect.gen(function* () {
      const sent = yield* sessions.send(sessionId, yield* writtenLine(agent, "Now the emails."));
      assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);

      return yield* sessions.deliverTurn(sessionId, agent.conversationId);
    });

    const snapshotNow = (status: MemorySnapshotStatus) =>
      Effect.sync(() => {
        const taken = placed.memory.state.snapshots.at(-1);
        assert.ok(taken !== undefined);
        taken.status = status;

        return taken.id;
      });

    const standing = () =>
      placed.sandboxes.map(({ deleted, status }) => (deleted ? "gone" : status));

    const leftAtUnseal: number[] = [];

    placed.hooks.runExit = (args) => {
      if (args.includes("credentials-unsealed")) {
        const { snapshots } = placed.memory.state;
        leftAtUnseal.push(snapshots.filter(({ id }) => !placed.goneSnapshots.has(id)).length);
      }

      return 0;
    };

    const alive = () =>
      placed.memory.state.commands
        .filter((command) => command.detached && command.exit === null)
        .map((command) => command.name);

    const tempRuns = () =>
      placed.runs.flatMap(({ args }) =>
        Object.values(TEMP_RUN).filter((mark) => args.includes(mark)),
      );

    yield* TestClock.adjust(Duration.hours(23));
    yield* swept;
    assert.deepEqual([standing(), tempRuns()], [[SANDBOX_STATUS.STOPPED], []]);
    yield* TestClock.adjust(Duration.hours(2));

    return {
      userId,
      agent,
      sessionId,
      placed,
      sandboxes,
      swept,
      sweptOver,
      openedOver,
      openedElsewhere,
      leftAtUnseal,
      messaged,
      messagedRefused,
      messagedAgain,
      redelivered: sessions.deliverTurn(sessionId, agent.conversationId),
      warmed: sessions.warm(sessionId, agent.conversationId),
      snapshotNow,
      standing,
      alive,
      tempRuns,
    };
  });

  it.effect(
    "a sandbox paused a day is saved, deleted once its snapshot is ready, and made again from it for the next message, and its release deletes the snapshot",
    () =>
      Effect.gen(function* () {
        const at = yield* pausedADay;
        yield* at.swept;
        yield* TestClock.adjust(Duration.minutes(7));
        yield* at.swept;
        const whileSaving = at.standing();
        const saved = yield* at.snapshotNow(MEMORY_SNAPSHOT_STATUS.READY);
        yield* at.swept;
        const onceSaved = { standing: at.standing(), alive: at.alive() };

        yield* at.messaged;

        assert.deepEqual(
          {
            whileSaving,
            onceSaved,
            restored: at.standing(),
            from: at.placed.sandboxes.map((each) => each.sourceSnapshotId).at(-1),
            alive: at.alive(),
            tempRuns: at.tempRuns(),
          },
          {
            whileSaving: [SANDBOX_STATUS.RUNNING],
            onceSaved: { standing: ["gone"], alive: [] },
            restored: ["gone", SANDBOX_STATUS.RUNNING],
            from: saved,
            alive: [at.placed.sandboxes.at(-1)?.name],
            tempRuns: [TEMP_RUN.PACKED, TEMP_RUN.UNPACKED],
          },
        );

        yield* idledAndReleased(at.agent).pipe(Effect.provide(at.sandboxes));
        assert.deepEqual(at.standing(), ["gone", "gone"]);
        assert.ok(at.placed.goneSnapshots.has(saved));
      }),
  );

  it.effect(
    "a sandbox left marked as booting by a dead launch is paused, saved, deleted, and restored, and one whose launch is under way is neither paused nor saved",
    () =>
      Effect.gen(function* () {
        const at = yield* pausedADay;
        yield* at.openedElsewhere;
        const name = at.placed.sandboxes[0]?.name;
        assert.ok(name !== undefined);
        const launchedAt = new Date(yield* Clock.currentTimeMillis);
        yield* recordAgentSandboxBooting(at.agent.id, name, launchedAt);

        yield* TestClock.adjust(Duration.minutes(30));
        yield* at.swept;
        const launching = at.standing();
        yield* TestClock.adjust(Duration.minutes(31));
        yield* at.swept;
        const stale = at.standing();

        yield* TestClock.adjust(Duration.hours(25));
        const wokenAt = new Date(yield* Clock.currentTimeMillis);
        yield* recordAgentSandboxBooting(at.agent.id, name, wokenAt);
        yield* at.swept;
        const packedWhileLaunching = at.tempRuns();

        yield* recordAgentSandboxBooting(at.agent.id, name, launchedAt);
        yield* at.swept;
        yield* TestClock.adjust(Duration.minutes(7));
        const saved = yield* at.snapshotNow(MEMORY_SNAPSHOT_STATUS.READY);
        yield* at.swept;
        const onceSaved = at.standing();
        yield* at.messaged;

        assert.deepEqual(
          {
            launching,
            stale,
            packedWhileLaunching,
            onceSaved,
            restored: at.standing(),
            from: at.placed.sandboxes.map((each) => each.sourceSnapshotId).at(-1),
            tempRuns: at.tempRuns(),
          },
          {
            launching: [SANDBOX_STATUS.RUNNING],
            stale: [SANDBOX_STATUS.STOPPED],
            packedWhileLaunching: [],
            onceSaved: ["gone"],
            restored: ["gone", SANDBOX_STATUS.RUNNING],
            from: saved,
            tempRuns: [TEMP_RUN.PACKED, TEMP_RUN.UNPACKED],
          },
        );
      }),
  );

  it.effect.each([
    { place: "a paused sandbox whose runner is gone", saved: false },
    { place: "a saved sandbox", saved: true },
  ])(
    "a turn held to its plan's reset leaves $place as it was, as does a warm call, and wakes it after the reset",
    ({ saved }) =>
      Effect.gen(function* () {
        const at = yield* pausedADay;
        const name = at.placed.sandboxes[0]?.name;
        assert.ok(name !== undefined);

        if (saved) {
          yield* at.swept;
          yield* TestClock.adjust(Duration.minutes(7));
          yield* at.snapshotNow(MEMORY_SNAPSHOT_STATUS.READY);
          yield* at.swept;
        } else {
          yield* forgetAgentRunnerRecord(at.userId, at.sessionId, name);
        }

        const idle = at.standing();
        const resetsAt = (yield* Clock.currentTimeMillis) + Duration.toMillis(Duration.hours(3));
        yield* limitReached(at.userId, resetsAt);

        const handed = yield* at.messagedAgain;
        const refused = at.standing();
        yield* at.warmed;
        const warmed = at.standing();

        yield* TestClock.adjust(Duration.hours(4));
        yield* at.redelivered;

        assert.deepEqual(
          { idle, handed, refused, warmed, after: at.standing().at(-1) },
          {
            idle: [saved ? "gone" : SANDBOX_STATUS.STOPPED],
            handed: TURN_HANDOVER.WAITING,
            refused: idle,
            warmed: idle,
            after: SANDBOX_STATUS.RUNNING,
          },
        );
      }),
  );

  it.effect(
    "a sandbox woken for a launch its model refuses is not left marked as booting, and is paused again",
    () =>
      Effect.gen(function* () {
        const at = yield* pausedADay;

        const name = at.placed.sandboxes[0]?.name;
        assert.ok(name !== undefined);
        yield* forgetAgentRunnerRecord(at.agent.userId, at.sessionId, name);

        const handed = yield* at.messagedRefused;

        const [row] = yield* Database.use((db) =>
          db
            .select({ bootingSince: agentSandboxTable.bootingSince })
            .from(agentSandboxTable)
            .where(eq(agentSandboxTable.sandboxName, name)),
        );

        const woken = at.standing();
        yield* TestClock.adjust(Duration.minutes(10));
        yield* at.swept;

        assert.deepEqual(
          { handed, row, woken, after: at.standing() },
          {
            handed: TURN_HANDOVER.FAILED,
            row: { bootingSince: null },
            woken: [SANDBOX_STATUS.RUNNING],
            after: [SANDBOX_STATUS.STOPPED],
          },
        );
      }),
  );

  it.effect(
    "an agent messaged while its paused sandbox is being saved runs on that sandbox, which no later sweep deletes",
    () =>
      Effect.gen(function* () {
        const at = yield* pausedADay;
        yield* at.swept;
        yield* at.messaged;
        yield* at.snapshotNow(MEMORY_SNAPSHOT_STATUS.READY);
        yield* TestClock.adjust(Duration.minutes(7));
        yield* at.swept;

        assert.deepEqual(
          { standing: at.standing(), alive: at.alive(), tempRuns: at.tempRuns() },
          {
            standing: [SANDBOX_STATUS.RUNNING],
            alive: [at.placed.sandboxes[0]?.name],
            tempRuns: [TEMP_RUN.PACKED, TEMP_RUN.THAWED],
          },
        );
      }),
  );

  it.effect.each([
    { recorded: "is recorded", refused: false },
    { recorded: "could not be recorded", refused: true },
  ])(
    "an open during a save deletes the snapshot, whose id $recorded, before any credential can be written",
    ({ refused }) =>
      Effect.gen(function* () {
        const at = yield* pausedADay;
        const sql = yield* SqlClient.SqlClient;

        if (refused) {
          yield* sql`create function refuse_id() returns trigger language plpgsql as $$ begin raise exception 'refused'; end $$`;
          yield* sql`create trigger refuse_id before update on agent_session_sandbox for each row when (new.taking_snapshot_id is not null) execute function refuse_id()`;
        }

        yield* at.swept;

        if (refused) yield* sql`drop function refuse_id cascade`;

        const refusing = registrySlowed((api) => ({
          ...api,
          deleteSnapshot: () => Effect.fail(new SandboxUnavailable({ detail: "not deleted" })),
        }));

        const failure = yield* Effect.flip(at.openedOver(refusing));
        assert.ok(failure instanceof SandboxUnavailable && failure.retryable === true);
        const whileKept = [...at.leftAtUnseal];
        yield* at.openedElsewhere;

        assert.deepEqual(
          { whileKept, once: at.leftAtUnseal, standing: at.standing(), tempRuns: at.tempRuns() },
          {
            whileKept: [],
            once: [0, 0],
            standing: [SANDBOX_STATUS.RUNNING],
            tempRuns: [TEMP_RUN.PACKED, TEMP_RUN.THAWED],
          },
        );
      }),
  );

  it.effect(
    "an open that can never delete a save's snapshot works once the snapshot has finished",
    () =>
      Effect.gen(function* () {
        const at = yield* pausedADay;

        const refusing = registrySlowed((api) => ({
          ...api,
          deleteSnapshot: () => Effect.fail(new SandboxUnavailable({ detail: "not deleted" })),
        }));

        yield* at.swept;
        yield* Effect.flip(at.openedOver(refusing));
        const saved = yield* at.snapshotNow(MEMORY_SNAPSHOT_STATUS.READY);
        yield* TestClock.adjust(Duration.minutes(7));
        yield* at.sweptOver(refusing);
        yield* at.openedOver(refusing);

        assert.deepEqual(
          {
            standing: at.standing(),
            from: at.placed.sandboxes.map((each) => each.sourceSnapshotId).at(-1),
          },
          { standing: ["gone", SANDBOX_STATUS.RUNNING], from: saved },
        );
      }),
  );

  it.effect("an open of a sandbox that failed during its save waits for the snapshot", () =>
    Effect.gen(function* () {
      const at = yield* pausedADay;
      yield* at.swept;
      const [source] = at.placed.memory.state.sandboxes.values();
      assert.ok(source !== undefined);
      source.failed = true;
      const whilePending = yield* Effect.flip(at.openedElsewhere);
      const saved = yield* at.snapshotNow(MEMORY_SNAPSHOT_STATUS.READY);
      yield* at.openedElsewhere;

      assert.ok(whilePending instanceof SandboxEnding);
      assert.deepEqual(
        {
          standing: at.standing(),
          from: at.placed.sandboxes.map((each) => each.sourceSnapshotId).at(-1),
        },
        { standing: ["gone", SANDBOX_STATUS.RUNNING], from: saved },
      );
    }),
  );

  it.effect("a sandbox whose sudo log cannot be cleared is not saved", () =>
    Effect.gen(function* () {
      const at = yield* pausedADay;
      at.placed.hooks.runExit = (args) => (args.includes("sudo-log-cleared") ? 1 : 0);
      yield* at.swept;
      assert.deepEqual(at.placed.memory.state.snapshots, []);
    }),
  );

  it.effect(
    "a snapshot still being made after half an hour is deleted before its sandbox's seal is lifted",
    () =>
      Effect.gen(function* () {
        const at = yield* pausedADay;
        yield* at.swept;
        yield* TestClock.adjust(Duration.minutes(31));
        yield* at.swept;

        assert.deepEqual(
          { left: at.leftAtUnseal, standing: at.standing() },
          { left: [0, 0], standing: [SANDBOX_STATUS.STOPPED] },
        );
      }),
  );

  it.effect(
    "a sandbox made again from its save has no deadline, and the sweep still pauses it",
    () =>
      Effect.gen(function* () {
        const at = yield* pausedADay;
        yield* at.swept;
        yield* at.snapshotNow(MEMORY_SNAPSHOT_STATUS.READY);
        yield* TestClock.adjust(Duration.minutes(7));
        yield* at.swept;
        yield* at.openedElsewhere;

        const deadlines = [...at.placed.memory.state.sandboxes.values()].map(
          (each) => each.expiresAt,
        );

        yield* TestClock.adjust(Duration.days(3));
        yield* at.swept;

        assert.equal(deadlines.at(-1), Infinity);
        assert.deepEqual(at.standing(), ["gone", SANDBOX_STATUS.STOPPED]);
      }),
  );

  it.effect(
    "an open between a save's cleared credentials and its snapshot waits for the snapshot to start, then undoes the save",
    () =>
      Effect.gen(function* () {
        const at = yield* pausedADay;
        const reached = yield* Deferred.make<void>();
        const sweeping = yield* Effect.forkChild(at.sweptOver(snapshotsSlowly(reached)));
        yield* Deferred.await(reached);
        const opening = yield* Effect.forkChild(at.openedElsewhere);
        yield* TestClock.adjust(Duration.seconds(30));
        const whileStarting = { opened: opening.pollUnsafe() !== undefined, ran: at.tempRuns() };
        yield* TestClock.adjust(SLOW_SNAPSHOT);
        yield* Fiber.join(sweeping);

        while (opening.pollUnsafe() === undefined) yield* TestClock.adjust(SESSION_CLAIM.POLL);
        const { created } = yield* Fiber.join(opening);
        yield* at.snapshotNow(MEMORY_SNAPSHOT_STATUS.READY);
        yield* TestClock.adjust(Duration.minutes(7));
        yield* at.swept;

        assert.deepEqual(
          { whileStarting, created, standing: at.standing(), tempRuns: at.tempRuns() },
          {
            whileStarting: { opened: false, ran: [TEMP_RUN.PACKED] },
            created: false,
            standing: [SANDBOX_STATUS.STOPPED],
            tempRuns: [TEMP_RUN.PACKED, TEMP_RUN.THAWED],
          },
        );
      }),
  );

  it.effect("a sandbox opened as the sweep finds its save failed is left running", () =>
    Effect.gen(function* () {
      const at = yield* pausedADay;
      const context = yield* Effect.context<DatabaseServices | SandboxRegistry>();
      const opening = Effect.provide(at.openedElsewhere, context);
      yield* at.swept;
      yield* at.snapshotNow(MEMORY_SNAPSHOT_STATUS.FAILED);
      yield* TestClock.adjust(Duration.minutes(7));

      yield* at.sweptOver(
        registrySlowed((api) => ({
          ...api,
          snapshotProgress: (name, taking) =>
            Effect.tap(api.snapshotProgress(name, taking), () => Effect.ignore(opening)),
        })),
      );

      assert.deepEqual(
        { standing: at.standing(), tempRuns: at.tempRuns() },
        {
          standing: [SANDBOX_STATUS.RUNNING],
          tempRuns: [TEMP_RUN.PACKED, TEMP_RUN.THAWED],
        },
      );
    }),
  );

  it.effect(
    "a sandbox that cannot be paused after its save failed is paused by the next sweep",
    () =>
      Effect.gen(function* () {
        const at = yield* pausedADay;
        yield* at.swept;
        yield* at.snapshotNow(MEMORY_SNAPSHOT_STATUS.FAILED);
        yield* TestClock.adjust(Duration.minutes(7));

        yield* at.sweptOver(
          registrySlowed((api) => ({
            ...api,
            pause: () => Effect.fail(new SandboxUnavailable({ detail: "the pause was refused" })),
          })),
        );
        const unpaused = at.standing();
        yield* at.swept;

        assert.deepEqual(
          [unpaused, at.standing()],
          [[SANDBOX_STATUS.RUNNING], [SANDBOX_STATUS.STOPPED]],
        );
      }),
  );

  it.effect.each([
    { failing: "snapshot fails", packs: true },
    { failing: "/tmp cannot be packed", packs: false },
  ])(
    "a sandbox whose $failing is paused again, kept, and logged, and is not saved again for a day",
    ({ packs }) =>
      Effect.gen(function* () {
        const at = yield* pausedADay;
        const PACK_REFUSED = 16;

        at.placed.hooks.runExit = (args) =>
          !packs && args.includes(TEMP_RUN.PACKED) ? PACK_REFUSED : 0;
        yield* at.swept;

        const failed = packs ? yield* at.snapshotNow(MEMORY_SNAPSHOT_STATUS.FAILED) : undefined;
        yield* TestClock.adjust(Duration.minutes(7));
        const logged: string[] = [];

        const logger = Logger.layer([
          Logger.make((options) => {
            logged.push([options.message].flat().map(String).join(" "));
          }),
        ]);

        yield* at.swept.pipe(Effect.provide(logger));
        yield* TestClock.adjust(Duration.hours(23));
        yield* at.swept;
        const kept = { standing: at.standing(), tempRuns: at.tempRuns() };
        yield* TestClock.adjust(Duration.hours(2));
        yield* at.swept;

        assert.deepEqual(kept, {
          standing: [SANDBOX_STATUS.STOPPED],
          tempRuns: [TEMP_RUN.PACKED, TEMP_RUN.THAWED],
        });
        assert.ok(logged.includes("an idle sandbox's save failed, and the sandbox is kept"));
        assert.ok(failed === undefined || at.placed.goneSnapshots.has(failed));
        assert.deepEqual(at.tempRuns(), [TEMP_RUN.PACKED, TEMP_RUN.THAWED, TEMP_RUN.PACKED]);
      }),
  );

  it.effect(
    "a paused sandbox that cannot be reached to save keeps its runner, which takes the next message alone",
    () =>
      Effect.gen(function* () {
        const at = yield* pausedADay;
        const { name } = at.placed.sandboxes[0] ?? assert.fail("no sandbox was made");
        const routing = readAgentRouting(at.userId, at.agent.id);
        const { runnerTokenHash: bearer } = Option.getOrThrow(yield* routing);
        at.placed.unreadable.add(name);
        yield* at.swept;
        at.placed.unreadable.delete(name);
        assert.ok(bearer !== null);
        assert.equal(Option.getOrThrow(yield* routing).runnerTokenHash, bearer);
        yield* at.messaged;

        assert.deepEqual(
          { standing: at.standing(), alive: at.alive(), launched: at.placed.commands.length },
          { standing: [SANDBOX_STATUS.RUNNING], alive: [name], launched: 1 },
        );
      }),
  );

  it.effect("a runner stopped for a save keeps no bearer when its record cannot be forgotten", () =>
    Effect.gen(function* () {
      const at = yield* pausedADay;
      const sql = yield* SqlClient.SqlClient;
      yield* sql`create function refuse_forget() returns trigger language plpgsql as $$ begin raise exception 'refused'; end $$`;
      yield* sql`create trigger refuse_forget before delete on agent_runner_record for each row execute function refuse_forget()`;
      yield* at.swept;
      yield* sql`drop function refuse_forget cascade`;
      const routing = Option.getOrThrow(yield* readAgentRouting(at.userId, at.agent.id));
      assert.equal(routing.runnerTokenHash, null);
    }),
  );

  it.effect(
    "an open that cannot undo a save leaves it to the next open, which undoes it before the agent runs",
    () =>
      Effect.gen(function* () {
        const at = yield* pausedADay;
        yield* at.swept;
        const failing = [TEMP_RUN.THAWED, "credentials-unsealed"];

        at.placed.hooks.runExit = (args) => {
          if (failing[0] === undefined || !args.includes(failing[0])) return 0;
          failing.shift();

          return 1;
        };

        assert.ok(Exit.isFailure(yield* Effect.exit(at.messaged)));
        assert.ok(Exit.isFailure(yield* Effect.exit(at.messaged)));
        yield* at.messaged;

        assert.deepEqual(
          { standing: at.standing(), alive: at.alive(), tempRuns: at.tempRuns() },
          {
            standing: [SANDBOX_STATUS.RUNNING],
            alive: [at.placed.sandboxes[0]?.name],
            tempRuns: [TEMP_RUN.PACKED, TEMP_RUN.THAWED, TEMP_RUN.THAWED, TEMP_RUN.THAWED],
          },
        );
      }),
  );

  it.effect(
    "a sandbox whose runner cannot be retired gives up its place among those to save for a day",
    () =>
      Effect.gen(function* () {
        const at = yield* pausedADay;
        const db = yield* Database;
        yield* db.delete(turns).where(eq(turns.conversationId, at.agent.conversationId));

        const due = Effect.gen(function* () {
          const since = (yield* Clock.currentTimeMillis) - Duration.toMillis(Duration.days(1));

          return yield* pausedAgentSandboxesUnused(
            { provider: SANDBOX_PROVIDER.INSTABOX, namespace: "" },
            new Date(since),
            1,
          );
        });

        const before = yield* due;
        yield* at.swept;
        const after = yield* due;
        yield* TestClock.adjust(Duration.days(1));

        assert.deepEqual(
          [before, after, yield* due].map((each) => each.length),
          [1, 0, 1],
        );
        assert.deepEqual([at.standing(), at.tempRuns()], [[SANDBOX_STATUS.STOPPED], []]);
      }),
  );

  it.effect.each([SANDBOX_STATUS.STARTING, SANDBOX_STATUS.STOPPING])(
    "a message to a frozen runner whose sandbox reads as %s wakes it rather than launching another",
    (status) =>
      Effect.gen(function* () {
        const placed = runnerSandboxApi({ pauses: true, pauseKeepsMemory: true });

        const sandboxes = onTwoProviders(runnerSandboxApi(), placed, {
          ...memorySandboxEntry(SANDBOX_PROVIDER.SAIL, placed.memory, true),
          sessionOf: (_instance, info) => String(info.createdAt.getTime()),
        });

        const { userId, agent } = yield* openAgent;
        yield* placedOn(agent.id, SANDBOX_PROVIDER.SAIL);

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(placed, sandboxes)),
        );

        const opened = yield* deliveredOpen(
          sessions,
          yield* writtenLine(agent, "Fix the invitations."),
        );

        expect.assert(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        yield* runnerTook(agent.id);
        yield* openTurnsEnded(agent);

        yield* runnerIdled({
          target: { userId, conversationId: agent.conversationId },
          sessionId: opened.sessionId,
          sequence: 1,
        }).pipe(Effect.provide(services(placed, sandboxes)));

        const midway = registrySlowed((sandbox) => ({
          ...sandbox,
          get: (name) =>
            Effect.map(sandbox.get(name), (listed) =>
              listed?.status === SANDBOX_STATUS.STOPPED ? { ...listed, status } : listed,
            ),
        })).pipe(Layer.provide(sandboxes));

        const during = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(placed, Layer.merge(sandboxes, midway))),
        );

        const sent = yield* during.send(
          opened.sessionId,
          yield* writtenLine(agent, "Now the emails."),
        );

        yield* during.deliverTurn(opened.sessionId, agent.conversationId);

        expect(sent.outcome).toBe(SESSION_SEND_OUTCOME.ACCEPTED);
        expect(placed.commands.map((command) => command.exitCode)).toEqual([null]);
      }),
  );

  it.effect(
    "a message its plan's limit refuses leaves a frozen runner's sandbox paused and its last use unchanged, as do a warm call and a retry, and one after the reset wakes it",
    () =>
      Effect.gen(function* () {
        const placed = runnerSandboxApi({ pauses: true, pauseKeepsMemory: true });

        const sandboxes = onTwoProviders(runnerSandboxApi(), placed, {
          ...memorySandboxEntry(SANDBOX_PROVIDER.SAIL, placed.memory, true),
          sessionOf: (_instance, info) => String(info.createdAt.getTime()),
        });

        const { userId, agent } = yield* openAgent;
        yield* placedOn(agent.id, SANDBOX_PROVIDER.SAIL);

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(placed, sandboxes)),
        );

        const opened = yield* deliveredOpen(
          sessions,
          yield* writtenLine(agent, "Fix the invitations."),
        );

        expect.assert(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        yield* runnerTook(agent.id);
        yield* openTurnsEnded(agent);

        yield* runnerIdled({
          target: { userId, conversationId: agent.conversationId },
          sessionId: opened.sessionId,
          sequence: 1,
        }).pipe(Effect.provide(services(placed, sandboxes)));

        const resetsAt = (yield* Clock.currentTimeMillis) + Duration.toMillis(Duration.hours(3));

        yield* limitReached(userId, resetsAt);

        const standing = Effect.gen(function* () {
          const rows = yield* Database.use((db) =>
            db
              .select({ usedAt: agentSandboxTable.usedAt })
              .from(agentSandboxTable)
              .where(eq(agentSandboxTable.agentId, agent.id))
              .orderBy(asc(agentSandboxTable.sandboxName)),
          );

          return { rows, statuses: placed.sandboxes.map((each) => each.status) };
        });

        const idle = yield* standing;
        yield* TestClock.adjust(Duration.hours(2));

        const line = yield* writtenLine(agent, "Read the checks.");
        const refused = yield* sessions.send(opened.sessionId, line);

        expect(refused).toMatchObject({
          outcome: SESSION_SEND_OUTCOME.FAILED,
          planRefusal: PLAN_REFUSAL.LIMIT_REACHED,
          planResetsAt: resetsAt,
        });
        expect(idle.statuses).toEqual([SANDBOX_STATUS.STOPPED]);
        expect(yield* standing).toEqual(idle);

        yield* sessions.warm(opened.sessionId, agent.conversationId);
        expect(yield* standing).toEqual(idle);

        const retried = yield* sessions.retry(opened.sessionId, line);
        expect(retried).toMatchObject({ planRefusal: PLAN_REFUSAL.LIMIT_REACHED });
        expect(yield* standing).toEqual(idle);

        yield* TestClock.adjust(Duration.hours(2));

        const sent = yield* sessions.send(
          opened.sessionId,
          yield* writtenLine(agent, "Read the checks again."),
        );

        expect(sent.outcome).toBe(SESSION_SEND_OUTCOME.ACCEPTED);
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        expect((yield* standing).statuses).toEqual([SANDBOX_STATUS.RUNNING]);
      }),
  );

  const reportLine = (agent: Agent) =>
    Effect.map(
      writtenLine(agent, "Read the report."),
      (line): SessionMessage => ({
        ...line,
        message: [
          { type: "text", text: "Read the report." },
          {
            type: "file",
            mediaType: "application/pdf",
            filename: "report.pdf",
            data: Buffer.from("%PDF-1.7").toString("base64"),
          },
        ],
      }),
    );

  const queuedTurnStarted = (agent: Agent) =>
    Effect.gen(function* () {
      const attempt = yield* runnerLaunchOf(agent.id);
      const startedAt = new Date(yield* Clock.currentTimeMillis);

      yield* Database.use((db) =>
        db
          .update(turns)
          .set({ status: TURN_STATUS.RUNNING, attempt, startedAt })
          .where(
            and(
              eq(turns.conversationId, agent.conversationId),
              eq(turns.status, TURN_STATUS.QUEUED),
            ),
          ),
      );
    });

  const frozenIdle = Effect.gen(function* () {
    const placed = runnerSandboxApi({ pauses: true, pauseKeepsMemory: true });

    const sandboxes = onTwoProviders(runnerSandboxApi(), placed, {
      ...memorySandboxEntry(SANDBOX_PROVIDER.SAIL, placed.memory, true),
      sessionOf: (_instance, info) => String(info.createdAt.getTime()),
    });

    const { userId, agent } = yield* openAgent;
    yield* placedOn(agent.id, SANDBOX_PROVIDER.SAIL);

    const sessionsOver = (slowed: (api: SandboxService) => SandboxService) =>
      sessionsFor(userId, { next: 0 }).pipe(
        Effect.provide(
          services(
            placed,
            Layer.merge(sandboxes, registrySlowed(slowed).pipe(Layer.provide(sandboxes))),
          ),
        ),
      );

    const sessions = yield* sessionsOver((api) => api);

    const opened = yield* deliveredOpen(
      sessions,
      yield* writtenLine(agent, "Fix the invitations."),
    );

    assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
    const { sessionId } = opened;
    yield* runnerTook(agent.id);
    yield* openTurnsEnded(agent);

    yield* runnerIdled({
      target: { userId, conversationId: agent.conversationId },
      sessionId,
      sequence: 1,
    }).pipe(Effect.provide(services(placed, sandboxes)));

    const [frozen] = placed.commands;
    assert.ok(frozen !== undefined);
    assert.deepEqual(
      placed.sandboxes.map((each) => each.status),
      [SANDBOX_STATUS.STOPPED],
    );

    yield* TestClock.adjust(Duration.minutes(1));

    return { placed, userId, agent, sessionId, sessionsOver, frozen };
  });

  it.effect(
    "messages to a frozen runner are accepted while its sandbox is still waking, and the runner reads them in order once their files are written",
    () =>
      Effect.gen(function* () {
        const { placed, userId, agent, sessionId, sessionsOver, frozen } = yield* frozenIdle;
        const waking = yield* Deferred.make<void>();
        const wake = yield* Deferred.make<void>();
        const readBeforeFiles: (readonly string[])[] = [];
        const writtenPaths: string[] = [];
        const database = yield* Effect.context<DatabaseServices>();
        const texts = Effect.map(sandboxLaunch(userId, frozen), (launched) => launched.texts);

        const sessions = yield* sessionsOver((api) => ({
          ...api,
          resume: (name) =>
            Deferred.succeed(waking, undefined).pipe(
              Effect.andThen(Deferred.await(wake)),
              Effect.andThen(api.resume(name)),
            ),
          writeFiles: (place, files) =>
            texts.pipe(
              Effect.provide(database),
              Effect.orDie,
              Effect.tap((read) =>
                Effect.sync(() => {
                  readBeforeFiles.push(read);
                  writtenPaths.push(...files.map((file) => file.path));
                }),
              ),
              Effect.andThen(api.writeFiles(place, files)),
            ),
        }));

        const first = yield* sessions.send(sessionId, yield* reportLine(agent));

        const second = yield* sessions.send(
          sessionId,
          yield* writtenLine(agent, "Now the emails."),
        );

        const wokenBySends = yield* Deferred.isDone(waking);

        const delivering = yield* Effect.forkChild(
          sessions.deliverTurn(sessionId, agent.conversationId),
        );

        yield* Deferred.await(waking);
        const third = yield* sessions.send(sessionId, yield* writtenLine(agent, "Then the tests."));
        const beforeWake = yield* texts;
        yield* Deferred.succeed(wake, undefined);
        const handover = yield* Fiber.join(delivering);

        assert.deepEqual(
          [first, second, third].map((sent) => sent.outcome),
          Array.from({ length: 3 }, () => SESSION_SEND_OUTCOME.ACCEPTED),
        );
        assert.equal(wokenBySends, false);
        assert.deepEqual(beforeWake, []);
        assert.ok(writtenPaths.some((path) => path.endsWith("report.pdf")));
        assert.deepEqual(
          readBeforeFiles.filter((read) => read.length > 0),
          [],
        );
        assert.equal(handover, TURN_HANDOVER.AWAITED);
        const read = (yield* texts).join("\n");

        const places = ["Read the report.", "Now the emails.", "Then the tests."].map((words) =>
          read.indexOf(words),
        );

        assert.ok(places.every((place) => place >= 0));
        assert.deepEqual(
          places,
          places.toSorted((one, other) => one - other),
        );
        assert.deepEqual(
          placed.commands.map((command) => command.exitCode),
          [null],
        );
      }),
  );

  const WAKE = { FAILS: "fails to wake", HANGS: "does not wake in time", GONE: "is gone" } as const;

  it.effect.each(Object.values(WAKE))(
    "a message to a frozen runner whose sandbox %s is delivered to one new runner",
    (outcome) =>
      Effect.gen(function* () {
        const { placed, userId, agent, sessionId, sessionsOver, frozen } = yield* frozenIdle;
        const waking = yield* Deferred.make<void>();
        let wakes = 0;

        const sessions = yield* sessionsOver((api) => ({
          ...api,
          resume: (name) =>
            Effect.suspend(() => {
              wakes += 1;

              if (wakes > 1 || outcome === WAKE.GONE) return api.resume(name);

              return Effect.andThen(
                Deferred.succeed(waking, undefined),
                outcome === WAKE.HANGS
                  ? Effect.never
                  : Effect.fail(new SandboxUnavailable({ retryable: true, detail: "no answer" })),
              );
            }),
        }));

        const sent = yield* sessions.send(sessionId, yield* writtenLine(agent, "Now the emails."));

        if (outcome === WAKE.GONE) {
          for (const { name } of placed.sandboxes) yield* placed.memory.service.delete(name);
        }

        const delivering = yield* Effect.forkChild(
          sessions.deliverTurn(sessionId, agent.conversationId),
        );

        if (outcome === WAKE.HANGS) {
          yield* Deferred.await(waking);
          yield* TestClock.adjust(CODER.WAKE_REACH);
        }

        const handover = yield* Fiber.join(delivering);
        const goneSession = outcome === WAKE.GONE ? frozen.sandboxSessionId : undefined;

        const [taking, ...others] = placed.commands.filter(
          (command) => command.exitCode === null && command.sandboxSessionId !== goneSession,
        );

        assert.ok(taking !== undefined);
        const launched = yield* sandboxLaunch(userId, taking);

        assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        assert.notEqual(handover, TURN_HANDOVER.FAILED);
        assert.deepEqual(others, []);
        assert.notEqual(taking, frozen);
        assert.equal(launched.texts.filter((text) => text.includes("Now the emails.")).length, 1);
      }),
  );

  it.effect.each([
    { name: "a send that finds the runner lease free", busy: false },
    { name: "a send that finds the runner lease held", busy: true },
  ])("a frozen runner whose plan changed is replaced before it reads $name", ({ busy }) =>
    Effect.gen(function* () {
      const { placed, userId, agent, sessionId, sessionsOver, frozen } = yield* frozenIdle;
      const sessions = yield* sessionsOver((api) => api);
      yield* savePlanSealedWith(userId, RING, "renewed-plan-token");
      const sending = sessions.send(sessionId, yield* writtenLine(agent, "Now the emails."));
      const sent = yield* busy ? holdingRunner(agent.id, sending) : sending;
      yield* sessions.deliverTurn(sessionId, agent.conversationId);

      const living = placed.commands.filter((command) => command.exitCode === null);
      assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
      assert.equal(living.length, 1);
      assert.notEqual(living[0], frozen);
      assert.equal(living[0]?.env[RUNNER_ENV.CLAUDE_TOKEN], "renewed-plan-token");
    }),
  );

  it.effect(
    "a message to a started turn whose runner is frozen wakes it with the earlier message's files written before either is read",
    () =>
      Effect.gen(function* () {
        const { placed, userId, agent, sessionId, sessionsOver, frozen } = yield* frozenIdle;
        const database = yield* Effect.context<DatabaseServices>();
        const texts = Effect.map(sandboxLaunch(userId, frozen), (launched) => launched.texts);
        const readAtReport: (readonly string[])[] = [];

        const sessions = yield* sessionsOver((api) => ({
          ...api,
          writeFiles: (place, files) =>
            texts.pipe(
              Effect.provide(database),
              Effect.orDie,
              Effect.tap((read) =>
                Effect.sync(() => {
                  if (files.some((file) => file.path.endsWith("report.pdf"))) {
                    readAtReport.push(read);
                  }
                }),
              ),
              Effect.andThen(api.writeFiles(place, files)),
            ),
        }));

        yield* sessions.send(sessionId, yield* reportLine(agent));
        yield* queuedTurnStarted(agent);
        const sent = yield* sessions.send(sessionId, yield* writtenLine(agent, "Now the emails."));
        const read = (yield* texts).join("\n");

        assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        assert.deepEqual(readAtReport, [[]]);
        assert.ok(read.includes("Read the report."));
        assert.ok(read.indexOf("Read the report.") < read.indexOf("Now the emails."));
        assert.deepEqual(
          placed.commands.map((command) => command.exitCode),
          [null],
        );
      }),
  );

  it.effect(
    "a frozen runner whose plan changed during a started turn is kept, and reads the turn's next message",
    () =>
      Effect.gen(function* () {
        const { placed, userId, agent, sessionId, sessionsOver, frozen } = yield* frozenIdle;
        const sessions = yield* sessionsOver((api) => api);
        yield* sessions.send(sessionId, yield* writtenLine(agent, "Read the checks."));
        yield* queuedTurnStarted(agent);
        yield* savePlanSealedWith(userId, RING, "renewed-plan-token");
        const sent = yield* sessions.send(sessionId, yield* writtenLine(agent, "Now the emails."));
        const routing = Option.getOrThrow(yield* readAgentRouting(userId, agent.id));
        const read = (yield* sandboxLaunch(userId, frozen)).texts.join("\n");

        assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        assert.notEqual(routing.runnerTokenHash, null);
        assert.ok(read.includes("Now the emails."));
        assert.deepEqual(
          placed.commands.map((command) => command.exitCode),
          [null],
        );
        assert.deepEqual(
          placed.sandboxes.map((each) => each.status),
          [SANDBOX_STATUS.RUNNING],
        );
      }),
  );

  it.effect(
    "a frozen runner that comes back after a started turn's wake was given up still reads the message",
    () =>
      Effect.gen(function* () {
        const { placed, userId, agent, sessionId, sessionsOver, frozen } = yield* frozenIdle;

        const sessions = yield* sessionsOver((api) => ({
          ...api,
          resume: () =>
            Effect.fail(new SandboxUnavailable({ retryable: true, detail: "no answer" })),
        }));

        yield* sessions.send(sessionId, yield* writtenLine(agent, "Read the checks."));
        yield* queuedTurnStarted(agent);
        const sent = yield* sessions.send(sessionId, yield* writtenLine(agent, "Now the emails."));

        for (const { name } of placed.sandboxes) yield* placed.memory.service.resume(name);
        const routing = Option.getOrThrow(yield* readAgentRouting(userId, agent.id));
        const read = (yield* sandboxLaunch(userId, frozen)).texts.join("\n");

        assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        assert.notEqual(routing.runnerTokenHash, null);
        assert.ok(read.includes("Now the emails."));
      }),
  );

  it.effect(
    "a woken runner whose waiting files are not written is ended at once, and another launch takes its message",
    () =>
      Effect.gen(function* () {
        const { placed, userId, agent, sessionId, sessionsOver, frozen } = yield* frozenIdle;
        let refused = 0;

        const sessions = yield* sessionsOver((api) => ({
          ...api,
          writeFiles: (place, files) =>
            Effect.suspend(() => {
              if (refused > 0 || !files.some((file) => file.path.endsWith("report.pdf"))) {
                return api.writeFiles(place, files);
              }

              refused += 1;

              return Effect.fail(new SandboxUnavailable({ retryable: true, detail: "no answer" }));
            }),
        }));

        yield* sessions.send(sessionId, yield* reportLine(agent));

        const failed = yield* Effect.exit(sessions.deliverTurn(sessionId, agent.conversationId));
        const readByWoken = (yield* sandboxLaunch(userId, frozen)).texts;
        const endedAtFailure = frozen.exitCode !== null;
        yield* sessions.deliverTurn(sessionId, agent.conversationId);
        const living = placed.commands.filter((command) => command.exitCode === null);
        const [taking] = living;
        assert.ok(taking !== undefined);

        assert.ok(Exit.isFailure(failed));
        assert.equal(refused, 1);
        assert.deepEqual(readByWoken, []);
        assert.equal(endedAtFailure, true);
        assert.equal(living.length, 1);
        assert.notEqual(taking, frozen);
        assert.match((yield* sandboxLaunch(userId, taking)).texts.join("\n"), /Read the report\./);
      }),
  );

  it.effect(
    "a turn lost while its sandbox was paused in place leaves no runner beside the one its next turn launches",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi({ pauses: true });
        const { userId, agent } = yield* openAgent;

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        const opened = yield* deliveredOpen(
          sessions,
          yield* writtenLine(agent, "Fix the invitations."),
        );

        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        yield* runnerTook(agent.id);

        const attempt = yield* runnerLaunchOf(agent.id);
        const startedAt = new Date(yield* Clock.currentTimeMillis);
        yield* Database.use((db) =>
          db
            .update(turns)
            .set({ status: TURN_STATUS.RUNNING, attempt, startedAt })
            .where(eq(turns.conversationId, agent.conversationId)),
        );

        for (const { name } of api.sandboxes) yield* api.memory.service.pause(name);

        yield* TestClock.adjust(Duration.hours(1));
        const lost = yield* reconciledBeforeWrite(agent).pipe(Effect.provide(services(api)));
        expect(lost.length).toBe(1);
        expect(yield* newestFailureDetail(agent)).toBe(
          "the agent's runner stopped before its turn ended: its sandbox was paused or stopped",
        );

        yield* sessions.send(opened.sessionId, yield* writtenLine(agent, "Carry on."));
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        expect(api.commands.map((command) => command.exitCode === null)).toEqual([false, true]);
      }),
  );

  it.effect("the sweep stops re-claiming a sandbox that was already paused before the sweep", () =>
    Effect.gen(function* () {
      const { api } = yield* openedIdleOn({ pauses: true });
      api.idleStop();

      const after = keptAfterResponse();

      const sweep = dueSandboxesChecked
        .pipe(Effect.tap(() => after.run))
        .pipe(Effect.provide(Layer.merge(api.layer, after.layer)));

      yield* TestClock.adjust(Duration.sum(SANDBOX_LEASE_TTL, Duration.minutes(1)));
      expect(yield* sweep).toBe(1);

      yield* TestClock.adjust(Duration.minutes(1));
      expect(yield* sweep).toBe(0);
    }),
  );

  it.effect(
    "an agent without a repository makes its working folder again when its put-away sandbox comes back for its next turn",
    () =>
      Effect.gen(function* () {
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
        yield* runnerTook(agent.id);
        const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
        yield* settleRunnerLostTurns(
          writer,
          agent.conversationId,
          yield* Clock.currentTimeMillis,
          TURN_FAILURE.MODEL,
        );
        yield* TestClock.adjust(Duration.sum(SANDBOX_LEASE_TTL, Duration.minutes(1)));
        const after = keptAfterResponse();

        yield* Effect.andThen(dueSandboxesChecked, after.run).pipe(
          Effect.provide(Layer.merge(api.layer, after.layer)),
        );

        expect(api.sandboxes.every((each) => each.deleted)).toBe(true);
        const before = api.runs.length;

        const sent = yield* sessions.send(
          opened.sessionId,
          yield* writtenLine(agent, "Now the emails."),
        );

        expect(sent.outcome).toBe(SESSION_SEND_OUTCOME.ACCEPTED);
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        expect(api.commands.length).toBe(2);
        expect(
          api.runs
            .slice(before)
            .some((run) => run.args.join(" ").includes("mkdir -p /workspace/repository")),
        ).toBe(true);
      }),
  );

  it.effect.each([
    { name: "deletes", held: false, deleted: true },
    { name: "leaves, while a terminal holds it,", held: true, deleted: false },
  ])("the sweep $name at its next run a sandbox its put-away saved but could not delete", (row) =>
    Effect.gen(function* () {
      const { api, sessionId } = yield* openedIdle;
      yield* TestClock.adjust(Duration.sum(SANDBOX_LEASE_TTL, Duration.minutes(1)));
      const after = keptAfterResponse();
      const provided = Layer.merge(api.layer, after.layer);

      const undeleting = registrySlowed((sandbox) => ({
        ...sandbox,
        delete: () =>
          Effect.fail(new SandboxUnavailable({ retryable: true, detail: "the delete timed out" })),
      }));

      const swept = Effect.andThen(dueSandboxesChecked, after.run);

      yield* swept.pipe(Effect.provide(undeleting), Effect.provide(provided));
      const undeleted = api.sandboxes.filter((each) => !each.deleted).length;

      if (row.held) {
        yield* withRecordedSandbox(sessionId, (name) =>
          recordedSandboxBeat(name, { kind: AGENT_SANDBOX_BEAT_KIND.TERMINAL, holder: "terminal" }),
        ).pipe(Effect.provide(provided));
      }

      yield* TestClock.adjust(Duration.minutes(1));
      yield* swept.pipe(Effect.provide(provided));

      assert.deepEqual(
        {
          undeleted,
          snapshots: api.memory.state.snapshots.length,
          deleted: api.sandboxes.every((each) => each.deleted),
        },
        { undeleted: 1, snapshots: 1, deleted: row.deleted },
      );
    }),
  );

  it.effect(
    "a delete that finds the runner busy is checked again and deletes once it is free",
    () =>
      Effect.gen(function* () {
        const { api, agent } = yield* openedIdle;
        yield* TestClock.adjust(Duration.sum(SANDBOX_LEASE_TTL, Duration.minutes(1)));
        const after = keptAfterResponse();
        const provided = Layer.merge(api.layer, after.layer);

        const undeleting = registrySlowed((sandbox) => ({
          ...sandbox,
          delete: () =>
            Effect.fail(
              new SandboxUnavailable({ retryable: true, detail: "the delete timed out" }),
            ),
        }));

        yield* Effect.andThen(dueSandboxesChecked, after.run).pipe(
          Effect.provide(undeleting),
          Effect.provide(provided),
        );

        const name = api.sandboxes.find((each) => !each.deleted)?.name;
        assert.ok(name !== undefined);
        const now = yield* Clock.currentTimeMillis;
        const holder = randomUUID();
        const until = new Date(now + Duration.toMillis(Duration.minutes(1)));
        assert.ok(yield* claimAgentRunnerLease(agent.id, holder, new Date(now), until));

        const checked = SANDBOX_DELETE_CHECK.handle(name, now).pipe(
          Effect.provide(provided),
          Effect.provide(noNetwork),
        );

        const busy = yield* checked;
        assert.ok(busy.outcome === DUE_CHECK_OUTCOME.MOVED);
        assert.ok(busy.dueAt > now && busy.dueAt <= until.getTime());

        yield* releaseAgentRunnerLease(agent.id, holder);
        assert.equal((yield* checked).outcome, DUE_CHECK_OUTCOME.ACTED);
        assert.ok(api.sandboxes.every((each) => each.deleted));
      }),
  );

  it.effect("the sweep leaves a sandbox running that was used after the sweep claimed it", () =>
    Effect.gen(function* () {
      const { api, sessionId } = yield* openedIdle;
      yield* TestClock.adjust(Duration.sum(SANDBOX_LEASE_TTL, Duration.minutes(1)));
      const after = keptAfterResponse();

      const provided = Layer.merge(api.layer, after.layer);
      const due = yield* sandboxChecksDue.pipe(Effect.provide(provided));
      yield* withRecordedSandbox(sessionId, (name) => touchAgentSandbox(name)).pipe(
        Effect.provide(api.layer),
      );
      yield* sandboxChecksRun(due).pipe(Effect.provide(provided));
      yield* after.run;

      assert.equal(api.memory.state.snapshots.length, 0);
      assert.ok(api.sandboxes.some((each) => !each.deleted));
    }),
  );

  it.effect.each(
    [TURN_STATUS.QUEUED, TURN_STATUS.RUNNING].flatMap((status) =>
      Object.values(PUT_AWAY_BY).map((by) => ({ status, by })),
    ),
  )(
    "$by leaves a sandbox up while its agent has a $status turn behind a newer ended one",
    ({ status, by }) =>
      Effect.gen(function* () {
        const { api, agent, sessionId } = yield* openedIdle;
        yield* TestClock.adjust(Duration.sum(SANDBOX_LEASE_TTL, Duration.minutes(1)));
        const after = keptAfterResponse();
        const provided = Layer.merge(api.layer, after.layer);

        if (by !== PUT_AWAY_BY.SWEEP_CLAIMED_FIRST) yield* turnOpenBehindEnded(agent, status);

        if (by === PUT_AWAY_BY.LET_GO) {
          yield* sandboxStoppedIfUnheld({
            userId: agent.userId,
            agentId: agent.id,
            sessionId,
          }).pipe(Effect.provide(provided));
        } else {
          const due = yield* sandboxChecksDue.pipe(Effect.provide(provided));

          if (by === PUT_AWAY_BY.SWEEP_CLAIMED_FIRST) yield* turnOpenBehindEnded(agent, status);
          yield* sandboxChecksRun(due).pipe(Effect.provide(provided));
        }

        yield* after.run;

        assert.deepEqual(
          {
            snapshots: api.memory.state.snapshots.length,
            up: api.sandboxes.some((each) => !each.deleted),
          },
          { snapshots: 0, up: true },
        );
      }),
  );

  it.effect.each(
    [true, false].flatMap((pauseKeepsMemory) =>
      [true, false].map((started) => ({
        pauseKeepsMemory,
        started,
        name: `a ${started ? "started" : "queued"} turn, its runner ${pauseKeepsMemory ? "frozen" : "ended"} with the sandbox`,
      })),
    ),
  )(
    "the sweep pauses a sandbox whose agent waits on a usage limit, and its reset brings both back: $name",
    ({ pauseKeepsMemory, started }) =>
      Effect.gen(function* () {
        const placed = runnerSandboxApi({ pauses: true, pauseKeepsMemory });

        const sandboxes = onTwoProviders(runnerSandboxApi(), placed, {
          ...memorySandboxEntry(SANDBOX_PROVIDER.INSTABOX, placed.memory, true),
          sessionOf: (_instance, info) => String(info.createdAt.getTime()),
        });

        const { userId, agent } = yield* openAgent;
        yield* placedOn(agent.id, SANDBOX_PROVIDER.INSTABOX);
        const provided = services(placed, sandboxes);
        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(Effect.provide(provided));
        const line = yield* writtenLine(agent, "Fix the invitations.");
        const opened = yield* deliveredOpen(sessions, line);
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        const target = { userId, conversationId: agent.conversationId };
        const until = new Date((yield* Clock.currentTimeMillis) + 5 * 60 * 60 * 1000);
        const latest = yield* latestTurnsOfReached([agent.conversationId]);
        const turnId = latest.get(agent.conversationId)?.id;
        assert.ok(turnId !== undefined);

        if (started) {
          yield* runnerTook(agent.id);
          const attempt = yield* runnerLaunchOf(agent.id);
          const startedAt = new Date(yield* Clock.currentTimeMillis);
          yield* Database.use((db) =>
            db
              .update(turns)
              .set({ status: TURN_STATUS.RUNNING, attempt, startedAt })
              .where(eq(turns.id, turnId)),
          );
          assert.equal(yield* holdTurn(target, { turnId, until }), true);
        } else {
          assert.deepEqual(yield* holdQueuedTurns(target, until, 60_000, true), [turnId]);
        }

        const swept = Effect.gen(function* () {
          const after = keptAfterResponse();
          yield* Effect.andThen(dueSandboxesChecked, after.run).pipe(
            Effect.provide(Layer.merge(provided, after.layer)),
          );
        });

        const standing = () => placed.sandboxes.map((each) => each.status);
        const alive = () => placed.commands.filter((command) => command.exitCode === null).length;

        yield* TestClock.adjust(Duration.sum(SANDBOX_LEASE_TTL, Duration.seconds(1)));
        yield* swept;
        assert.deepEqual(
          [standing(), alive()],
          [[SANDBOX_STATUS.STOPPED], pauseKeepsMemory ? 1 : 0],
        );
        assert.equal((yield* newestTurn(agent)).status, TURN_STATUS.PAUSED);

        yield* TestClock.setTime(until.getTime());
        const released = Option.getOrThrow(yield* releaseWaitedTurn(turnId, until, true));
        assert.equal(released.status, started ? TURN_STATUS.RUNNING : TURN_STATUS.QUEUED);

        if (started) {
          const retried = yield* sessions.retry(opened.sessionId, line);
          assert.equal(retried.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        } else {
          yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        }

        yield* TestClock.adjust(Duration.sum(SANDBOX_LEASE_TTL, Duration.minutes(1)));
        yield* swept;
        assert.deepEqual([standing(), alive()], [[SANDBOX_STATUS.RUNNING], 1]);
      }),
  );

  it.effect(
    "a chat beat that lands while the end-of-turn snapshot runs leaves a sandbox its snapshot keeps running put away",
    () =>
      Effect.gen(function* () {
        const { api, agent, sessionId } = yield* openedIdleOn({ snapshotKeepsSource: true });

        const reached = yield* Deferred.make<void>();
        const after = keptAfterResponse();
        const provided = Layer.merge(api.layer, after.layer);
        const beat = { kind: AGENT_SANDBOX_BEAT_KIND.CHAT, holder: "panel" };

        const putAway = yield* sandboxStoppedIfUnheld({
          userId: agent.userId,
          agentId: agent.id,
          sessionId,
        }).pipe(
          Effect.provide(snapshotsSlowly(reached)),
          Effect.provide(provided),
          Effect.forkChild,
        );

        yield* Deferred.await(reached);
        yield* withRecordedSandbox(sessionId, (name) => recordedSandboxBeat(name, beat)).pipe(
          Effect.andThen(after.run),
          Effect.provide(provided),
        );
        yield* TestClock.adjust(Duration.sum(SLOW_SNAPSHOT, Duration.seconds(1)));

        assert.equal(yield* Fiber.join(putAway), true);
        assert.equal(api.memory.state.snapshots.length, 1);
        assert.ok(api.sandboxes.every((each) => each.deleted));
      }),
  );

  it.effect("an open chat's fresh beat leaves its cloud sandbox to be put away at turn end", () =>
    Effect.gen(function* () {
      const { api, agent, sessionId } = yield* openedIdle;
      const after = keptAfterResponse();
      const provided = Layer.merge(api.layer, after.layer);
      const beat = { kind: AGENT_SANDBOX_BEAT_KIND.CHAT, holder: "panel" };

      yield* withRecordedSandbox(sessionId, (name) => recordedSandboxBeat(name, beat)).pipe(
        Effect.andThen(after.run),
        Effect.provide(provided),
      );

      const stopped = yield* sandboxStoppedIfUnheld({
        userId: agent.userId,
        agentId: agent.id,
        sessionId,
      }).pipe(
        Effect.tap(() => after.run),
        Effect.provide(provided),
      );

      assert.equal(stopped, true);
      assert.equal(api.memory.state.snapshots.length, 1);
    }),
  );

  it.effect(
    "a host VM put away while the store cannot say whether a chat holds it is not recorded as put away",
    () =>
      Effect.gen(function* () {
        const { agent, sessions, mac, onHost, github } = yield* repositoryAgent(
          runnerSandboxApi(),
          relayInstallation(),
          true,
        );

        const opened = yield* onHost(
          deliveredOpen(sessions, yield* writtenLine(agent, "Check the relay.")),
        );

        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        yield* runnerTook(agent.id);
        yield* openTurnsEnded(agent);
        yield* TestClock.adjust(Duration.seconds(1));
        const db = yield* Database;

        const [vm] = yield* db
          .select()
          .from(agentSandboxTable)
          .where(eq(agentSandboxTable.agentId, agent.id));

        assert.ok(vm !== undefined);
        let unread = 0;

        const down = Effect.fail(
          new SqlError({ reason: new UnknownError({ cause: new Error("down"), message: "down" }) }),
        );

        const holdsUnreadOncePaused: typeof db = Object.setPrototypeOf(
          {
            select: (...fields: Parameters<typeof db.select>) => {
              const readsHold = Object.keys(fields[0] ?? {}).join() === "sandboxName";

              if (!readsHold || mac.vms.get(vm.sandboxName) === SANDBOX_VM_STATE.RUNNING) {
                return db.select(...fields);
              }

              unread += 1;

              return { from: () => ({ where: () => down }) };
            },
          },
          db,
        );

        const stopped = yield* onHost(
          sandboxStoppedIfUnheld({
            userId: agent.userId,
            agentId: agent.id,
            sessionId: opened.sessionId,
          }).pipe(Effect.provideService(Database, holdsUnreadOncePaused), Effect.provide(github)),
        );

        const [after] = yield* db
          .select()
          .from(agentSandboxTable)
          .where(eq(agentSandboxTable.agentId, agent.id));

        expect({ stopped, unread }).toEqual({ stopped: false, unread: 1 });
        expect(after?.usedAt).toEqual(vm.usedAt);
      }),
  );

  it.effect(
    "a host VM agent's queued turn whose Mac goes offline before its launch waits, and launches once the Mac is back",
    () =>
      Effect.gen(function* () {
        const { userId, agent, sessions, mac, onHost, github } = yield* repositoryAgent(
          runnerSandboxApi(),
          relayInstallation(),
          true,
        );

        const opened = yield* sessions.open(yield* writtenLine(agent, "Check the relay."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        yield* TestClock.adjust(Duration.millis(MAC_PRESENCE.FRESH_MS + 1));

        const handover = yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        const { deviceId } = agent;
        assert.ok(deviceId != null);
        const waiting = yield* turnsWaitingOnDevice(userId, deviceId);

        const reached = Layer.succeed(NativeAgentSessions, {
          sessions: (_runtime, account) =>
            account === userId ? Option.some(Effect.succeed(sessions)) : Option.none(),
        });

        yield* onHost(
          Effect.gen(function* () {
            yield* hostWriteCarriedOn(
              routedSessions,
              userId,
              deviceId,
              () => Effect.void,
              beatDevice(yield* deviceDb(userId, deviceId)),
            );
            yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
          }).pipe(
            Effect.provide(
              Layer.mergeAll(
                reached,
                github,
                Layer.succeed(TurnQueue, { publish: () => Effect.succeed(TURN_SENT.SENT) }),
              ),
            ),
          ),
        );

        const launches = mac.seen
          .map(requestOf)
          .filter((request) => request.kind === SANDBOX_REQUEST_KIND.START_COMMAND);

        expect(handover).toBe(TURN_HANDOVER.WAITING);
        expect(waiting).toHaveLength(1);
        expect(yield* turnsWaitingOnDevice(userId, deviceId)).toEqual([]);
        expect(launches).toHaveLength(1);
        expect(yield* newestTurn(agent)).toMatchObject({ status: TURN_STATUS.QUEUED });
      }),
  );

  it.effect(
    "sending to a host VM agent whose Mac is offline fails as device away without reporting an error",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();

        const { agent, sessions, onHost } = yield* repositoryAgent(api, relayInstallation(), true);

        const opened = yield* onHost(
          deliveredOpen(sessions, yield* writtenLine(agent, "Check the relay.")),
        );

        expect(opened.outcome).toBe(SESSION_SEND_OUTCOME.ACCEPTED);

        if (opened.outcome !== SESSION_SEND_OUTCOME.ACCEPTED) return;

        yield* TestClock.adjust(Duration.millis(MAC_PRESENCE.FRESH_MS + 1));

        const reported: string[] = [];

        const recorder = ErrorReporter.make(({ cause }) => {
          reported.push(String(cause));
        });

        const sent = yield* sessions
          .send(opened.sessionId, yield* writtenLine(agent, "Still there?"))
          .pipe(Effect.provideService(ErrorReporter.CurrentErrorReporters, new Set([recorder])));

        expect(sent).toMatchObject({
          outcome: SESSION_SEND_OUTCOME.FAILED,
          runtimeRefusal: RUNTIME_REFUSAL.DEVICE_AWAY,
        });
        expect(reported).toEqual([]);
      }),
  );

  it.effect(
    "a message with an attached file sent while a put-away snapshot holds the lease is accepted and delivered with its file on the next launch",
    () =>
      Effect.gen(function* () {
        const { api, agent, sessionId } = yield* openedIdle;
        const reached = yield* Deferred.make<void>();
        const after = keptAfterResponse();
        const provided = Layer.merge(api.layer, after.layer);

        const putAway = yield* sandboxStoppedIfUnheld({
          userId: agent.userId,
          agentId: agent.id,
          sessionId,
        }).pipe(
          Effect.provide(snapshotsSlowly(reached)),
          Effect.provide(provided),
          Effect.forkChild,
        );

        yield* Deferred.await(reached);

        const sessions = yield* sessionsFor(agent.userId, { next: 2 }).pipe(
          Effect.provide(services(api)),
        );

        const report = "%PDF-1.4\nquarterly";
        const written = yield* writtenLine(agent, "Read the report.");
        const reported: string[] = [];

        const recorder = ErrorReporter.make(({ cause }) => {
          reported.push(String(cause));
        });

        const sending = yield* Effect.forkChild(
          sessions
            .send(sessionId, {
              ...written,
              message: [
                { type: "text", text: "Read the report." },
                {
                  type: "file",
                  mediaType: "application/pdf",
                  filename: "report.pdf",
                  data: Buffer.from(report).toString("base64"),
                },
              ],
            })
            .pipe(Effect.provideService(ErrorReporter.CurrentErrorReporters, new Set([recorder]))),
        );

        yield* TestClock.adjust(Duration.sum(SLOW_SNAPSHOT, Duration.seconds(1)));

        const [stopped, sent] = yield* Effect.all([Fiber.join(putAway), Fiber.join(sending)]);
        expect(stopped).toBe(true);
        expect(sent.outcome).toBe(SESSION_SEND_OUTCOME.ACCEPTED);
        expect(reported).toEqual([]);

        yield* sessions.deliverTurn(sessionId, agent.conversationId);
        const resumed = api.commands[1];
        expect(resumed).toBeDefined();

        if (resumed === undefined) return;

        const uploaded = api.uploads
          .flatMap((files) => [...files.entries()])
          .find(([path]) => path.endsWith("/2-report.pdf"));

        expect(uploaded?.[1]).toBe(report);
        expect((yield* sandboxLaunch(agent.userId, resumed)).texts[0]).toContain(
          "Read the report.",
        );
      }),
  );

  const handedWords = (agent: Agent) =>
    Effect.gen(function* () {
      const rows = yield* Database.use((db) =>
        db
          .select({ text: runnerLine.text })
          .from(runnerLine)
          .where(eq(runnerLine.agentId, agent.id))
          .orderBy(asc(runnerLine.seq)),
      );

      return pulledInputLines(rows.map((row) => row.text)).flatMap((line) =>
        line.type === INPUT_LINE.MESSAGE
          ? [
              line.content
                .flatMap((block) => (block.type === "text" ? [block.text] : []))
                .join("\n"),
            ]
          : [],
      );
    });

  it.effect(
    "a pinned memory a cloud session's prompt left out, as when its read failed, is handed on the second turn alone, since the first line is queued before the prompt is built",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;
        yield* rememberMemory(
          yield* memberDb(userId),
          agent.organizationId,
          "Use pnpm, never npm.",
          undefined,
          undefined,
          WORKSPACE_MEMORIES,
          undefined,
          true,
        );
        const told = "Pinned memories changed: + Use pnpm, never npm.";

        const sessions = yield* sessionsFor(userId, { next: 0 }, () =>
          Effect.succeed({
            text: INSTRUCTIONS,
            held: { rules: [], workingStyle: WORKING_STYLE_DEFAULT },
          }),
        ).pipe(Effect.provide(services(api)));

        const opened = yield* deliveredOpen(
          sessions,
          yield* writtenLine(agent, "Fix the invitations."),
        );

        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);

        const sentNext = (words: string) =>
          Effect.gen(function* () {
            yield* runnerTook(agent.id);
            yield* openTurnsEnded(agent);
            const line = yield* writtenLine(agent, words);

            return (yield* sessions.send(opened.sessionId, line)).outcome;
          });

        expect(yield* sentNext("Now the emails.")).toBe(SESSION_SEND_OUTCOME.ACCEPTED);
        expect(yield* sentNext("And the reminders.")).toBe(SESSION_SEND_OUTCOME.ACCEPTED);

        const handed = yield* handedWords(agent);

        expect(handed.map((words) => words.split(told).length - 1)).toEqual([0, 1, 0]);
      }),
  );

  it.effect(
    "sending to a cloud session while its sandbox provider is unavailable queues the line for delivery and still retires another agent's session",
    () =>
      Effect.gen(function* () {
        const { api, agent, sessionId } = yield* openedIdle;
        const other = yield* openAgent;

        expect(
          yield* sandboxStoppedIfUnheld({
            userId: agent.userId,
            agentId: agent.id,
            sessionId,
          }).pipe(Effect.provide(api.layer)),
        ).toBe(true);

        const unavailable = Effect.fail(
          new SandboxUnavailable({ retryable: true, detail: "GET /v1/machines returned 502" }),
        );

        const flaky = registrySlowed((sandbox) => ({
          ...sandbox,
          get: () => unavailable,
        })).pipe(Layer.provide(api.layer));

        const degraded = Layer.merge(api.layer, flaky);

        const sessions = yield* sessionsFor(agent.userId, { next: 2 }).pipe(
          Effect.provide(services(api, degraded)),
        );

        const otherSessions = yield* sessionsFor(other.userId, { next: 0 }).pipe(
          Effect.provide(services(api, degraded)),
        );

        const sent = yield* sessions.send(
          sessionId,
          yield* writtenLine(agent, "Ship the fix while the sandbox API is degraded."),
        );

        expect(sent.outcome).toBe(SESSION_SEND_OUTCOME.ACCEPTED);

        const now = new Date(yield* Clock.currentTimeMillis);
        const until = new Date(now.getTime() + Duration.toMillis(CODER.RUNNER_LEASE.HOLD));
        const holder = randomUUID();
        expect(yield* claimAgentRunnerLease(agent.id, holder, now, until)).toBe(true);

        const sentWhileBusy = yield* sessions.send(
          sessionId,
          yield* writtenLine(agent, "Second message while lease is held."),
        );

        expect(sentWhileBusy.outcome).toBe(SESSION_SEND_OUTCOME.ACCEPTED);

        const wrongAgent = yield* otherSessions.send(
          sessionId,
          yield* writtenLine(other.agent, "Not my session."),
        );

        expect(wrongAgent).toEqual({ outcome: SESSION_SEND_OUTCOME.RETIRED });

        yield* releaseAgentRunnerLease(agent.id, holder);

        const recovered = yield* sessionsFor(agent.userId, { next: 2 }).pipe(
          Effect.provide(services(api)),
        );

        yield* recovered.deliverTurn(sessionId, agent.conversationId);

        const resumed = api.commands[1];
        expect(resumed).toBeDefined();

        if (resumed === undefined) return;
        const launched = yield* sandboxLaunch(agent.userId, resumed);

        expect(launched.texts.some((text) => text.includes("Ship the fix"))).toBe(true);
        expect(launched.texts.some((text) => text.includes("Second message"))).toBe(true);
      }),
  );

  it.effect(
    "a private Manager's turn after its owner leaves runs in a new sandbox on the new owner's credentials",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const leaver = yield* openAccount;
        const heir = yield* openAccount;
        const workspace = yield* openWorkspace(leaver);
        yield* joinWorkspace(workspace, heir);
        yield* savePlanSealedWith(leaver, RING, "leaver-plan-token");
        yield* savePlanSealedWith(heir, RING, "heir-plan-token");
        const manager = yield* openPrivateManager(leaver, workspace);
        yield* joinManager(manager.id, heir);

        const sessionsOf = (userId: string) =>
          sessionsFor(userId, { next: 0 }).pipe(Effect.provide(services(api)));

        const theirs = yield* sessionsOf(leaver);
        const ours = yield* sessionsOf(heir);
        const before = yield* deliveredOpen(theirs, yield* writtenLine(manager, "Plan the week."));
        assert.ok(before.outcome === SESSION_SEND_OUTCOME.ACCEPTED);

        const reached = Layer.succeed(NativeAgentSessions, {
          sessions: (_runtime, account) =>
            Option.some(Effect.succeed(account === leaver ? theirs : ours)),
        });

        yield* removeManagerMemberAsked(yield* memberDb(leaver), manager.id, leaver).pipe(
          Effect.provide(Layer.merge(services(api), reached)),
        );

        const owned = Option.getOrThrow(yield* readAgent(heir, manager.id));
        const line = yield* writtenLine(owned, "Carry on.");
        const { conversationId } = owned;
        expect(yield* recordedRuntimeSession({ userId: heir, conversationId })).toBeUndefined();

        const after = yield* deliveredOpen(ours, line);
        expect(after.outcome).toBe(SESSION_SEND_OUTCOME.ACCEPTED);

        const tokens = api.commands
          .filter((command) => launchBearer(command) !== undefined)
          .map((command) => command.env[RUNNER_ENV.CLAUDE_TOKEN]);

        expect(tokens).toEqual(["leaver-plan-token", "heir-plan-token"]);
        expect(api.sandboxes.map(({ deleted }) => deleted)).toEqual([true, false]);
        expect(owned.userId).toBe(heir);
      }),
  );

  it.effect("compacts only the Stage workspace's Managers at 200K, on their launch and meter", () =>
    Effect.gen(function* () {
      const api = runnerSandboxApi();
      const { userId, agent } = yield* openAgent;
      const adapter = claudeCodeAdapter(sessionsOptions(userId, { next: 0 }));
      yield* recordAgentStep(userId, agent.id, {
        inputTokens: 100_000,
        outputTokens: 1_000,
        systemPromptTokens: 0,
        toolDefinitionTokens: 0,
        briefTokens: 0,
        at: 0,
      });

      const compactsAt = (organizationId: string, kind: AgentKind) =>
        Effect.gen(function* () {
          const own = { ...agent, organizationId, kind };
          const { config } = yield* adapter.config(own, LAYOUT, undefined, 0, undefined);
          assert.ok(config.harness === RUNNER_HARNESS.CLAUDE_CODE);

          const { page } = yield* transcriptNewest(
            { userId, conversationId: agent.conversationId },
            { createdAt: agent.createdAt, blank: false },
            () => Effect.void,
            own,
          );

          return {
            launch: config.autoCompactWindow,
            window: page.context?.windowTokens,
            threshold: page.context?.compactionThresholdTokens,
          };
        }).pipe(Effect.provide(Layer.merge(services(api), modelCatalogLayer)));

      const uncapped = { launch: undefined, window: 1_000_000, threshold: 967_000 };

      expect(yield* compactsAt(STAGE_ORGANIZATION_ID, AGENT_KIND.MANAGER)).toEqual({
        launch: 200_000,
        window: 200_000,
        threshold: 167_000,
      });
      expect(yield* compactsAt(STAGE_ORGANIZATION_ID, AGENT_KIND.CODER)).toEqual(uncapped);
      expect(yield* compactsAt(agent.organizationId, AGENT_KIND.MANAGER)).toEqual(uncapped);

      const held = Option.getOrThrow(yield* readAgentContext(userId, agent.id));
      const stageManager = { organizationId: STAGE_ORGANIZATION_ID, kind: AGENT_KIND.MANAGER };
      expect(
        agentContextOf(stageManager, held, 1_000_000, CONVERSATION_RUNTIME.CODEX)?.windowTokens,
      ).toBe(1_000_000);
    }),
  );

  it.effect("a done task's agent is archived once a Stop its runner ignored is forced", () =>
    Effect.gen(function* () {
      const api = runnerSandboxApi();
      const { userId, agent } = yield* openAgent;
      const { conversationId, taskId } = agent;
      assert.ok(taskId !== null);

      const reach = Layer.merge(services(api), Layer.succeed(SlackBot, slackBotOver(undefined)));

      const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
        Effect.provide(Layer.merge(reach, settledTurnListener.pipe(Layer.provide(reach)))),
      );

      const opened = yield* deliveredOpen(
        sessions,
        yield* writtenLine(agent, "Fix the invitations."),
      );

      assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
      yield* runnerTook(agent.id);
      const turn = (yield* latestTurnsOfReached([conversationId])).get(conversationId);
      assert.ok(turn !== undefined);

      yield* updateTask(
        userId,
        taskId,
        { status: TASK_STATUS.DONE },
        undefined,
        doneTaskArchive({ by: AGENT_ARCHIVER.MEMBER, userId }, new Set()),
      );
      const working = Option.getOrThrow(yield* readAgent(userId, agent.id)).archivedAt;

      const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
      yield* writer.requestTurnCancel(
        { userId, conversationId },
        { turnId: turn.id, at: new Date(yield* Clock.currentTimeMillis) },
      );

      const after = keptAfterResponse();

      const canceled = yield* sessions
        .cancel(opened.sessionId, turn.id)
        .pipe(Effect.provide(after.layer));

      const forced = yield* Effect.forkChild(after.run);
      yield* TestClock.adjust(CODER.STOP_CONFIRM);
      yield* Fiber.join(forced);
      yield* Effect.repeat(after.run, { times: 1 });

      expect(canceled.outcome).toBe(SESSION_CANCEL_OUTCOME.ACCEPTED);
      expect(working).toBeNull();
      expect(Option.getOrThrow(yield* readAgent(userId, agent.id)).archivedAt).not.toBeNull();
    }),
  );
});
