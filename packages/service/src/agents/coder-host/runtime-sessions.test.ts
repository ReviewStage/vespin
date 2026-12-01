import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { settleRunnerLostTurns } from "@repo/database/models/abandoned-turns";
import { writeAccountPreferences } from "@repo/database/models/account-store";
import {
  type Agent,
  createAgent,
  readAgent,
  readAgentByKey,
  readAgentRouting,
  recordAgentNativeSession,
  recordAgentPayer,
} from "@repo/database/models/agent-store";
import { type DeviceRegistration, registerDevice } from "@repo/database/models/device-store";
import { enrollOwnDevice, removeHost } from "@repo/database/models/host-store";
import { sentLineStands } from "@repo/database/models/message-reads";
import { parseKeyRing, sealProviderKey } from "@repo/database/models/provider-key-seal";
import {
  listProviderKeyRows,
  saveProviderKey,
  setProviderKeyStatus,
} from "@repo/database/models/provider-key-store";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import { keepRunsOnPick, readRunsOnPick } from "@repo/database/models/runs-on-pick";
import { createTask } from "@repo/database/models/task-store";
import { queuedTurnOf } from "@repo/database/models/turn-state";
import { type LineSender, storeWriter } from "@repo/database/models/writer";
import { conversations, messages } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME, MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { DEVICE_LAYOUT, getTestDB, joinWorkspace, openWorkspace } from "@repo/database/testing";
import {
  AGENT_MACHINE,
  AGENT_PAYER,
  type AgentPayer,
  LOCAL_AGENT_REFUSAL,
} from "@repo/features/agent-wire";
import { AUTOMATION_FIRING } from "@repo/features/automation-wire";
import { DEVICE_CAPABILITY, DEVICE_SETUP } from "@repo/features/device-agent-wire";
import { MODEL_PROVIDER, type ModelProvider, NO_EFFORT } from "@repo/features/models-wire";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
  type ProviderKeyKind,
  type ProviderKeyProvider,
} from "@repo/features/provider-key-wire";
import { sessionKey } from "@repo/runtime/vocabulary";
import { memorySandbox } from "@repo/sandbox/testing";
import { EXPERIMENT } from "@repo/settings";
import { MESSAGE_ROLE } from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import { eq } from "drizzle-orm";
import { Clock, Duration, Effect, Layer, Match, Option, Redacted, Result } from "effect";
import { TestClock } from "effect/testing";
import { sealCodexDeviceCredentials } from "../../accounts/chatgpt-credentials.js";
import { RUN_EVENT, RUN_TURN_ORIGIN, TURN_ORIGIN, TURN_TRIGGER } from "../../core.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../../environment.js";
import {
  credentialMissing,
  HOSTED_REFUSAL,
  type HostedRefusal,
  localAgentRefused,
} from "../../http/http-effect.js";
import { CursorModelCatalog, cursorModelsOf } from "../../providers/cursor-models.js";
import { ModelChoiceRefused, modelCatalogOf } from "../../providers/model-catalog.js";
import { QUEUE_ACKNOWLEDGED } from "../../queues/queue-consumer.js";
import {
  connectWorkspaceGitHub,
  githubReaching,
  type InstallationFixture,
  openGithubUser,
} from "../../testing/github-app-fake.js";
import { reachesAgentSandbox, writesToAgent } from "../agent-reach.js";
import {
  type AgentSessions,
  KEY_REFUSAL,
  type KeyRefusal,
  MACHINE_UP,
  PLAN_REFUSAL,
  type PlanRefusal,
  RUNTIME_REFUSAL,
  SESSION_CANCEL_OUTCOME,
  SESSION_RESET_OUTCOME,
  SESSION_SEND_OUTCOME,
  SESSION_TURN,
  type SessionMessage,
} from "../sessions/agent-sessions.js";
import { AgentSandbox, type AgentSandboxService } from "../terminal/agent-sandbox.js";
import { reachedAgentSession } from "../terminal/sandbox-reach.js";
import { macOffers, THIS_MAC } from "./agent-runtime-choice.js";
import { clearedAgent } from "./clear.js";
import { NATIVE_SESSION_PREFIX } from "./native-runtime.js";
import { rewoundAgent } from "./rewind.js";
import {
  NativeAgentSessions,
  type NativeSessions,
  RUNNER_ANSWER,
  RUNNER_CHOICE,
  routedSessions,
  runnerChoiceApplied,
  sessionsRouter,
  TURN_HANDOVER,
  type TurnHandover,
} from "./runtime-sessions.js";
import { acceptedAgentChoice, accountModelChoices, startAgent } from "./start.js";
import { STEER_OUTCOME, steerAgent } from "./steer.js";
import { stoppedTurn } from "./stop.js";
import { CODER_TOOL_SET } from "./tool-set.js";
import { consumeTurnDelivery } from "./turn-delivery.js";
import { TURN_DELIVERY } from "./turn-delivery-bounds.js";

type Answers = {
  open: string;
  status: number;
  planRefusal?: PlanRefusal;
  planResetsAt?: number;
  halts: boolean;
  keyRefusal?: KeyRefusal;
  handover: TurnHandover;
};

/**
 * runtime-sessions.test.ts -- every way the service reaches a coding agent's session answers it by the runtime its conversation runs on.
 *
 * Two agents stand side by side in one workspace: one on the retired runtime,
 * as every agent ran before native harnesses, and one on Claude Code, paid for by its
 * starter's Claude plan. The retired runtime's sessions and the native harness are
 * each a fake that writes down every call, so a test reads which of the two each call
 * reached and what it was handed. The retired runtime's agent is refused as ended,
 * since that runtime runs no agent any more: a launch or a message reaches nothing, and a
 * Stop or a retire of its session is answered as nothing running; the
 * Claude Code agent's calls reach the harness,
 * acting for its starter, and the retired runtime hears nothing of them. That holds for the
 * router itself, for every composition a route, the deployment, the agent
 * doors, and the planner's tools wrap their sessions in, and for the paths that
 * run through them: a Start, a message from the composer or an Inbox answer,
 * and a Stop. A Codex agent, paid for by its starter's ChatGPT plan, is
 * answered by Codex alike, and neither the retired runtime nor Claude Code hears it. Where no
 * harness is provided, nor a relay to one, a native agent is refused by name
 * and nothing reaches the retired runtime. Synthetic accounts and words throughout; the
 * store is PGlite.
 */

/** The sessions of one runtime, writing down every call it takes. */
function recording(sessionPrefix: string) {
  const calls: string[] = [];
  const messages: SessionMessage[] = [];
  const booted = new Set<string>();

  const answers: Answers = {
    open: SESSION_SEND_OUTCOME.ACCEPTED,
    status: 0,
    halts: true,
    handover: TURN_HANDOVER.HANDED,
  };

  const sessions: NativeSessions = {
    retune: (sessionId, conversationId) =>
      Effect.sync(() => {
        calls.push(`retune:${sessionId}:${conversationId}`);

        return RUNNER_CHOICE.WRITTEN;
      }),
    answer: () => Effect.succeed(RUNNER_ANSWER.NOT_LIVE),
    halt: (sessionId, conversationId) =>
      Effect.sync(() => {
        calls.push(`halt:${sessionId}:${conversationId}`);

        return answers.halts;
      }),
    deliverTurn: (sessionId, conversationId) =>
      Effect.sync(() => {
        calls.push(`deliver:${sessionId}:${conversationId}`);

        return answers.handover;
      }),
    warm: () => Effect.void,
    // Note that a first launch's boot is the Start's open, written down as one, and its session's first
    // message, which its queue hands on as a send, is the message that open carried.
    boot: (conversationId) =>
      Effect.sync(() => {
        calls.push(`open:${conversationId}`);

        if (answers.open !== SESSION_SEND_OUTCOME.ACCEPTED) {
          return {
            outcome: SESSION_SEND_OUTCOME.FAILED,
            status: answers.status,
            ...(answers.planRefusal !== undefined && { planRefusal: answers.planRefusal }),
          } as const;
        }

        const sessionId = `${sessionPrefix}${randomUUID()}`;
        booted.add(sessionId);

        return {
          outcome: SESSION_SEND_OUTCOME.ACCEPTED,
          sessionId,
          up: Effect.succeed(MACHINE_UP.READY),
        } as const;
      }),
    retry: (sessionId, message) =>
      Effect.sync(() => {
        calls.push(`retry:${sessionId}`);
        messages.push(message);

        return { outcome: SESSION_SEND_OUTCOME.ACCEPTED, sessionId, deliveryId: randomUUID() };
      }),
    open: (message) =>
      Effect.sync(() => {
        calls.push(`open:${message.conversationId}`);
        messages.push(message);

        return answers.open === SESSION_SEND_OUTCOME.ACCEPTED
          ? { outcome: SESSION_SEND_OUTCOME.ACCEPTED, sessionId: `${sessionPrefix}${randomUUID()}` }
          : {
              outcome: SESSION_SEND_OUTCOME.FAILED,
              status: answers.status,
              ...(answers.planRefusal !== undefined && { planRefusal: answers.planRefusal }),
            };
      }),
    send: (sessionId, message) =>
      Effect.sync(() => {
        messages.push(message);

        if (booted.delete(sessionId)) {
          return { outcome: SESSION_SEND_OUTCOME.ACCEPTED, sessionId, deliveryId: randomUUID() };
        }

        calls.push(`send:${sessionId}`);

        return answers.planRefusal === undefined && answers.keyRefusal === undefined
          ? { outcome: SESSION_SEND_OUTCOME.ACCEPTED, sessionId, deliveryId: randomUUID() }
          : {
              outcome: SESSION_SEND_OUTCOME.FAILED,
              status: answers.status,
              ...(answers.planRefusal !== undefined && { planRefusal: answers.planRefusal }),
              ...(answers.planResetsAt !== undefined && { planResetsAt: answers.planResetsAt }),
              ...(answers.keyRefusal !== undefined && { keyRefusal: answers.keyRefusal }),
            };
      }),
    cancel: (sessionId, turnId) =>
      Effect.sync(() => {
        calls.push(`cancel:${sessionId}:${turnId}`);

        return { outcome: SESSION_CANCEL_OUTCOME.ACCEPTED };
      }),
    reset: (sessionId) =>
      Effect.sync(() => {
        calls.push(`reset:${sessionId}`);

        return { outcome: SESSION_RESET_OUTCOME.RESET };
      }),
  };

  return { calls, messages, answers, sessions };
}

type Recording = ReturnType<typeof recording>;

/** The three runtimes: a fake for the retired runtime's sessions, and Claude Code and Codex behind `NativeAgentSessions`, which writes down whom it acts for. */
function runtimes() {
  const agentSessions = recording("wrun_");
  const claudeCode = recording(`${NATIVE_SESSION_PREFIX.claude_code}000000000001-`);
  const codex = recording(NATIVE_SESSION_PREFIX.codex);
  const actingFor: string[] = [];

  const native = Layer.succeed(NativeAgentSessions, {
    sessions: (runtime, account) => {
      actingFor.push(account);

      return Option.some(
        Effect.succeed(runtime === "codex" ? codex.sessions : claudeCode.sessions),
      );
    },
  });

  return { agentSessions, claudeCode, codex, actingFor, native };
}

const RELAY = { owner: "Acme", name: "Relay" } as const;

/** Where a synthetic Mac keeps the Cursor SDK it checked. */
const CURSOR_SDK =
  "/Users/fixture/.local/state/vespin-host/agent-tools/cursor-sdk/1.4.0/dist/esm/index.js";

/** Where a synthetic Mac keeps the Codex it checked. */
const CODEX_EXECUTABLE =
  "/Users/fixture/Library/Application Support/Vespin/agent-tools/codex/bin/codex";

const INSTALLATIONS: readonly InstallationFixture[] = Array.from({ length: 64 }, (_, index) => ({
  id: 9_100 + index,
  login: RELAY.owner,
  accountId: 91_000 + index,
  repositories: [RELAY],
}));

let installationsConnected = 0;

/** GitHub, reaching the repository through each workspace's installation. */
const GITHUB = githubReaching(INSTALLATIONS).layer;

/** GitHub as the installations reach it, and sandboxes kept in memory, with no wake of a stopped one, which no rewind here restores files in. */
const REACHED = Layer.mergeAll(
  GITHUB,
  memorySandbox().layer,
  // SAFETY: no rewind here restores files, so the Terminal's wake is never asked anything.
  Layer.succeed(AgentSandbox, {} as AgentSandboxService),
);

const RING = `1:${Buffer.alloc(32, 7).toString("base64")}`;

/** The deployment's environment: the key ring, and nothing else set. */
function environment(): Layer.Layer<HostedEnvironment> {
  const values: HostedEnvironmentValues = {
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

  return Layer.succeed(HostedEnvironment, values);
}

/** A workspace with its owner and a teammate, and a task of the owner's on no repository. */
const openTeam = Effect.gen(function* () {
  const owner = yield* openGithubUser();
  const teammate = yield* openGithubUser();
  // The owner's agents run on its own keys where no plan pays, since ours pays for no coding agent.
  yield* saveApiKey(owner, PROVIDER_KEY_PROVIDER.ANTHROPIC);
  yield* saveApiKey(owner, PROVIDER_KEY_PROVIDER.OPENAI);
  const workspaceId = yield* openWorkspace(owner);
  yield* joinWorkspace(workspaceId, teammate);
  const task = yield* createTask(owner, { organizationId: workspaceId, name: "Invitations" });

  return { owner, teammate, workspaceId, taskId: task.id };
});

/** An agent of the owner's on the task, on the runtime and payer given. */
const agentOn = (owner: string, taskId: string, runtime: "eve" | "claude_code" | "codex") =>
  Effect.gen(function* () {
    const started = yield* createAgent(owner, {
      taskId,
      idempotencyKey: randomUUID(),
      model: runtime === "codex" ? "openai/gpt-5.5" : "anthropic/claude-opus-5.5",
      effort: "high",
      descriptionSnapshot: "# Invitations\n",
      prompt: null,
      repository: null,
      runtime,
      payer: Match.value(runtime).pipe(
        Match.when("claude_code", () => AGENT_PAYER.CLAUDE_SUBSCRIPTION),
        Match.when("codex", () => AGENT_PAYER.CHATGPT_SUBSCRIPTION),
        Match.orElse(() => undefined),
      ),
    });

    assert.ok(Option.isSome(started));

    return started.value.agent;
  });

const messageTo = (agent: Agent, text = "Expire invitations after a week.") => ({
  conversationId: agent.conversationId,
  turn: SESSION_TURN.TYPED,
  message: text,
});

/** Every call of the session interface on the agent's conversation, through the sessions given. */
const everyCall = (sessions: AgentSessions, agent: Agent) =>
  Effect.gen(function* () {
    const opened = yield* sessions.open(messageTo(agent));
    assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
    yield* sessions.send(opened.sessionId, messageTo(agent, "And the emails."));
    yield* sessions.cancel(opened.sessionId, "turn-1");
    yield* sessions.reset(opened.sessionId);

    return opened.sessionId;
  });

/** Which calls each runtime heard, by kind. */
const heard = (each: Recording) => each.calls.map((call) => call.split(":")[0]);

/**
 * Who sends a line to an agent its starter's Google AI plan pays for, by the
 * account it acts for, and whether a turn takes it: its starter from any
 * door, and what its starter started, acting for them; nothing another
 * member started, so no one else spends the plan.
 */
const GEMINI_PLAN_SENDERS = [
  { name: "its starter", by: "owner", sender: MESSAGE_SENDER.MEMBER, taken: true },
  { name: "an agent its starter started", by: "owner", sender: MESSAGE_SENDER.AGENT, taken: true },
  {
    name: "a wake of its own pull request",
    by: "owner",
    sender: MESSAGE_SENDER.GITHUB,
    taken: true,
  },
  { name: "a teammate", by: "teammate", sender: MESSAGE_SENDER.MEMBER, taken: false },
  {
    name: "an agent a teammate started",
    by: "teammate",
    sender: MESSAGE_SENDER.AGENT,
    taken: false,
  },
  {
    name: "an automation its starter made",
    by: "owner",
    sender: MESSAGE_SENDER.AUTOMATION,
    taken: true,
  },
  {
    name: "a teammate's automation",
    by: "teammate",
    sender: MESSAGE_SENDER.AUTOMATION,
    taken: false,
  },
] as const;

/** What a Gemini agent's last launch ran on other than its starter's Google AI plan, which its next launch may turn back to: their API key, as a fallback leaves it, or another provider's plan, as a switch from that provider leaves it. */
const GEMINI_PLAN_LAST_PAYERS = [
  { name: "on its starter's key", payer: AGENT_PAYER.API_KEY },
  { name: "on its starter's Claude plan before a switch", payer: AGENT_PAYER.CLAUDE_SUBSCRIPTION },
] as const;

/** The line's sender of the kind given, acting for the account. */
function geminiPlanSender(
  kind: (typeof GEMINI_PLAN_SENDERS)[number]["sender"],
  account: string,
): LineSender {
  return Match.value(kind).pipe(
    Match.when(MESSAGE_SENDER.MEMBER, () => ({ kind: MESSAGE_SENDER.MEMBER, userId: account })),
    Match.when(MESSAGE_SENDER.AGENT, () => ({
      kind: MESSAGE_SENDER.AGENT,
      agentId: randomUUID(),
      name: "Invitations helper",
      model: "anthropic/claude-opus-5.5",
    })),
    Match.when(MESSAGE_SENDER.GITHUB, () => ({ kind: MESSAGE_SENDER.GITHUB, login: "reviewer" })),
    Match.when(MESSAGE_SENDER.AUTOMATION, () => ({
      kind: MESSAGE_SENDER.AUTOMATION,
      automationId: undefined,
      name: "Nightly triage",
    })),
    Match.exhaustive,
  );
}

it.layer(Layer.merge(getTestDB(), REACHED))(
  "a coding agent's sessions answered by its runtime",
  (it) => {
    it.effect(
      "a change of model reaches a Claude Code agent's runner through its harness, acting for its starter, and nothing of the agent's on the retired runtime",
      () =>
        Effect.gen(function* () {
          const { owner, teammate, taskId } = yield* openTeam;
          const onRetired = yield* agentOn(owner, taskId, "eve");
          const onClaudeCode = yield* agentOn(owner, taskId, "claude_code");
          const { agentSessions, claudeCode, actingFor, native } = runtimes();
          const sessions = yield* routedSessions(teammate).pipe(Effect.provide(native));
          const nativeOpened = yield* sessions.open(messageTo(onClaudeCode));
          assert.ok(nativeOpened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
          // The harness claims the record as it opens (`runner-sessions.ts`), which this fake stands in for.
          yield* claimRuntimeSession(
            { userId: owner, conversationId: onClaudeCode.conversationId },
            nativeOpened.sessionId,
            new Date(0),
          );
          yield* claimRuntimeSession(
            { userId: owner, conversationId: onRetired.conversationId },
            "wrun_eve",
            new Date(0),
          );
          actingFor.length = 0;

          const onRetiredApplied = yield* runnerChoiceApplied(onRetired).pipe(
            Effect.provide(native),
          );

          const onClaudeCodeApplied = yield* runnerChoiceApplied(onClaudeCode).pipe(
            Effect.provide(native),
          );

          // Where this function reaches no harness, the next message carries the change instead.
          const unreached = yield* runnerChoiceApplied(onClaudeCode);

          assert.deepEqual(
            [onRetiredApplied, onClaudeCodeApplied, unreached],
            [RUNNER_CHOICE.NOT_LIVE, RUNNER_CHOICE.WRITTEN, RUNNER_CHOICE.NOT_LIVE],
          );
          assert.deepEqual(heard(agentSessions), []);
          assert.deepEqual(claudeCode.calls.slice(1), [
            `retune:${nativeOpened.sessionId}:${onClaudeCode.conversationId}`,
          ]);
          assert.deepEqual(actingFor, [owner]);
        }),
    );

    it.effect(
      "a queued turn's delivery reaches its Claude Code agent's harness acting for its starter, comes again shortly while the runner lease is held, and is acknowledged untouched once the turn no longer stands queued",
      () =>
        Effect.gen(function* () {
          const { owner, teammate, taskId } = yield* openTeam;
          const agent = yield* agentOn(owner, taskId, "claude_code");
          const { claudeCode, actingFor, native } = runtimes();
          const sessions = yield* routedSessions(teammate).pipe(Effect.provide(native));
          const opened = yield* sessions.open(messageTo(agent));
          assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
          const target = { userId: owner, conversationId: agent.conversationId };
          // The harness claims the record as it opens (`runner-sessions.ts`), which this fake stands in for.
          yield* claimRuntimeSession(target, opened.sessionId, new Date(0));
          const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
          yield* writer.writeAwaitingLine(
            target,
            {
              text: "Fix the invitations.",
              clientKey: randomUUID(),
              sender: { kind: MESSAGE_SENDER.APP },
            },
            Effect.succeed(true),
          );

          const turn = {
            ...target,
            turnId: Option.getOrThrow(yield* queuedTurnOf(agent.conversationId)),
          };

          actingFor.length = 0;

          claudeCode.answers.handover = TURN_HANDOVER.BUSY;
          const busy = yield* consumeTurnDelivery(turn).pipe(Effect.provide(native));
          claudeCode.answers.handover = TURN_HANDOVER.HANDED;
          const handed = yield* consumeTurnDelivery(turn).pipe(Effect.provide(native));
          yield* settleRunnerLostTurns(
            writer,
            agent.conversationId,
            yield* Clock.currentTimeMillis,
          );
          const failed = yield* consumeTurnDelivery(turn).pipe(Effect.provide(native));

          assert.deepEqual(busy, { acknowledged: false, again: TURN_DELIVERY.BUSY_AGAIN });
          assert.deepEqual([handed, failed], [QUEUE_ACKNOWLEDGED, QUEUE_ACKNOWLEDGED]);
          const delivered = `deliver:${opened.sessionId}:${agent.conversationId}`;
          assert.deepEqual(claudeCode.calls.slice(1), [delivered, delivered]);
          assert.deepEqual(actingFor, [owner, owner]);
        }),
    );

    it.effect(
      "the launch and message of an agent on the retired runtime are refused as ended, and a Stop and a retire of its session answered as nothing running, with no runtime hearing any of it, and a Claude Code agent's every call reaches the harness acting for its starter, whoever calls",
      () =>
        Effect.gen(function* () {
          const { owner, teammate, taskId } = yield* openTeam;
          const onRetired = yield* agentOn(owner, taskId, "eve");
          const onClaudeCode = yield* agentOn(owner, taskId, "claude_code");
          const { agentSessions, claudeCode, actingFor, native } = runtimes();

          const retired = {
            outcome: SESSION_SEND_OUTCOME.FAILED,
            status: 409,
            runtimeRefusal: RUNTIME_REFUSAL.ENDED,
          };

          const sessions = yield* routedSessions(teammate).pipe(Effect.provide(native));
          assert.deepEqual(yield* sessions.open(messageTo(onRetired)), retired);
          assert.deepEqual(
            yield* sessions.send("wrun_eve", messageTo(onRetired, "And the emails.")),
            retired,
          );
          assert.deepEqual(yield* sessions.cancel("wrun_eve", "turn-1"), {
            outcome: SESSION_CANCEL_OUTCOME.NO_ACTIVE_TURN,
          });
          assert.deepEqual(yield* sessions.reset("wrun_eve"), {
            outcome: SESSION_RESET_OUTCOME.NO_ACTIVE_SESSION,
          });
          assert.deepEqual(agentSessions.calls, []);
          assert.deepEqual(claudeCode.calls, []);

          yield* everyCall(sessions, onClaudeCode);
          assert.deepEqual(heard(claudeCode), ["open", "send", "cancel", "reset"]);
          assert.deepEqual(agentSessions.calls, []);
          // A launch and a message act for the agent's starter, whose plan pays; a cancel or reset for the caller.
          assert.deepEqual(actingFor, [owner, owner, teammate, teammate]);
        }),
    );

    it.effect(
      "a message from the composer or an Inbox answer to an agent on the retired runtime is refused as ended and reaches nothing, and one to a Claude Code agent reaches its runner under its line's own id",
      () =>
        Effect.gen(function* () {
          const { owner, taskId } = yield* openTeam;
          const onRetired = yield* agentOn(owner, taskId, "eve");
          const onClaudeCode = yield* agentOn(owner, taskId, "claude_code");
          const { agentSessions, claudeCode, native } = runtimes();
          yield* claimRuntimeSession(
            { userId: owner, conversationId: onRetired.conversationId },
            "wrun_eve",
            new Date(0),
          );
          const nativeSession = `${NATIVE_SESSION_PREFIX.claude_code}000000000001-${randomUUID()}`;
          yield* claimRuntimeSession(
            { userId: owner, conversationId: onClaudeCode.conversationId },
            nativeSession,
            new Date(0),
          );
          const writer = storeWriter({ tools: CODER_TOOL_SET });
          const sessions = yield* routedSessions(owner).pipe(Effect.provide(native));

          const line = (clientKey: string) => ({
            text: "Expire invitations after a week.",
            clientKey,
            sender: { kind: MESSAGE_SENDER.MEMBER, userId: owner } as const,
          });

          assert.deepEqual(
            yield* Effect.result(steerAgent(sessions, writer, owner, onRetired, line("key-eve"))),
            Result.fail(HOSTED_REFUSAL.AGENT_RETIRED),
          );
          assert.equal(
            yield* steerAgent(sessions, writer, owner, onClaudeCode, line("key-native")),
            STEER_OUTCOME.SENT,
          );

          assert.deepEqual(agentSessions.calls, []);
          assert.equal(
            yield* sentLineStands(owner, onRetired.conversationId, sentLineId("key-eve")),
            false,
          );
          assert.deepEqual(claudeCode.calls, [`send:${nativeSession}`]);
          assert.equal(claudeCode.messages[0]?.lineId, sentLineId("key-native"));
        }),
    );

    it.effect(
      "a message to an agent on the retired runtime, its session recorded as every one's was, is refused as ended whoever paid for it, Vespin's key, an API key since removed, or none recorded, and one to an agent on Claude Code whose API key was since removed is refused by name; nothing reaches the retired runtime and no payer moves",
      () =>
        Effect.gen(function* () {
          const { owner, taskId } = yield* openTeam;
          const bare = yield* openGithubUser();

          const bareTask = yield* createTask(bare, {
            organizationId: yield* openWorkspace(bare),
            name: "Invitations",
          });

          const onRetiredAs = (
            starter: string,
            onTask: string,
            payer: AgentPayer | undefined,
            runtime: "eve" | "claude_code" = "eve",
          ) =>
            Effect.map(
              createAgent(starter, {
                taskId: onTask,
                idempotencyKey: randomUUID(),
                model: "anthropic/claude-opus-5.5",
                effort: "high",
                descriptionSnapshot: "# Invitations\n",
                prompt: null,
                repository: null,
                runtime,
                payer,
              }),
              (started) => Option.getOrThrow(started).agent,
            );

          const appText = yield* onRetiredAs(owner, taskId, AGENT_PAYER.APP);
          const unrecorded = yield* onRetiredAs(bare, bareTask.id, undefined);
          const retiredKeyRemoved = yield* onRetiredAs(bare, bareTask.id, AGENT_PAYER.API_KEY);

          for (const [starter, agent] of [
            [owner, appText],
            [bare, unrecorded],
            [bare, retiredKeyRemoved],
          ] as const) {
            yield* claimRuntimeSession(
              { userId: starter, conversationId: agent.conversationId },
              `wrun_${agent.id}`,
              new Date(0),
            );
          }

          const nativeKeyRemoved = yield* onRetiredAs(
            bare,
            bareTask.id,
            AGENT_PAYER.API_KEY,
            "claude_code",
          );

          const { agentSessions } = runtimes();
          const writer = storeWriter({ tools: CODER_TOOL_SET });

          const send = (starter: string, agent: Agent) =>
            Effect.gen(function* () {
              const sessions = yield* routedSessions(starter);

              return yield* Effect.result(
                steerAgent(sessions, writer, starter, agent, {
                  text: "Expire invitations after a week.",
                  clientKey: randomUUID(),
                  sender: { kind: MESSAGE_SENDER.MEMBER, userId: starter },
                }),
              );
            });

          for (const [name, starter, agent] of [
            ["Vespin's key paid, an API key saved since", owner, appText],
            ["no payer recorded, no API key", bare, unrecorded],
            ["its API key removed", bare, retiredKeyRemoved],
            ["on Claude Code, its API key removed", bare, nativeKeyRemoved],
          ] as const) {
            const sent = yield* send(starter, agent);
            assert.ok(Result.isFailure(sent), name);
            assert.deepEqual(
              sent.failure,
              agent === nativeKeyRemoved
                ? credentialMissing(MODEL_PROVIDER.ANTHROPIC)
                : HOSTED_REFUSAL.AGENT_RETIRED,
              name,
            );
            const routing = Option.getOrThrow(yield* readAgentRouting(starter, agent.id));
            assert.deepEqual(
              [routing.runtime, routing.payer],
              [
                agent === nativeKeyRemoved ? "claude_code" : "eve",
                agent === unrecorded
                  ? null
                  : agent === appText
                    ? AGENT_PAYER.APP
                    : AGENT_PAYER.API_KEY,
              ],
              name,
            );
          }

          assert.deepEqual(agentSessions.calls, []);
        }),
    );

    it.effect(
      "a rewind ends a Claude Code agent's runner before it cuts and cuts nothing where the runner could not be ended, and cuts the one of an agent on the retired runtime, whose session ended, with nothing to stop and nothing asked of the retired runtime",
      () =>
        Effect.gen(function* () {
          const { owner, taskId } = yield* openTeam;
          const onRetired = yield* agentOn(owner, taskId, "eve");
          const onClaudeCode = yield* agentOn(owner, taskId, "claude_code");
          const unhalted = yield* agentOn(owner, taskId, "claude_code");
          const { agentSessions, claudeCode, native } = runtimes();
          const nativeSession = `${NATIVE_SESSION_PREFIX.claude_code}000000000001-${randomUUID()}`;
          const lines = new Map<string, string>();

          for (const [agent, sessionId] of [
            [onRetired, "wrun_eve"],
            [onClaudeCode, nativeSession],
            [unhalted, `${nativeSession}0`],
          ] as const) {
            const target = { userId: owner, conversationId: agent.conversationId };
            yield* claimRuntimeSession(target, sessionId, new Date(0));
            const lineId = randomUUID();
            lines.set(agent.id, lineId);
            yield* (yield* Database).insert(messages).values({
              id: lineId,
              ...target,
              seq: 100,
              clientId: `line-${agent.id}`,
              role: MESSAGE_ROLE.USER,
              parts: [{ type: "text", text: "Expire invitations after a week." }],
              placedAt: new Date(0),
            });
          }

          const rewind = (agent: Agent) =>
            rewoundAgent(owner, agent, lines.get(agent.id) ?? "").pipe(
              Effect.provide(native),
              Effect.result,
            );

          const db = yield* Database;

          const standing = (agent: Agent) =>
            Effect.map(
              db
                .select({ id: messages.id })
                .from(messages)
                .where(eq(messages.id, lines.get(agent.id) ?? "")),
              (rows) => rows.length,
            );

          // A rewind to a line that is not there is refused before anything is stopped.
          const missing = yield* rewoundAgent(owner, onClaudeCode, randomUUID()).pipe(
            Effect.provide(native),
            Effect.result,
          );

          assert.deepEqual(missing, Result.fail(HOSTED_REFUSAL.NOT_FOUND));
          assert.deepEqual(claudeCode.calls, []);

          const retiredRewound = yield* rewind(onRetired);
          const nativeRewound = yield* rewind(onClaudeCode);
          claudeCode.answers.halts = false;
          const refused = yield* rewind(unhalted);

          assert.ok(Result.isSuccess(retiredRewound));
          assert.ok(Result.isSuccess(nativeRewound));
          assert.deepEqual(refused, Result.fail(HOSTED_REFUSAL.UNAVAILABLE));
          // Each is stopped before the cut and again after it, and a runner that could not be ended is not cut.
          assert.deepEqual(agentSessions.calls, []);
          assert.deepEqual(claudeCode.calls, [
            `halt:${nativeSession}:${onClaudeCode.conversationId}`,
            `halt:${nativeSession}:${onClaudeCode.conversationId}`,
            `halt:${nativeSession}0:${unhalted.conversationId}`,
          ]);
          assert.deepEqual(
            [yield* standing(onRetired), yield* standing(onClaudeCode), yield* standing(unhalted)],
            [0, 0, 1],
          );
        }),
    );

    it.effect(
      "a clear ends a Claude Code agent's runner, lets its session go, and marks the transcript, and refuses an agent on the retired runtime with nothing stopped",
      () =>
        Effect.gen(function* () {
          const { owner, taskId } = yield* openTeam;
          const onRetired = yield* agentOn(owner, taskId, "eve");
          const onClaudeCode = yield* agentOn(owner, taskId, "claude_code");
          const { claudeCode, native } = runtimes();
          const writer = storeWriter({ tools: CODER_TOOL_SET });
          const nativeSession = `${NATIVE_SESSION_PREFIX.claude_code}000000000001-${randomUUID()}`;
          const target = { userId: owner, conversationId: onClaudeCode.conversationId };
          yield* claimRuntimeSession(target, nativeSession, new Date(0));
          yield* recordAgentNativeSession(owner, onClaudeCode.id, "cli-session");

          const retired = yield* clearedAgent(writer, owner, onRetired).pipe(
            Effect.provide(native),
            Effect.result,
          );

          const cleared = yield* clearedAgent(writer, owner, onClaudeCode).pipe(
            Effect.provide(native),
            Effect.result,
          );

          assert.deepEqual(retired, Result.fail(HOSTED_REFUSAL.INVALID_REQUEST));
          assert.ok(Result.isSuccess(cleared));
          assert.deepEqual(claudeCode.calls, [
            `halt:${nativeSession}:${onClaudeCode.conversationId}`,
          ]);
          const routing = yield* readAgentRouting(owner, onClaudeCode.id);
          assert.equal(Option.getOrUndefined(routing)?.nativeSession, null);

          const rows = yield* (yield* Database)
            .select({ parts: messages.parts })
            .from(messages)
            .where(eq(messages.conversationId, onClaudeCode.conversationId));

          // SAFETY: a message's parts are stored as its UI parts, each naming its type.
          assert.deepEqual(
            rows.flatMap((row) => (row.parts as { type: string }[]).map((part) => part.type)),
            ["data-session-cleared"],
          );
        }),
    );

    it.effect(
      "a Stop and a retire of a session reach the harness its conversation now runs on, not the one its id was minted by, and an account that reaches no conversation recording it goes by the id",
      () =>
        Effect.gen(function* () {
          const { owner, teammate, taskId } = yield* openTeam;
          const stranger = yield* openGithubUser();
          const onClaudeCode = yield* agentOn(owner, taskId, "claude_code");
          const { claudeCode, codex, native } = runtimes();
          const session = `${NATIVE_SESSION_PREFIX.claude_code}000000000001-${randomUUID()}`;
          yield* claimRuntimeSession(
            { userId: owner, conversationId: onClaudeCode.conversationId },
            session,
            new Date(0),
          );
          // The conversation moves to Codex while its session keeps the id Claude Code minted.
          yield* (yield* Database)
            .update(conversations)
            .set({ runtime: CONVERSATION_RUNTIME.CODEX })
            .where(eq(conversations.id, onClaudeCode.conversationId));

          const sessions = yield* routedSessions(teammate).pipe(Effect.provide(native));
          yield* sessions.cancel(session, "turn-1");
          yield* sessions.reset(session);
          assert.deepEqual([heard(codex), heard(claudeCode)], [["cancel", "reset"], []]);

          const strangers = yield* routedSessions(stranger).pipe(Effect.provide(native));
          yield* strangers.cancel(session, "turn-1");
          assert.deepEqual([heard(codex), heard(claudeCode)], [["cancel", "reset"], ["cancel"]]);
        }),
    );

    it.effect(
      "a Stop names a Claude Code agent's turn under way by the turn's own id, and finds none under way on the session of an agent on the retired runtime, which nothing is asked of",
      () =>
        Effect.gen(function* () {
          const { owner, taskId } = yield* openTeam;
          const onRetired = yield* agentOn(owner, taskId, "eve");
          const onClaudeCode = yield* agentOn(owner, taskId, "claude_code");
          const { agentSessions, claudeCode, native } = runtimes();
          const writer = storeWriter({ tools: CODER_TOOL_SET });
          const nativeSession = `${NATIVE_SESSION_PREFIX.claude_code}000000000001-${randomUUID()}`;

          const sessionOf = new Map([
            [onRetired.conversationId, "wrun_eve"],
            [onClaudeCode.conversationId, nativeSession],
          ]);

          const nativeTurn = randomUUID();

          for (const [agent, runtimeTurnId] of [
            [onRetired, "turn_3"],
            [onClaudeCode, nativeTurn],
          ] as const) {
            const target = { userId: owner, conversationId: agent.conversationId };
            yield* claimRuntimeSession(
              target,
              sessionOf.get(agent.conversationId) ?? "",
              new Date(0),
            );
            const write = yield* writer;
            yield* write.enqueueTurn(target, {
              turnId: agent === onRetired ? randomUUID() : nativeTurn,
              runtimeTurnId,
              origin: TURN_ORIGIN.TYPED,
            });
          }

          yield* stoppedTurn(writer, owner, onRetired).pipe(Effect.provide(native));
          yield* stoppedTurn(writer, owner, onClaudeCode).pipe(Effect.provide(native));

          assert.deepEqual(agentSessions.calls, []);
          assert.deepEqual(claudeCode.calls, [`cancel:${nativeSession}:${nativeTurn}`]);
        }),
    );

    it.effect(
      "who may write to an agent its starter's plan pays for: any member, as today, its words reaching the harness acting for the starter, whose Claude plan pays",
      () =>
        Effect.gen(function* () {
          const { owner, teammate, taskId } = yield* openTeam;
          const onRetired = yield* agentOn(owner, taskId, "eve");
          const onClaudeCode = yield* agentOn(owner, taskId, "claude_code");
          const { claudeCode, actingFor, native } = runtimes();
          const writer = storeWriter({ tools: CODER_TOOL_SET });
          yield* claimRuntimeSession(
            { userId: owner, conversationId: onClaudeCode.conversationId },
            `${NATIVE_SESSION_PREFIX.claude_code}000000000001-x`,
            new Date(0),
          );
          const sessions = yield* routedSessions(teammate).pipe(Effect.provide(native));

          const line = {
            text: "Also the emails.",
            clientKey: "key-teammate",
            sender: { kind: MESSAGE_SENDER.MEMBER, userId: teammate } as const,
          };

          // A teammate's words reach the harness, acting for the starter whose plan pays.
          assert.equal(
            yield* steerAgent(sessions, writer, teammate, onClaudeCode, line),
            STEER_OUTCOME.SENT,
          );
          assert.deepEqual(heard(claudeCode), ["send"]);
          assert.deepEqual(actingFor, [owner]);
          // And a teammate's Stop is admitted: the agent runs no turn, so it stops nothing.
          yield* stoppedTurn(writer, teammate, onClaudeCode).pipe(Effect.provide(native));

          assert.equal(
            yield* steerAgent(sessions, writer, owner, onClaudeCode, {
              ...line,
              clientKey: randomUUID(),
              sender: { kind: MESSAGE_SENDER.MEMBER, userId: owner },
            }),
            STEER_OUTCOME.SENT,
          );

          // The model reads a teammate's line behind the label naming them by their link, and the starter's as it is.
          const texts = claudeCode.messages.map((sent) =>
            Array.isArray(sent.message)
              ? sent.message.flatMap((part) => (part.type === "text" ? [part.text] : []))
              : [sent.message],
          );

          assert.match(
            texts[0]?.[0] ?? "",
            new RegExp(
              `^\\[sender: \\[@Test User\\]\\(https://vespin\\.dev/[^/]+/person/${teammate}\\), a teammate\\]$`,
              "u",
            ),
          );
          assert.deepEqual(texts[0]?.slice(1), ["Also the emails."]);
          assert.equal(claudeCode.messages[1]?.message, "Also the emails.");

          // The row keeps the teammate's words as they typed them, its sender in its own column.
          const [kept] = yield* (yield* Database)
            .select({ parts: messages.parts })
            .from(messages)
            .where(eq(messages.clientId, sentLineId("key-teammate")));

          assert.deepEqual(
            kept?.parts.flatMap((part) => (part.type === "text" ? [part.text] : [])),
            ["Also the emails."],
          );

          const routing = Option.getOrThrow(yield* readAgentRouting(owner, onClaudeCode.id));
          const retired = Option.getOrThrow(yield* readAgentRouting(owner, onRetired.id));
          assert.deepEqual(
            [
              yield* writesToAgent(owner, onClaudeCode, routing),
              yield* writesToAgent(teammate, onClaudeCode, routing),
              yield* writesToAgent(teammate, onRetired, retired),
            ],
            [true, true, true],
          );
        }),
    );

    it.effect.each(GEMINI_PLAN_SENDERS)(
      "a line from $name to an agent its starter's Google AI plan pays for is taken: $taken",
      ({ by, sender, taken }) =>
        Effect.gen(function* () {
          const { owner, teammate, taskId } = yield* openTeam;
          const onPlan = yield* agentOn(owner, taskId, "claude_code");
          // Note that the rule reads the payer the agent's last launch recorded, whichever harness runs it.
          yield* recordAgentPayer(owner, onPlan.id, AGENT_PAYER.GEMINI_SUBSCRIPTION, null);
          const { native } = runtimes();
          yield* claimRuntimeSession(
            { userId: owner, conversationId: onPlan.conversationId },
            `${NATIVE_SESSION_PREFIX.claude_code}000000000001-x`,
            new Date(0),
          );
          const account = by === "owner" ? owner : teammate;
          const sessions = yield* routedSessions(account).pipe(Effect.provide(native));

          const sent = yield* Effect.result(
            steerAgent(sessions, storeWriter({ tools: CODER_TOOL_SET }), account, onPlan, {
              text: "Also the emails.",
              clientKey: randomUUID(),
              sender: geminiPlanSender(sender, account),
            }),
          );

          assert.deepEqual(
            sent,
            taken ? Result.succeed(STEER_OUTCOME.SENT) : Result.fail(HOSTED_REFUSAL.NOT_PERMITTED),
          );
        }),
    );

    it.effect.each(GEMINI_PLAN_LAST_PAYERS)(
      "a Gemini agent whose last launch ran $name takes no teammate's line, and gives no teammate its sandbox, while its starter keeps the Google AI plan its next launch may spend",
      ({ payer }) =>
        Effect.gen(function* () {
          const { owner, teammate, taskId } = yield* openTeam;
          yield* saveCredential(owner, PROVIDER_KEY_PROVIDER.GOOGLE, PROVIDER_KEY_KIND.GEMINI_PLAN);

          const started = yield* createAgent(owner, {
            taskId,
            idempotencyKey: randomUUID(),
            model: "google/gemini-4-neon",
            effort: "high",
            descriptionSnapshot: "# Invitations\n",
            prompt: null,
            repository: null,
            runtime: CONVERSATION_RUNTIME.GEMINI,
            payer,
          });

          const onKey = Option.getOrThrow(started).agent;
          const sessions = yield* routedSessions(teammate).pipe(Effect.provide(runtimes().native));

          const sent = yield* Effect.result(
            steerAgent(sessions, storeWriter({ tools: CODER_TOOL_SET }), teammate, onKey, {
              text: "Also the emails.",
              clientKey: randomUUID(),
              sender: { kind: MESSAGE_SENDER.MEMBER, userId: teammate },
            }),
          );

          assert.deepEqual(sent, Result.fail(HOSTED_REFUSAL.NOT_PERMITTED));

          // The plan's sign-in is written into the sandbox, so its Terminal and its browser's driving are the starter's alone.
          assert.deepEqual(
            yield* Effect.result(reachedAgentSession(teammate, onKey.id)),
            Result.fail(HOSTED_REFUSAL.NOT_PERMITTED),
          );
          assert.ok(Result.isSuccess(yield* Effect.result(reachedAgentSession(owner, onKey.id))));

          assert.deepEqual(
            [yield* reachesAgentSandbox(teammate, onKey), yield* reachesAgentSandbox(owner, onKey)],
            [false, true],
          );
        }),
    );

    it.effect(
      "a Codex agent's every call reaches Codex acting for its starter, through the router, the agent doors' composition, a message, and a Stop, and neither the retired runtime nor Claude Code hears it",
      () =>
        Effect.gen(function* () {
          const { owner, teammate, taskId } = yield* openTeam;
          const onCodex = yield* agentOn(owner, taskId, "codex");
          const { agentSessions, claudeCode, codex, actingFor, native } = runtimes();

          const sessions = yield* routedSessions(teammate).pipe(Effect.provide(native));
          const session = yield* everyCall(sessions, onCodex);
          assert.ok(session.startsWith(NATIVE_SESSION_PREFIX.codex));
          // The harness claims the record as it opens (`runner-sessions.ts`), which this fake stands in for.
          yield* claimRuntimeSession(
            { userId: owner, conversationId: onCodex.conversationId },
            session,
            new Date(0),
          );
          assert.deepEqual(heard(codex), ["open", "send", "cancel", "reset"]);
          assert.deepEqual(actingFor, [owner, owner, teammate, teammate]);

          // The agent doors' and the planner's router.
          const route = yield* sessionsRouter.pipe(Effect.provide(native));
          yield* route(owner).open(messageTo(onCodex));
          assert.deepEqual(heard(codex), ["open", "send", "cancel", "reset", "open"]);

          // A message from the composer, under its line's own id.
          const writer = storeWriter({ tools: CODER_TOOL_SET });
          assert.equal(
            yield* steerAgent(sessions, writer, teammate, onCodex, {
              text: "Also the emails.",
              clientKey: "key-codex",
              sender: { kind: MESSAGE_SENDER.MEMBER, userId: teammate },
            }),
            STEER_OUTCOME.SENT,
          );
          assert.equal(codex.messages.at(-1)?.lineId, sentLineId("key-codex"));

          // A Stop names the turn under way by its own id: the one the message queued, which its runner took.
          const target = { userId: owner, conversationId: onCodex.conversationId };
          const turnId = Option.getOrThrow(yield* queuedTurnOf(onCodex.conversationId));
          const write = yield* writer;
          yield* write.enqueueTurn(target, {
            turnId,
            runtimeTurnId: turnId,
            origin: TURN_ORIGIN.TYPED,
          });
          yield* write.consume(target, {
            kind: RUN_EVENT.TURN_STARTED,
            conversationId: sessionKey(onCodex.conversationId),
            turnId,
            sequence: 1,
            origin: RUN_TURN_ORIGIN.TYPED,
            trigger: TURN_TRIGGER.ASK,
            at: yield* Clock.currentTimeMillis,
          });
          yield* stoppedTurn(writer, owner, onCodex).pipe(Effect.provide(native));
          assert.ok(
            codex.calls.at(-1)?.startsWith("cancel:") && codex.calls.at(-1)?.endsWith(turnId),
          );

          assert.deepEqual([agentSessions.calls, claudeCode.calls], [[], []]);
        }),
    );

    it.effect(
      "a Codex agent whose starter's ChatGPT sign-in refuses is refused by name, signed out, OpenAI unreachable, the plan's limit reached or the account not eligible, and nothing turns to the retired runtime",
      () =>
        Effect.gen(function* () {
          const { owner, taskId } = yield* openTeam;
          const onCodex = yield* agentOn(owner, taskId, "codex");
          const { agentSessions, codex, native } = runtimes();
          yield* claimRuntimeSession(
            { userId: owner, conversationId: onCodex.conversationId },
            `${NATIVE_SESSION_PREFIX.codex}${randomUUID()}`,
            new Date(0),
          );
          const sessions = yield* routedSessions(owner).pipe(Effect.provide(native));

          const send = Effect.result(
            steerAgent(sessions, storeWriter({ tools: CODER_TOOL_SET }), owner, onCodex, {
              text: "Also the emails.",
              clientKey: randomUUID(),
              sender: { kind: MESSAGE_SENDER.MEMBER, userId: owner },
            }),
          );

          const refusals: string[] = [];

          for (const refusal of Object.values(PLAN_REFUSAL)) {
            codex.answers.planRefusal = refusal;
            codex.answers.status = refusal === PLAN_REFUSAL.UNREACHABLE ? 503 : 403;
            const sent = yield* send;
            assert.ok(Result.isFailure(sent) && "error" in sent.failure, refusal);
            refusals.push(sent.failure.error);
          }

          assert.deepEqual(refusals, [
            HOSTED_REFUSAL.AGENT_PLAN_SIGNED_OUT.error,
            HOSTED_REFUSAL.AGENT_PLAN_SIGNED_OUT.error,
            HOSTED_REFUSAL.AGENT_PLAN_SIGNED_OUT.error,
            HOSTED_REFUSAL.AGENT_PLAN_UNREACHABLE.error,
            HOSTED_REFUSAL.AGENT_PLAN_LIMIT_REACHED.error,
            HOSTED_REFUSAL.AGENT_PLAN_INELIGIBLE.error,
          ]);
          assert.deepEqual(agentSessions.calls, []);
        }),
    );

    it.effect(
      "a Claude Code agent whose starter's Claude plan is refused or at its limit is refused by name, the limit with the reset Claude Code named, and nothing turns to the retired runtime",
      () =>
        Effect.gen(function* () {
          const { owner, taskId } = yield* openTeam;
          const onClaudeCode = yield* agentOn(owner, taskId, "claude_code");
          const { agentSessions, claudeCode, native } = runtimes();
          yield* claimRuntimeSession(
            { userId: owner, conversationId: onClaudeCode.conversationId },
            `${NATIVE_SESSION_PREFIX.claude_code}000000000001-x`,
            new Date(0),
          );
          const sessions = yield* routedSessions(owner).pipe(Effect.provide(native));

          const send = Effect.result(
            steerAgent(sessions, storeWriter({ tools: CODER_TOOL_SET }), owner, onClaudeCode, {
              text: "Also the emails.",
              clientKey: randomUUID(),
              sender: { kind: MESSAGE_SENDER.MEMBER, userId: owner },
            }),
          );

          claudeCode.answers.status = 422;
          claudeCode.answers.planRefusal = PLAN_REFUSAL.SIGNED_OUT;
          const refused = yield* send;
          const resetsAt = Date.UTC(2026, 9, 21, 15, 40);
          claudeCode.answers.planRefusal = PLAN_REFUSAL.LIMIT_REACHED;
          claudeCode.answers.planResetsAt = resetsAt;
          const limited = yield* send;

          assert.ok(Result.isFailure(refused) && Result.isFailure(limited));
          assert.deepEqual(
            [refused.failure, limited.failure],
            [
              HOSTED_REFUSAL.AGENT_PLAN_SIGNED_OUT,
              { ...HOSTED_REFUSAL.AGENT_PLAN_LIMIT_REACHED, resetsAt },
            ],
          );
          assert.deepEqual(agentSessions.calls, []);
        }),
    );

    it.effect(
      "a Claude Code agent whose starter's API key is saved but unreadable, or gone, is refused by name rather than as the service down, and nothing turns to the retired runtime",
      () =>
        Effect.gen(function* () {
          const { owner, taskId } = yield* openTeam;
          const onClaudeCode = yield* agentOn(owner, taskId, "claude_code");
          const { agentSessions, claudeCode, native } = runtimes();
          yield* claimRuntimeSession(
            { userId: owner, conversationId: onClaudeCode.conversationId },
            `${NATIVE_SESSION_PREFIX.claude_code}000000000001-x`,
            new Date(0),
          );
          const sessions = yield* routedSessions(owner).pipe(Effect.provide(native));

          const send = Effect.result(
            steerAgent(sessions, storeWriter({ tools: CODER_TOOL_SET }), owner, onClaudeCode, {
              text: "Also the emails.",
              clientKey: randomUUID(),
              sender: { kind: MESSAGE_SENDER.MEMBER, userId: owner },
            }),
          );

          claudeCode.answers.status = 422;
          claudeCode.answers.keyRefusal = KEY_REFUSAL.UNREADABLE;
          const unreadable = yield* send;
          claudeCode.answers.keyRefusal = KEY_REFUSAL.MISSING;
          const missing = yield* send;

          assert.ok(Result.isFailure(unreadable) && Result.isFailure(missing));
          assert.deepEqual(
            [unreadable.failure, missing.failure],
            [HOSTED_REFUSAL.AGENT_API_KEY_UNREADABLE, HOSTED_REFUSAL.AGENT_CREDENTIAL_MISSING],
          );
          assert.deepEqual(agentSessions.calls, []);
        }),
    );

    it.effect(
      "where no native harness is provided, nor a relay to one, a Claude Code agent is refused by name and the retired runtime hears nothing",
      () =>
        Effect.gen(function* () {
          const { owner, taskId } = yield* openTeam;
          const onClaudeCode = yield* agentOn(owner, taskId, "claude_code");
          const { agentSessions } = runtimes();
          yield* claimRuntimeSession(
            { userId: owner, conversationId: onClaudeCode.conversationId },
            `${NATIVE_SESSION_PREFIX.claude_code}000000000001-x`,
            new Date(0),
          );
          const sessions = yield* routedSessions(owner);

          const sent = yield* Effect.result(
            steerAgent(sessions, storeWriter({ tools: CODER_TOOL_SET }), owner, onClaudeCode, {
              text: "Also the emails.",
              clientKey: randomUUID(),
              sender: { kind: MESSAGE_SENDER.MEMBER, userId: owner },
            }),
          );

          assert.ok(Result.isFailure(sent));
          assert.equal(sent.failure.error, HOSTED_REFUSAL.NATIVE_AGENT_NOT_HERE.error);
          assert.deepEqual(agentSessions.calls, []);
        }),
    );
  },
);

const CATALOG = modelCatalogOf([
  {
    id: "anthropic/claude-opus-5.5",
    name: "Claude Opus 5.5",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: ["low", "medium", "high", "max"],
  },
  {
    id: "anthropic/claude-opus-5.5-fast",
    name: "Claude Opus 5.5 (Fast)",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: ["low", "medium", "high", "max"],
  },
  {
    id: "openai/gpt-5.5",
    name: "GPT-5.5",
    provider: MODEL_PROVIDER.OPENAI,
    efforts: ["low", "medium", "high"],
  },
  {
    id: "openai/gpt-5.5-fast",
    name: "GPT-5.5 (Fast)",
    provider: MODEL_PROVIDER.OPENAI,
    efforts: ["low", "medium", "high"],
  },
]);

/** The catalog with a GPT model it lists no fast version of, as AI Gateway lists every GPT model. */
const PLAN_CATALOG = modelCatalogOf([
  {
    id: "anthropic/claude-opus-5.5",
    name: "Claude Opus 5.5",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: ["low", "medium", "high", "max"],
  },
  {
    id: "openai/gpt-5.5",
    name: "GPT-5.5",
    provider: MODEL_PROVIDER.OPENAI,
    efforts: ["low", "medium", "high"],
  },
  {
    id: "openai/gpt-5.5-fast",
    name: "GPT-5.5 (Fast)",
    provider: MODEL_PROVIDER.OPENAI,
    efforts: ["low", "medium", "high"],
  },
  {
    id: "openai/gpt-6.1-sol",
    name: "GPT-6.1 Sol",
    provider: MODEL_PROVIDER.OPENAI,
    efforts: ["low", "high"],
  },
  {
    id: "openai/gpt-6.1-sol-ultrafast",
    name: "GPT-6.1 Sol (Ultrafast)",
    provider: MODEL_PROVIDER.OPENAI,
    efforts: ["low", "high"],
  },
]);

/** How the owner's ChatGPT sign-in stands: none, one Codex launches on, one OpenAI signed out, or one sealed under a key the ring no longer holds. */
type SignIn = "none" | "signed_in" | "signed_out" | "rotated_out";

/** A host as every host registers now: one that works in every repository on its own GitHub sign-in. */
const HOST_LAYOUT = { ...DEVICE_LAYOUT, capabilities: [DEVICE_CAPABILITY.GITHUB_SIGN_IN] };

/** A workspace connected to GitHub, its owner keeping a Claude setup-token and a ChatGPT sign-in where asked. */
const openStarter = (setupToken: boolean, chatGpt: SignIn = "none") =>
  Effect.gen(function* () {
    const owner = yield* openGithubUser();
    const workspaceId = yield* openWorkspace(owner);
    const installation = INSTALLATIONS[installationsConnected++];
    assert.ok(installation);
    yield* connectWorkspaceGitHub(workspaceId, installation);

    if (setupToken) {
      const ring = parseKeyRing(Redacted.make(RING));
      assert.ok(Result.isSuccess(ring));

      const kind = {
        userId: owner,
        provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
        kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
      };

      yield* saveProviderKey(
        owner,
        kind.provider,
        kind.kind,
        sealProviderKey(ring.success, kind, Redacted.make("sk-ant-oat01-fixture")),
        "sk-ant-oat…ture",
        null,
        new Date(0),
      );
    }

    if (chatGpt !== "none") {
      const ring = parseKeyRing(
        Redacted.make(
          chatGpt === "rotated_out" ? `2:${Buffer.alloc(32, 9).toString("base64")}` : RING,
        ),
      );

      assert.ok(Result.isSuccess(ring));
      const accessExpiresAt = new Date(3_600_000);

      const { sealed, hint } = sealCodexDeviceCredentials(ring.success, owner, {
        accessToken: "access-0",
        refreshToken: "refresh-0",
        idToken: "id-token-0",
        accountId: "chatgpt-subject",
        chatgptAccountId: undefined,
        accessExpiresAt,
      });

      yield* saveProviderKey(
        owner,
        PROVIDER_KEY_PROVIDER.OPENAI,
        PROVIDER_KEY_KIND.CHATGPT_OAUTH,
        sealed,
        hint,
        null,
        new Date(0),
        accessExpiresAt,
      );

      if (chatGpt === "signed_out") {
        const [row] = yield* listProviderKeyRows(owner, PROVIDER_KEY_KIND.CHATGPT_OAUTH);
        assert.ok(row);
        yield* setProviderKeyStatus(
          owner,
          PROVIDER_KEY_PROVIDER.OPENAI,
          row.sealedKey,
          PROVIDER_KEY_STATUS.INVALID,
          new Date(0),
        );
      }
    }

    return { owner, workspaceId };
  });

/** The account's own Anthropic API key, saved as Settings saves one. */
/** An API key of the provider's saved for the owner, which a harness runs the provider's models on where no plan pays. */
const saveApiKey = (
  owner: string,
  provider: typeof PROVIDER_KEY_PROVIDER.ANTHROPIC | typeof PROVIDER_KEY_PROVIDER.OPENAI,
) => saveCredential(owner, provider, PROVIDER_KEY_KIND.API_KEY);

/** A credential of the kind given, sealed under the ring, kept for the account. */
const saveCredential = (
  owner: string,
  provider: ProviderKeyProvider,
  credential: ProviderKeyKind,
) =>
  Effect.gen(function* () {
    const ring = parseKeyRing(Redacted.make(RING));
    assert.ok(Result.isSuccess(ring));
    const kind = { userId: owner, provider, kind: credential };
    yield* saveProviderKey(
      owner,
      kind.provider,
      kind.kind,
      sealProviderKey(ring.success, kind, Redacted.make(`${provider}-api-key-fixture`)),
      "sk-…ture",
      null,
      new Date(0),
    );
  });

/** The provider of a case's model, by its catalog id's prefix. */
const providerOfCase = (model: string): ModelProvider =>
  model.startsWith(`${MODEL_PROVIDER.OPENAI}/`) ? MODEL_PROVIDER.OPENAI : MODEL_PROVIDER.ANTHROPIC;

/** A Start refused because no credential of the account's pays for the provider named, which the refusal carries. */
function assertCredentialMissing(
  started: Result.Result<unknown, HostedRefusal | ModelChoiceRefused>,
  provider: ModelProvider,
  name: string,
): void {
  assert.ok(Result.isFailure(started) && "error" in started.failure, name);
  assert.deepEqual(started.failure, credentialMissing(provider), name);
}

/** A Start on the task, on the model given at high effort. */
const startOn = (taskId: string, model: string, key = randomUUID()) => ({
  taskId,
  prompt: "Fix the flaky test.",
  idempotencyKey: key,
  choice: { model, effort: "high" },
});

/** A Start, as `startOn`, on a task the owner makes in the workspace on the repository. */
const startIn = (owner: string, workspaceId: string, model: string) =>
  Effect.map(
    createTask(owner, { organizationId: workspaceId, repository: `${RELAY.owner}/${RELAY.name}` }),
    (made) => startOn(made.id, model),
  );

it.layer(Layer.merge(getTestDB(), REACHED))(
  "a Start decides the runtime and its first payer",
  (it) => {
    it.effect(
      "an account with a setup-token starts a Claude agent on Claude Code paid by its plan; a GPT model or an account with no setup-token, none with an API key, is refused by name with the provider, since Vespin's key pays for no coding agent, and a function with no harness refuses it as not here rather than run it on the retired runtime; each leaves no agent",
      () =>
        Effect.gen(function* () {
          const cases = [
            {
              name: "Claude, setup-token",
              token: true,
              model: "anthropic/claude-opus-5.5",
              native: true,
              on: "claude_code",
            },
            {
              name: "a GPT model",
              token: true,
              model: "openai/gpt-5.5",
              native: true,
              on: MODEL_PROVIDER.OPENAI,
            },
            {
              name: "no plan connected",
              token: false,
              model: "anthropic/claude-opus-5.5",
              native: true,
              on: MODEL_PROVIDER.ANTHROPIC,
            },
            {
              name: "no harness here, nor a relay to one",
              token: true,
              model: "anthropic/claude-opus-5.5",
              native: false,
              on: "not_here",
            },
          ] as const;

          for (const each of cases) {
            const { owner, workspaceId } = yield* openStarter(each.token);
            const { agentSessions, claudeCode, native } = runtimes();

            const layers = Layer.mergeAll(
              githubReaching(INSTALLATIONS).layer,
              CATALOG,
              environment(),
              ...(each.native ? [native] : []),
            );

            const ask = yield* startIn(owner, workspaceId, each.model);

            const started = yield* Effect.result(
              startAgent(routedSessions(owner), owner, ask).pipe(Effect.provide(layers)),
            );

            if (each.on !== "claude_code") {
              if (each.on === "not_here") {
                assert.deepEqual(started, Result.fail(HOSTED_REFUSAL.NATIVE_AGENT_NOT_HERE));
              } else {
                assertCredentialMissing(started, each.on, each.name);
              }

              assert.ok(Option.isNone(yield* readAgentByKey(owner, ask.idempotencyKey)));
              assert.deepEqual([heard(agentSessions), heard(claudeCode)], [[], []], each.name);
              continue;
            }

            assert.ok(Result.isSuccess(started), each.name);

            const routing = Option.getOrThrow(
              yield* readAgentRouting(owner, started.success.agent.id),
            );

            assert.deepEqual(
              [routing.runtime, routing.payer],
              ["claude_code", AGENT_PAYER.CLAUDE_SUBSCRIPTION],
              each.name,
            );
            assert.deepEqual([heard(agentSessions), heard(claudeCode)], [[], ["open"]], each.name);
          }
        }),
    );

    it.effect(
      "a Start naming one of its starter's devices runs only with that device there lately, pinned to it on the model's harness, on the machine's own login with nothing saved in Vespin; Codex on a device with none checked, Cursor on one that keeps no Cursor SDK, a repository on a host from before it works in every repository on its own GitHub sign-in, or the device gone or away, is refused by name and leaves no agent",
      () =>
        Effect.gen(function* () {
          const cases = [
            {
              name: "a Mac there, Claude",
              mac: true,
              model: "anthropic/claude-opus-5.5",
              refused: undefined,
              runs: ["claude_code", AGENT_PAYER.MAC_SIGN_IN],
            },
            {
              name: "a GPT model on a Mac that checked a Codex",
              mac: true,
              codex: true,
              model: "openai/gpt-5.5",
              refused: undefined,
              runs: ["codex", AGENT_PAYER.MAC_SIGN_IN],
            },
            {
              name: "a Cursor model on a Mac that keeps Cursor's SDK",
              mac: true,
              cursor: true,
              model: "cursor/grok-4.7",
              refused: undefined,
              runs: ["cursor", AGENT_PAYER.MAC_SIGN_IN],
            },
            {
              name: "a Cursor model on a Mac that keeps no Cursor SDK",
              mac: true,
              model: "cursor/grok-4.7",
              refused: LOCAL_AGENT_REFUSAL.CURSOR,
            },
            {
              name: "the device gone",
              mac: false,
              model: "anthropic/claude-opus-5.5",
              refused: LOCAL_AGENT_REFUSAL.MAC_AWAY,
            },
            {
              name: "the device registered, but away",
              mac: true,
              away: true,
              model: "anthropic/claude-opus-5.5",
              refused: LOCAL_AGENT_REFUSAL.MAC_AWAY,
            },
            {
              name: "a GPT model on a Mac that checked no Codex",
              mac: true,
              model: "openai/gpt-5.5",
              refused: LOCAL_AGENT_REFUSAL.CODEX,
            },
            {
              name: "the device there, but still getting ready",
              mac: true,
              setup: DEVICE_SETUP.PREPARING,
              model: "anthropic/claude-opus-5.5",
              refused: LOCAL_AGENT_REFUSAL.PREPARING,
            },
            {
              name: "a repository on a host from before it works in every repository on its own GitHub sign-in",
              mac: true,
              predatesOwnSignIn: true,
              model: "anthropic/claude-opus-5.5",
              refused: LOCAL_AGENT_REFUSAL.GITHUB_SIGN_IN,
            },
          ] as const;

          for (const each of cases) {
            const { owner, workspaceId } = yield* openStarter(false);
            const deviceId = randomUUID();
            // Note that Cursor's models are offered only with the account's Cursor agents on.
            yield* writeAccountPreferences(owner, { experiments: { [EXPERIMENT.CURSOR]: true } });

            if (each.mac) {
              yield* registerDevice(owner, {
                id: deviceId,
                name: "Studio",
                ...DEVICE_LAYOUT,
                ...("codex" in each ? { codexExecutable: CODEX_EXECUTABLE } : undefined),
                ...("cursor" in each ? { cursorSdk: CURSOR_SDK } : undefined),
                ...("setup" in each ? { setup: each.setup } : undefined),
                capabilities: "predatesOwnSignIn" in each ? [] : [DEVICE_CAPABILITY.GITHUB_SIGN_IN],
              });
            }

            const task = yield* createTask(owner, {
              organizationId: workspaceId,
              name: "Invitations",
              repository: `${RELAY.owner}/${RELAY.name}`,
            });

            if ("away" in each)
              yield* TestClock.adjust(Duration.sum(THIS_MAC.FRESH, Duration.seconds(1)));
            const { native } = runtimes();

            const ask = {
              ...startOn(task.id, each.model),
              runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId },
            };

            const started = yield* Effect.result(
              startAgent(routedSessions(owner), owner, ask).pipe(
                Effect.provide(
                  Layer.mergeAll(
                    githubReaching(INSTALLATIONS).layer,
                    CATALOG,
                    environment(),
                    native,
                  ),
                ),
              ),
            );

            const made = yield* readAgentByKey(owner, ask.idempotencyKey);

            if (each.refused !== undefined) {
              assert.ok(Result.isFailure(started), each.name);
              assert.deepEqual(started.failure, localAgentRefused(each.refused), each.name);
              assert.ok(Option.isNone(made), each.name);
              continue;
            }

            assert.ok(Result.isSuccess(started), each.name);
            assert.deepEqual(
              Option.map(made, (agent) => [agent.machine, agent.deviceId]),
              Option.some([AGENT_MACHINE.DEVICE, deviceId]),
              each.name,
            );

            const routing = Option.getOrThrow(
              yield* readAgentRouting(owner, started.success.agent.id),
            );

            assert.deepEqual([routing.runtime, routing.payer], each.runs, each.name);
          }
        }),
    );

    it.effect(
      "a Start handed words or the description on a task with no repository runs in the cloud with no checkout, and one naming a branch there is refused rather than dropping it",
      () =>
        Effect.gen(function* () {
          const { owner, workspaceId } = yield* openStarter(true);

          const task = yield* createTask(owner, {
            organizationId: workspaceId,
            name: "Release notes",
            repository: null,
          });

          const { native } = runtimes();
          const words = startOn(task.id, "anthropic/claude-opus-5.5");

          const description = {
            ...startOn(task.id, "anthropic/claude-opus-5.5"),
            prompt: undefined,
          };

          for (const ask of [words, description]) {
            const started = yield* startAgent(routedSessions(owner), owner, ask).pipe(
              Effect.provide(Layer.mergeAll(CATALOG, environment(), native)),
              Effect.result,
            );

            assert.ok(Result.isSuccess(started));
            assert.deepEqual(
              [
                started.success.agent.taskId,
                started.success.agent.repository,
                started.success.agent.machine,
              ],
              [task.id, null, AGENT_MACHINE.VERCEL],
            );
          }

          const onBranch = {
            ...startOn(task.id, "anthropic/claude-opus-5.5"),
            branch: "luke/stacked",
          };

          const branched = yield* startAgent(routedSessions(owner), owner, onBranch).pipe(
            Effect.provide(Layer.mergeAll(CATALOG, environment(), native)),
            Effect.result,
          );

          assert.deepEqual(branched, Result.fail(HOSTED_REFUSAL.NO_REPOSITORY));
          assert.ok(Option.isNone(yield* readAgentByKey(owner, onBranch.idempotencyKey)));
        }),
    );

    it.effect(
      "a Start runs where the agent it is started from runs, and a teammate's continue from the owner's agent on the owner's device naming no place takes it up in the cloud; a device away is refused by name",
      () =>
        Effect.gen(function* () {
          const { owner, workspaceId } = yield* openStarter(true);
          const deviceId = randomUUID();
          yield* registerDevice(owner, { id: deviceId, name: "Studio", ...HOST_LAYOUT });
          const teammate = yield* openGithubUser();
          yield* joinWorkspace(workspaceId, teammate);
          yield* saveApiKey(teammate, PROVIDER_KEY_PROVIDER.ANTHROPIC);
          const onDevice = { machine: AGENT_MACHINE.DEVICE, deviceId } as const;

          const task = yield* createTask(owner, {
            organizationId: workspaceId,
            name: "Invitations",
            repository: `${RELAY.owner}/${RELAY.name}`,
          });

          const { native } = runtimes();

          const layers = Layer.mergeAll(
            githubReaching(INSTALLATIONS).layer,
            CATALOG,
            environment(),
            native,
          );

          const start = (userId: string, ask: Parameters<typeof startAgent>[2]) =>
            Effect.result(
              startAgent(routedSessions(userId), userId, ask).pipe(Effect.provide(layers)),
            );

          const whereRuns = (
            started: { readonly agent: { readonly id: string } },
            userId: string,
          ) =>
            Effect.map(readAgent(userId, started.agent.id), (agent) =>
              Option.map(agent, (each) => [each.machine, each.deviceId ?? null]),
            );

          // Its owner's agent runs on the owner's device it names.
          const ownedAsk = { ...startOn(task.id, "anthropic/claude-opus-5.5"), runsOn: onDevice };
          const owned = yield* start(owner, ownedAsk);
          assert.ok(Result.isSuccess(owned));
          assert.deepEqual(
            yield* whereRuns(owned.success, owner),
            Option.some([AGENT_MACHINE.DEVICE, deviceId]),
          );

          // A continue runs where its source runs, though its starter's pick is the cloud now.
          yield* keepRunsOnPick(owner, { machine: AGENT_MACHINE.VERCEL });

          const continued = yield* start(owner, {
            taskId: task.id,
            prompt: undefined,
            idempotencyKey: randomUUID(),
            choice: undefined,
            from: { agentId: owned.success.agent.id },
          });

          assert.ok(Result.isSuccess(continued));
          assert.deepEqual(
            yield* whereRuns(continued.success, owner),
            Option.some([AGENT_MACHINE.DEVICE, deviceId]),
          );

          // A teammate's continue from the owner's agent on the device, naming no place, runs in the cloud, since a device runs its owner's agents alone.
          const theirContinue = {
            taskId: task.id,
            prompt: undefined,
            idempotencyKey: randomUUID(),
            choice: undefined,
            from: { agentId: owned.success.agent.id },
          };

          const theirContinued = yield* start(teammate, theirContinue);
          assert.ok(Result.isSuccess(theirContinued), JSON.stringify(theirContinued));
          assert.deepEqual(
            yield* whereRuns(theirContinued.success, teammate),
            Option.some([AGENT_MACHINE.VERCEL, null]),
          );

          // A device away is refused by name, and no agent is made.
          yield* TestClock.adjust(Duration.sum(THIS_MAC.FRESH, Duration.seconds(1)));
          const away = { ...startOn(task.id, "anthropic/claude-opus-5.5"), runsOn: onDevice };
          const refused = yield* start(owner, away);
          assert.ok(Result.isFailure(refused));
          assert.deepEqual(refused.failure, localAgentRefused(LOCAL_AGENT_REFUSAL.MAC_AWAY));
          assert.ok(Option.isNone(yield* readAgentByKey(owner, away.idempotencyKey)));

          // A retry of a Start already made is answered with its agent, though its device is away now.
          const retried = yield* start(owner, ownedAsk);
          assert.ok(Result.isSuccess(retried));
          assert.equal(retried.success.agent.id, owned.success.agent.id);

          // A continue from an agent on a host its starter removed is refused by name, not as away, and no agent is made.
          yield* enrollOwnDevice(owner, {
            id: deviceId,
            version: "0.1.0",
            secretHash: `secret-${randomUUID()}`,
          });
          assert.notEqual(yield* removeHost(owner, deviceId), undefined);

          const fromRemoved = {
            taskId: task.id,
            prompt: undefined,
            idempotencyKey: randomUUID(),
            choice: undefined,
            from: { agentId: owned.success.agent.id },
          };

          const removed = yield* start(owner, fromRemoved);
          assert.ok(Result.isFailure(removed));
          assert.deepEqual(removed.failure, HOSTED_REFUSAL.DEVICE_REMOVED);
          assert.ok(Option.isNone(yield* readAgentByKey(owner, fromRemoved.idempotencyKey)));
        }),
    );

    it.effect(
      "a Start naming where it runs runs there, from another agent too, and keeps it as its starter's last pick; one naming none runs where its starter's newest agent on the task runs, never a teammate's, else where its starter last named, else in the cloud; a device named that is a teammate's or never registered is refused and leaves no agent",
      () =>
        Effect.gen(function* () {
          const { owner, workspaceId } = yield* openStarter(true);
          const studio = randomUUID();
          yield* registerDevice(owner, { id: studio, name: "Studio", ...HOST_LAYOUT });
          const teammate = yield* openGithubUser();
          yield* joinWorkspace(workspaceId, teammate);
          yield* saveApiKey(teammate, PROVIDER_KEY_PROVIDER.ANTHROPIC);
          const den = randomUUID();
          yield* registerDevice(teammate, { id: den, name: "Den", ...HOST_LAYOUT });
          const onStudio = { machine: AGENT_MACHINE.DEVICE, deviceId: studio } as const;
          const inCloud = { machine: AGENT_MACHINE.VERCEL } as const;

          const taskIn = () =>
            createTask(owner, {
              organizationId: workspaceId,
              name: "Invitations",
              repository: `${RELAY.owner}/${RELAY.name}`,
            });

          const { native } = runtimes();

          const layers = Layer.mergeAll(
            githubReaching(INSTALLATIONS).layer,
            CATALOG,
            environment(),
            native,
          );

          const start = (userId: string, ask: Parameters<typeof startAgent>[2]) =>
            Effect.result(
              startAgent(routedSessions(userId), userId, ask).pipe(Effect.provide(layers)),
            );

          const runsAt = (userId: string, ask: Parameters<typeof startAgent>[2]) =>
            Effect.gen(function* () {
              const started = yield* start(userId, ask);
              assert.ok(Result.isSuccess(started), JSON.stringify(started));
              const { machine, deviceId } = started.success.agent;

              return [machine, deviceId ?? null];
            });

          const model = "anthropic/claude-opus-5.5";
          const task = yield* taskIn();

          // Named, it runs there, and the place is kept as the pick.
          const named = { ...startOn(task.id, model), runsOn: onStudio };
          assert.deepEqual(yield* runsAt(owner, named), [AGENT_MACHINE.DEVICE, studio]);
          assert.deepEqual(yield* readRunsOnPick(owner), Option.some(onStudio));
          // A teammate's Start naming none is not decided by the owner's agent: with no pick of their own, it runs in the cloud.
          assert.deepEqual(yield* runsAt(teammate, startOn(task.id, model)), [
            AGENT_MACHINE.VERCEL,
            null,
          ]);
          // The owner's runs where the owner's newest agent there runs, not the teammate's newer one.
          assert.deepEqual(yield* runsAt(owner, startOn(task.id, model)), [
            AGENT_MACHINE.DEVICE,
            studio,
          ]);
          // An automation's run runs in the cloud over the owner's pick, and is no agent of the owner's
          // there: on a task where only it stands, the pick decides.
          const other = yield* taskIn();

          const automated = {
            ...startOn(other.id, model),
            automationOrigin: {
              name: "Nightly checks",
              firing: { kind: AUTOMATION_FIRING.SCHEDULE, dueAt: 0 },
              prompt: "Fix the flaky test.",
            },
          };

          assert.deepEqual(yield* runsAt(owner, automated), [AGENT_MACHINE.VERCEL, null]);
          assert.deepEqual(yield* runsAt(owner, startOn(other.id, model)), [
            AGENT_MACHINE.DEVICE,
            studio,
          ]);

          // A continue naming the cloud moves its source's work there, and the pick follows.
          const moved = {
            taskId: task.id,
            prompt: undefined,
            idempotencyKey: randomUUID(),
            choice: undefined,
            from: {
              agentId: Option.getOrThrow(yield* readAgentByKey(owner, named.idempotencyKey)).id,
            },
            runsOn: inCloud,
          };

          assert.deepEqual(yield* runsAt(owner, moved), [AGENT_MACHINE.VERCEL, null]);
          assert.deepEqual(yield* readRunsOnPick(owner), Option.some(inCloud));

          // A teammate's device named is refused with its name and owner, an unknown one as away; neither makes an agent or a pick.
          for (const [deviceId, refusal] of [
            [
              den,
              localAgentRefused(LOCAL_AGENT_REFUSAL.NOT_OWNER, { name: "Den", owner: "Test User" }),
            ],
            [randomUUID(), localAgentRefused(LOCAL_AGENT_REFUSAL.MAC_AWAY)],
          ] as const) {
            const ask = {
              ...startOn(task.id, model),
              runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId },
            };

            assert.deepEqual(yield* start(owner, ask), Result.fail(refusal));
            assert.ok(Option.isNone(yield* readAgentByKey(owner, ask.idempotencyKey)));
          }

          assert.deepEqual(yield* readRunsOnPick(owner), Option.some(inCloud));
        }),
    );

    it.effect(
      "a Mac is offered as running Claude models whatever the account saved in Vespin, since its agents run on its own logins, GPT models only on a Mac that checked a Codex, and Cursor's only on one that keeps Cursor's SDK",
      () =>
        Effect.gen(function* () {
          const cases = [
            {
              name: "no Codex checked",
              codex: false,
              cursor: false,
              providers: [MODEL_PROVIDER.ANTHROPIC],
            },
            {
              name: "a Codex checked",
              codex: true,
              cursor: false,
              providers: [MODEL_PROVIDER.ANTHROPIC, MODEL_PROVIDER.OPENAI],
            },
            {
              name: "Cursor's SDK kept",
              codex: false,
              cursor: true,
              providers: [MODEL_PROVIDER.ANTHROPIC, MODEL_PROVIDER.CURSOR],
            },
          ] as const;

          for (const each of cases) {
            const { owner } = yield* openStarter(false);
            yield* registerDevice(owner, {
              id: randomUUID(),
              name: "Studio",
              ...DEVICE_LAYOUT,
              ...(each.codex ? { codexExecutable: CODEX_EXECUTABLE } : undefined),
              ...(each.cursor ? { cursorSdk: CURSOR_SDK } : undefined),
            });

            const offers = yield* macOffers(owner).pipe(
              Effect.provide(Layer.mergeAll(environment(), runtimes().native)),
            );

            assert.deepEqual(
              offers.map((offer) => [offer.name, offer.providers]),
              [["Studio", each.providers]],
              each.name,
            );
          }
        }),
    );

    it.effect(
      "a device is offered with where its setup stands while it gets ready or after it failed, and with none once it registers ready, as a device from before setups always does",
      () =>
        Effect.gen(function* () {
          const { owner } = yield* openStarter(true, "none");
          const id = randomUUID();

          const offered = Effect.map(
            macOffers(owner).pipe(Effect.provide(Layer.mergeAll(environment(), runtimes().native))),
            (offers) => offers.map((offer) => [offer.name, offer.setup, offer.setupFailure]),
          );

          const register = (setup: Partial<Pick<DeviceRegistration, "setup" | "setupFailure">>) =>
            registerDevice(owner, { id, name: "Studio", ...DEVICE_LAYOUT, ...setup });

          yield* register({ setup: DEVICE_SETUP.PREPARING });
          assert.deepEqual(yield* offered, [["Studio", DEVICE_SETUP.PREPARING, undefined]]);
          yield* register({ setup: DEVICE_SETUP.FAILED, setupFailure: "gh could not be had" });
          assert.deepEqual(yield* offered, [
            ["Studio", DEVICE_SETUP.FAILED, "gh could not be had"],
          ]);
          yield* register({});
          assert.deepEqual(yield* offered, [["Studio", undefined, undefined]]);
        }),
    );

    it.effect(
      "a Start's first message stands in a native agent's transcript as the line awaiting its turn, its id handed to the runner, which names it back as it takes it, on Claude Code and Codex alike, kept as the Start's prompt and sent by the agent whose start_agent asked where one did",
      () =>
        Effect.gen(function* () {
          const layers = (native: ReturnType<typeof runtimes>["native"]) =>
            Layer.mergeAll(githubReaching(INSTALLATIONS).layer, CATALOG, environment(), native);

          const cases = [
            {
              name: "Claude Code",
              token: true,
              chatGpt: "none",
              model: "anthropic/claude-opus-5.5",
            },
            { name: "Codex", token: false, chatGpt: "signed_in", model: "openai/gpt-5.5" },
          ] as const;

          for (const each of cases) {
            const { owner, workspaceId } = yield* openStarter(each.token, each.chatGpt);
            const { claudeCode, codex, native } = runtimes();

            const started = yield* startAgent(
              routedSessions(owner),
              owner,
              yield* startIn(owner, workspaceId, each.model),
            ).pipe(Effect.provide(layers(native)));

            const [handed] = [...claudeCode.messages, ...codex.messages];
            assert.ok(handed?.lineId !== undefined, each.name);
            assert.ok(
              yield* sentLineStands(owner, started.agent.conversationId, handed.lineId),
              each.name,
            );
          }

          // An automation's run says its prompt as the automation, never as its creator.
          const automated = yield* openStarter(true);
          const byAutomation = runtimes();

          const run = yield* startAgent(routedSessions(automated.owner), automated.owner, {
            ...(yield* startIn(
              automated.owner,
              automated.workspaceId,
              "anthropic/claude-opus-5.5",
            )),
            automationOrigin: {
              name: "Nightly checks",
              firing: { kind: AUTOMATION_FIRING.SCHEDULE, dueAt: 0 },
              prompt: "Fix the flaky test.",
            },
          }).pipe(Effect.provide(layers(byAutomation.native)));

          const lineId = byAutomation.claudeCode.messages[0]?.lineId ?? "";
          const db = yield* Database;

          const [said] = yield* db
            .select({
              sender: messages.sender,
              senderName: messages.senderName,
              metadata: messages.metadata,
            })
            .from(messages)
            .where(eq(messages.clientId, lineId));

          assert.deepEqual(said, {
            sender: MESSAGE_SENDER.AUTOMATION,
            senderName: "Nightly checks",
            // A schedule's run carries its owner's prompt alone.
            metadata: { channel: "automation", outside_words: false },
          });
          assert.ok(run.agent.conversationId !== "");

          // A member's Start sends its prompt as the member; another agent's start_agent, as that agent.
          const byAgent = yield* openStarter(true);
          const agentRuns = runtimes();

          const starting = yield* startAgent(
            routedSessions(byAgent.owner),
            byAgent.owner,
            yield* startIn(byAgent.owner, byAgent.workspaceId, "anthropic/claude-opus-5.5"),
          ).pipe(Effect.provide(layers(agentRuns.native)));

          yield* startAgent(routedSessions(byAgent.owner), byAgent.owner, {
            ...(yield* startIn(byAgent.owner, byAgent.workspaceId, "anthropic/claude-opus-5.5")),
            startedBy: starting.agent,
          }).pipe(Effect.provide(layers(agentRuns.native)));
          const opened = [];

          for (const handed of agentRuns.claudeCode.messages) {
            const [row] = yield* db
              .select({
                sender: messages.sender,
                senderAgentId: messages.senderAgentId,
                metadata: messages.metadata,
              })
              .from(messages)
              .where(eq(messages.clientId, handed.lineId ?? ""));

            opened.push(row);
          }

          const prompt = { channel: "start", brief: "prompt" };
          assert.deepEqual(opened, [
            { sender: MESSAGE_SENDER.MEMBER, senderAgentId: null, metadata: prompt },
            { sender: MESSAGE_SENDER.AGENT, senderAgentId: starting.agent.id, metadata: prompt },
          ]);

          const keyed = yield* openStarter(false);
          yield* saveApiKey(keyed.owner, PROVIDER_KEY_PROVIDER.ANTHROPIC);
          const onRetired = runtimes();
          yield* startAgent(
            routedSessions(keyed.owner),
            keyed.owner,
            yield* startIn(keyed.owner, keyed.workspaceId, "anthropic/claude-opus-5.5"),
          ).pipe(Effect.provide(layers(onRetired.native)));
          assert.equal(onRetired.agentSessions.messages[0]?.lineId, undefined);
        }),
    );

    it.effect(
      "a Start a Call opens a call into routes by credential as any Start does: an account whose Claude plan or API key pays records Claude Code, and one with neither is refused by name",
      () =>
        Effect.gen(function* () {
          const layers = (native: ReturnType<typeof runtimes>["native"]) =>
            Layer.mergeAll(githubReaching(INSTALLATIONS).layer, CATALOG, environment(), native);

          const callIn = (owner: string, workspaceId: string) =>
            Effect.map(startIn(owner, workspaceId, "anthropic/claude-opus-5.5"), (ask) => ({
              ...ask,
              call: true,
            }));

          const planned = yield* openStarter(true);
          const onPlan = runtimes();

          const started = yield* startAgent(
            routedSessions(planned.owner),
            planned.owner,
            yield* callIn(planned.owner, planned.workspaceId),
          ).pipe(Effect.provide(layers(onPlan.native)));

          const routing = Option.getOrThrow(
            yield* readAgentRouting(planned.owner, started.agent.id),
          );

          assert.deepEqual(
            [routing.runtime, routing.payer],
            ["claude_code", AGENT_PAYER.CLAUDE_SUBSCRIPTION],
          );
          assert.deepEqual([heard(onPlan.agentSessions), heard(onPlan.claudeCode)], [[], ["open"]]);
          assert.equal(started.agent.prompt, "Fix the flaky test.");

          const keyed = yield* openStarter(false);
          yield* saveApiKey(keyed.owner, PROVIDER_KEY_PROVIDER.ANTHROPIC);
          const onKey = runtimes();

          const onRetired = yield* startAgent(
            routedSessions(keyed.owner),
            keyed.owner,
            yield* callIn(keyed.owner, keyed.workspaceId),
          ).pipe(Effect.provide(layers(onKey.native)));

          const retiredRouting = Option.getOrThrow(
            yield* readAgentRouting(keyed.owner, onRetired.agent.id),
          );

          // An API key pays a Claude model's agent on Claude Code too, as any Start on one does.
          assert.deepEqual(
            [retiredRouting.runtime, retiredRouting.payer],
            ["claude_code", AGENT_PAYER.API_KEY],
          );

          const none = yield* openStarter(false);
          const refusedOn = runtimes();

          const refused = yield* Effect.result(
            startAgent(
              routedSessions(none.owner),
              none.owner,
              yield* callIn(none.owner, none.workspaceId),
            ).pipe(Effect.provide(layers(refusedOn.native))),
          );

          assertCredentialMissing(refused, MODEL_PROVIDER.ANTHROPIC, "no credential");
        }),
    );

    it.effect(
      "a blank Start routes by credential as any Start does: an account whose Claude plan pays records Claude Code and opens no session until its first words, and one with no credential is refused by name",
      () =>
        Effect.gen(function* () {
          // A blank Start lands on a task, here one naming no repository, so GitHub is never asked.
          const blankIn = (owner: string, workspaceId: string) =>
            Effect.map(
              createTask(owner, { organizationId: workspaceId, name: "Invitations" }),
              (task) => ({
                taskId: task.id,
                prompt: undefined,
                idempotencyKey: randomUUID(),
                choice: { model: "anthropic/claude-opus-5.5", effort: "high" },
                blank: true,
              }),
            );

          const planned = yield* openStarter(true);
          const { agentSessions, claudeCode, native } = runtimes();

          const layers = Layer.mergeAll(
            githubReaching(INSTALLATIONS).layer,
            CATALOG,
            environment(),
            native,
          );

          const started = yield* startAgent(
            routedSessions(planned.owner),
            planned.owner,
            yield* blankIn(planned.owner, planned.workspaceId),
          ).pipe(Effect.provide(layers));

          const routing = Option.getOrThrow(
            yield* readAgentRouting(planned.owner, started.agent.id),
          );

          assert.deepEqual(
            [routing.runtime, routing.payer],
            ["claude_code", AGENT_PAYER.CLAUDE_SUBSCRIPTION],
          );
          assert.deepEqual([heard(agentSessions), heard(claudeCode)], [[], []]);

          const none = yield* openStarter(false);

          const refused = yield* Effect.result(
            startAgent(
              routedSessions(none.owner),
              none.owner,
              yield* blankIn(none.owner, none.workspaceId),
            ).pipe(Effect.provide(layers)),
          );

          assertCredentialMissing(refused, MODEL_PROVIDER.ANTHROPIC, "no credential");
        }),
    );

    it.effect(
      "an account with a ChatGPT sign-in starts a GPT agent on Codex paid by its plan; a sign-in OpenAI signed out or none, none with an API key, is refused by name, and so is a Claude agent with no Claude credential, and a function with no harness refuses it as not here rather than run it on the retired runtime",
      () =>
        Effect.gen(function* () {
          const cases = [
            {
              name: "GPT, signed in",
              chatGpt: "signed_in",
              model: "openai/gpt-5.5",
              native: true,
              on: "codex",
            },
            {
              name: "signed out",
              chatGpt: "signed_out",
              model: "openai/gpt-5.5",
              native: true,
              on: MODEL_PROVIDER.OPENAI,
            },
            {
              name: "a sign-in the ring no longer opens",
              chatGpt: "rotated_out",
              model: "openai/gpt-5.5",
              native: true,
              on: MODEL_PROVIDER.OPENAI,
            },
            {
              name: "no plan connected",
              chatGpt: "none",
              model: "openai/gpt-5.5",
              native: true,
              on: MODEL_PROVIDER.OPENAI,
            },
            {
              name: "no harness here, nor a relay to one",
              chatGpt: "signed_in",
              model: "openai/gpt-5.5",
              native: false,
              on: "not_here",
            },
            {
              name: "a Claude model, no setup-token",
              chatGpt: "signed_in",
              model: "anthropic/claude-opus-5.5",
              native: true,
              on: MODEL_PROVIDER.ANTHROPIC,
            },
          ] as const;

          for (const each of cases) {
            const { owner, workspaceId } = yield* openStarter(false, each.chatGpt);
            const { agentSessions, claudeCode, codex, native } = runtimes();

            const layers = Layer.mergeAll(
              githubReaching(INSTALLATIONS).layer,
              CATALOG,
              environment(),
              ...(each.native ? [native] : []),
            );

            const ask = yield* startIn(owner, workspaceId, each.model);

            const started = yield* Effect.result(
              startAgent(routedSessions(owner), owner, ask).pipe(Effect.provide(layers)),
            );

            if (each.on !== "codex") {
              if (each.on === "not_here") {
                assert.deepEqual(started, Result.fail(HOSTED_REFUSAL.NATIVE_AGENT_NOT_HERE));
              } else {
                assertCredentialMissing(started, each.on, each.name);
              }

              assert.ok(Option.isNone(yield* readAgentByKey(owner, ask.idempotencyKey)));
              assert.deepEqual(
                [heard(agentSessions), heard(codex), heard(claudeCode)],
                [[], [], []],
              );
              continue;
            }

            assert.ok(Result.isSuccess(started), each.name);

            const routing = Option.getOrThrow(
              yield* readAgentRouting(owner, started.success.agent.id),
            );

            assert.deepEqual(
              [routing.runtime, routing.payer],
              ["codex", AGENT_PAYER.CHATGPT_SUBSCRIPTION],
              each.name,
            );
            assert.deepEqual(
              [heard(agentSessions), heard(codex), heard(claudeCode)],
              [[], ["open"], []],
              each.name,
            );
          }
        }),
    );

    it.effect(
      "a Start on Codex whose ChatGPT sign-in refuses the launch is refused by name, leaving no agent, and never starts on the retired runtime",
      () =>
        Effect.gen(function* () {
          const { owner, workspaceId } = yield* openStarter(false, "signed_in");
          const { agentSessions, codex, native } = runtimes();
          codex.answers.open = SESSION_SEND_OUTCOME.FAILED;
          codex.answers.status = 403;
          codex.answers.planRefusal = PLAN_REFUSAL.SIGNED_OUT;
          const ask = yield* startIn(owner, workspaceId, "openai/gpt-5.5");

          const refused = yield* Effect.result(
            startAgent(routedSessions(owner), owner, ask).pipe(
              Effect.provide(
                Layer.mergeAll(githubReaching(INSTALLATIONS).layer, CATALOG, environment(), native),
              ),
            ),
          );

          assert.ok(Result.isFailure(refused) && "error" in refused.failure);
          assert.equal(refused.failure.error, HOSTED_REFUSAL.AGENT_PLAN_SIGNED_OUT.error);
          assert.ok(Option.isNone(yield* readAgentByKey(owner, ask.idempotencyKey)));
          assert.deepEqual([heard(codex), agentSessions.calls], [["open"], []]);
        }),
    );

    it.effect(
      "a Start of a Claude model runs on Claude Code on the plan where the account keeps a subscription of it, a fast version with its own fast mode, and on the API key where it keeps none; with neither, the Start is refused, never run on Vespin's key",
      () =>
        Effect.gen(function* () {
          const cases: readonly {
            readonly name: string;
            readonly plan: boolean;
            readonly apiKey: boolean;
            readonly model: string;
            readonly recorded: readonly [string, AgentPayer | null] | "refused";
          }[] = [
            {
              name: "a subscription, an API key saved too",
              plan: true,
              apiKey: true,
              model: "anthropic/claude-opus-5.5",
              recorded: ["claude_code", AGENT_PAYER.CLAUDE_SUBSCRIPTION],
            },
            {
              name: "a subscription, a fast version",
              plan: true,
              apiKey: false,
              model: "anthropic/claude-opus-5.5-fast",
              recorded: ["claude_code", AGENT_PAYER.CLAUDE_SUBSCRIPTION],
            },
            {
              name: "no subscription, an API key saved, a fast version",
              plan: false,
              apiKey: true,
              model: "anthropic/claude-opus-5.5-fast",
              recorded: ["claude_code", AGENT_PAYER.API_KEY],
            },
            {
              name: "nothing connected",
              plan: false,
              apiKey: false,
              model: "anthropic/claude-opus-5.5",
              recorded: "refused",
            },
          ];

          for (const each of cases) {
            const { owner, workspaceId } = yield* openStarter(each.plan);

            if (each.apiKey) yield* saveApiKey(owner, PROVIDER_KEY_PROVIDER.ANTHROPIC);
            const { agentSessions, claudeCode, native } = runtimes();

            const layers = Layer.mergeAll(
              githubReaching(INSTALLATIONS).layer,
              CATALOG,
              environment(),
              native,
            );

            const result = yield* Effect.result(
              startAgent(
                routedSessions(owner),
                owner,
                yield* startIn(owner, workspaceId, each.model),
              ).pipe(Effect.provide(layers)),
            );

            if (each.recorded === "refused") {
              assertCredentialMissing(result, providerOfCase(each.model), each.name);
              continue;
            }

            assert.ok(Result.isSuccess(result), each.name);
            const started = result.success;

            const routing = Option.getOrThrow(yield* readAgentRouting(owner, started.agent.id));
            assert.deepEqual([routing.runtime, routing.payer], each.recorded, each.name);
            assert.equal(started.agent.model, each.model, each.name);
            assert.deepEqual([heard(agentSessions), heard(claudeCode)], [[], ["open"]], each.name);
          }
        }),
    );

    it.effect(
      "a Start of a GPT model runs on Codex on the plan where the account keeps a ChatGPT sign-in, and on its OpenAI API key where it keeps none, and is refused where neither was saved",
      () =>
        Effect.gen(function* () {
          const cases: readonly {
            readonly name: string;
            readonly signedIn: boolean;
            readonly apiKey:
              | typeof PROVIDER_KEY_PROVIDER.OPENAI
              | typeof PROVIDER_KEY_PROVIDER.ANTHROPIC
              | undefined;
            readonly model: string;
            readonly recorded: readonly [string, AgentPayer | null] | "refused";
          }[] = [
            {
              name: "a sign-in, an API key saved too",
              signedIn: true,
              apiKey: PROVIDER_KEY_PROVIDER.OPENAI,
              model: "openai/gpt-5.5",
              recorded: ["codex", AGENT_PAYER.CHATGPT_SUBSCRIPTION],
            },
            {
              name: "no sign-in, an API key saved",
              signedIn: false,
              apiKey: PROVIDER_KEY_PROVIDER.OPENAI,
              model: "openai/gpt-5.5",
              recorded: ["codex", AGENT_PAYER.API_KEY],
            },
            {
              name: "no sign-in, only an Anthropic API key saved",
              signedIn: false,
              apiKey: PROVIDER_KEY_PROVIDER.ANTHROPIC,
              model: "openai/gpt-5.5",
              recorded: "refused",
            },
          ];

          for (const each of cases) {
            const { owner, workspaceId } = yield* openStarter(
              false,
              each.signedIn ? "signed_in" : "none",
            );

            if (each.apiKey !== undefined) yield* saveApiKey(owner, each.apiKey);
            const { agentSessions, codex, native } = runtimes();

            const layers = Layer.mergeAll(
              githubReaching(INSTALLATIONS).layer,
              CATALOG,
              environment(),
              native,
            );

            const result = yield* Effect.result(
              startAgent(
                routedSessions(owner),
                owner,
                yield* startIn(owner, workspaceId, each.model),
              ).pipe(Effect.provide(layers)),
            );

            if (each.recorded === "refused") {
              assertCredentialMissing(result, providerOfCase(each.model), each.name);
              continue;
            }

            assert.ok(Result.isSuccess(result), each.name);
            const started = result.success;

            const routing = Option.getOrThrow(yield* readAgentRouting(owner, started.agent.id));
            assert.deepEqual([routing.runtime, routing.payer], each.recorded, each.name);
            assert.equal(started.agent.model, each.model, each.name);
            assert.deepEqual(
              [heard(agentSessions), heard(codex)],
              each.recorded[0] === "codex" ? [[], ["open"]] : [["open"], []],
              each.name,
            );
          }
        }),
    );

    it.effect(
      "on a ChatGPT sign-in or an OpenAI API key a GPT fast version is offered beside its model, and a Start on one runs on Codex, which runs it on its fast tier, while its Ultrafast version is offered on the API key alone",
      () =>
        Effect.gen(function* () {
          for (const signedIn of [true, false]) {
            const { owner, workspaceId } = yield* openStarter(
              false,
              signedIn ? "signed_in" : "none",
            );

            // Note that an account with no sign-in pays on its key, which a key saved is, now that ours never does.
            if (!signedIn) yield* saveApiKey(owner, PROVIDER_KEY_PROVIDER.OPENAI);
            const { agentSessions, codex, native } = runtimes();

            const layers = Layer.mergeAll(
              githubReaching(INSTALLATIONS).layer,
              PLAN_CATALOG,
              environment(),
              native,
            );

            const choices = yield* accountModelChoices(owner).pipe(Effect.provide(layers));
            const gpt = choices.offered.filter((model) => model.provider === MODEL_PROVIDER.OPENAI);

            const started = yield* Effect.result(
              startAgent(
                routedSessions(owner),
                owner,
                yield* startIn(owner, workspaceId, "openai/gpt-5.5-fast"),
              ).pipe(Effect.provide(layers)),
            );

            assert.deepEqual(
              gpt.map((model) => model.id),
              [
                "openai/gpt-5.5",
                "openai/gpt-5.5-fast",
                "openai/gpt-6.1-sol",
                ...(signedIn ? [] : ["openai/gpt-6.1-sol-ultrafast"]),
              ],
            );
            assert.ok(Result.isSuccess(started), String(signedIn));
            assert.equal(started.success.agent.model, "openai/gpt-5.5-fast");
            assert.deepEqual(heard(agentSessions), []);
            assert.ok(heard(codex).length > 0, "Codex runs it");
          }
        }),
    );

    it.effect(
      "an account with Cursor agents on has Cursor's list read for a choice on a Cursor model alone, and is offered it in the choices a refusal lists",
      () =>
        Effect.gen(function* () {
          const { owner } = yield* openStarter(false);
          yield* writeAccountPreferences(owner, { experiments: { [EXPERIMENT.CURSOR]: true } });
          let reads = 0;

          const cursor = {
            forAccount: () => {
              reads += 1;

              return Effect.succeed(cursorModelsOf([{ id: "default", displayName: "Auto" }]));
            },
          };

          const accepted = (model: string) =>
            Effect.result(acceptedAgentChoice(owner, { model, effort: "high" })).pipe(
              Effect.provide(PLAN_CATALOG),
              Effect.provideService(CursorModelCatalog, cursor),
            );

          assert.ok(Result.isSuccess(yield* accepted("anthropic/claude-opus-5.5")));
          assert.equal(reads, 0);

          const refused = yield* accepted("openai/no-such-model");
          assert.ok(Result.isFailure(refused));
          assert.ok(refused.failure instanceof ModelChoiceRefused);
          assert.ok(refused.failure.offered.some((model) => model.id === "cursor/auto"));

          reads = 0;

          const onCursor = yield* Effect.result(
            acceptedAgentChoice(owner, { model: "cursor/auto", effort: NO_EFFORT }).pipe(
              Effect.provide(PLAN_CATALOG),
              Effect.provideService(CursorModelCatalog, cursor),
            ),
          );

          assert.ok(Result.isSuccess(onCursor));
          assert.equal(reads, 1);
        }),
    );
  },
);
