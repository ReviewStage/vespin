import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import { RUNNER_UNIT } from "@repo/agent-runner/pins";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import { settleRunnerLostTurns } from "@repo/database/models/abandoned-turns";
import { type Agent, createAgent, latestTurnsOfReached } from "@repo/database/models/agent-store";
import { registerDevice } from "@repo/database/models/device-store";
import { parseKeyRing, sealProviderKey } from "@repo/database/models/provider-key-seal";
import { saveProviderKey } from "@repo/database/models/provider-key-store";
import { storeWriter } from "@repo/database/models/writer";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { CONVERSATION_RUNTIME, MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { DEVICE_LAYOUT, getTestDB, startTask } from "@repo/database/testing";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { DEVICE_CAPABILITY } from "@repo/features/device-agent-wire";
import { PROVIDER_KEY_KIND, PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import {
  Sandbox,
  type SandboxCreate,
  type SandboxGetOrCreate,
  type SandboxPlacement,
  SandboxRegistry,
  type SandboxService,
  sandboxRegistry,
} from "@repo/sandbox";
import { memorySandbox, memorySandboxEntry, sandboxRegistryOver } from "@repo/sandbox/testing";
import { MESSAGE_CHANNEL, SANDBOX_PROVIDER, type SandboxProviderKey } from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import { eq } from "drizzle-orm";
import {
  Clock,
  type Context,
  Deferred,
  Duration,
  Effect,
  Layer,
  Option,
  Redacted,
  Result,
} from "effect";
import type { HttpClient } from "effect/http";
import { AgentImage } from "../agents/coder-host/agent-image.js";
import { claudeCodeAdapter } from "../agents/coder-host/claude-code-sessions.js";
import {
  type RunnerSessionsOptions,
  runnerSessions,
} from "../agents/coder-host/runner-sessions.js";
import { agentFailureOf } from "../agents/coder-host/status.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import { agentMachinesLayer } from "../agents/machine/agent-machines.js";
import { hostSandboxOf } from "../agents/machine/host-sandbox.js";
import type { SandboxRunner } from "../agents/machine/sandbox-checkout.js";
import { releasedAtNextSweep, releaseUnusedSandboxes } from "../agents/session-sandboxes.js";
import { SESSION_SEND_OUTCOME } from "../agents/sessions/agent-sessions.js";
import { MESSAGE_AUTHOR, TURN_FAILURE } from "../core.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import { homeWorkspaceIdOf } from "./agent-credentials.js";
import { fixtureAgentImage } from "./agent-image-fake.js";
import {
  connectWorkspaceGitHub,
  type FakeGitHub,
  GITHUB_APP_WITH_TOKENS,
  githubReaching,
  type InstallationFixture,
} from "./github-app-fake.js";
import { answeredUntilDone, fakeMac, macAnswered, macSeenNow } from "./host-mac-fake.js";
import { noHostedEnvironment } from "./hosted-environment.js";
import { instructionsHolding } from "./runner-rig.js";
import { runnerSandboxApi, runnerTook } from "./runner-sandbox-fake.js";

export const SUITE = Layer.merge(getTestDB(), memorySandbox().layer);

const HOST_IMAGE = `ghcr.io/reviewstage/agent-image@sha256:${"ab".repeat(32)}`;

export const RUNNER_FILES = [
  { name: RUNNER_UNIT.BUNDLE, contents: new TextEncoder().encode("// the deploy's runner") },
];

export const EVENTS_URL = "https://app.test/api/agents/runner/events";

export const LINES_URL = "https://app.test/api/agents/runner-lines";

export const TRANSCRIPTS_URL = "https://app.test/api/agents/runner-transcripts";

export const PICTURES_URL = "https://app.test/api/agents/runner-pictures";

export const MCP_URL = "https://app.test/api/agents/mcp";

export const LINEAR_SERVER = { name: "linear", url: `${MCP_URL}/integrations/linear` };

export const INSTRUCTIONS = "You are a Vespin coding agent.";

export const PLAN_TOKEN = "sk-ant-oat01-fixture-plan-token";

export const RING = `1:${Buffer.alloc(32, 3).toString("base64")}`;

const RELAY = { owner: "Acme", name: "Relay", defaultBranch: "trunk" } as const;

export const RELAY_FULL_NAME = `${RELAY.owner}/${RELAY.name}`;

export function relayInstallation(): InstallationFixture {
  return { id: randomInt(100_000, 1_000_000_000), login: RELAY.owner, repositories: [RELAY] };
}

export const NO_KEYS: HostedEnvironmentValues = {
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

export const FIXTURE_IMAGE = Layer.succeed(AgentImage, fixtureAgentImage(RUNNER_FILES));

export function services(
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

export const openAgentWithoutPlan = Effect.gen(function* () {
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

export const savePlanSealedWith = (userId: string, sealedWith: string, token = PLAN_TOKEN) =>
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

export const savePlan = (userId: string) => savePlanSealedWith(userId, RING);

export const openAgent = Effect.flatMap(openAgentWithoutPlan, (opened) =>
  Effect.map(savePlan(opened.userId), (plan) => ({ ...opened, plan })),
);

export function sessionsOptions(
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

export function sessionsFor(...asked: Parameters<typeof sessionsOptions>) {
  const options = sessionsOptions(...asked);

  return runnerSessions(claudeCodeAdapter(options), options);
}

export const message = (agent: Agent, text: string, lineId?: string, spoken = false) => ({
  conversationId: agent.conversationId,
  message: text,
  ...(spoken ? { spoken } : undefined),
  ...(lineId === undefined ? undefined : { lineId }),
});

export const writtenLine = (agent: Agent, text: string, spoken = false) =>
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

export const deliveredOpen = (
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

export const newestTurn = (agent: Agent) =>
  Effect.map(latestTurnsOfReached([agent.conversationId]), (turns) => {
    const turn = turns.get(agent.conversationId);

    return { status: turn?.status, failure: agentFailureOf(turn) };
  });

export const newestFailureDetail = (agent: Agent) =>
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

export const repositoryAgent = (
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

export const onTwoProviders = (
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

export const placedOn = (agentId: string, provider: SandboxProviderKey) =>
  Database.use((db) =>
    db.update(agentTable).set({ sandboxProvider: provider }).where(eq(agentTable.id, agentId)),
  );

export const idledAndReleased = (agent: { readonly id: string; readonly conversationId: string }) =>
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

export const SLOW_SNAPSHOT = Duration.seconds(45);

export const registrySlowed = (slowed: (api: SandboxService) => SandboxService) =>
  Layer.effect(
    SandboxRegistry,
    Effect.map(SandboxRegistry, (registry) => ({
      ...registry,
      cloud: (provider: SandboxProviderKey) => Effect.map(registry.cloud(provider), slowed),
      open: (placement: SandboxPlacement) => Effect.map(registry.open(placement), slowed),
    })),
  );

export const snapshotsSlowly = (reached: Deferred.Deferred<void>) =>
  registrySlowed((api) => ({
    ...api,
    snapshotStarted: (target, source) =>
      Deferred.succeed(reached, undefined).pipe(
        Effect.andThen(Effect.sleep(SLOW_SNAPSHOT)),
        Effect.andThen(api.snapshotStarted(target, source)),
      ),
  }));

export const openTurnsEnded = (agent: Agent) =>
  Effect.gen(function* () {
    const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
    yield* settleRunnerLostTurns(
      writer,
      agent.conversationId,
      yield* Clock.currentTimeMillis,
      TURN_FAILURE.MODEL,
    );
  });

interface RunnerSandboxApi extends ReturnType<typeof runnerSandboxApi> {}

export const openedIdleOn = (plan?: Parameters<typeof runnerSandboxApi>[0]) =>
  Effect.gen(function* () {
    const api: RunnerSandboxApi = runnerSandboxApi(plan);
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

export const openedIdle = openedIdleOn();
