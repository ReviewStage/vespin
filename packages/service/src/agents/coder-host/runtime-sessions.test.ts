import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import {
  createAgent,
  readAgent,
  readAgentByKey,
  readAgentRouting,
  recordAgentPayer,
} from "@repo/database/models/agent-store";
import { registerDevice } from "@repo/database/models/device-store";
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
import { type LineSender, storeWriter } from "@repo/database/models/writer";
import { messages } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME, MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { DEVICE_LAYOUT, getTestDB, joinWorkspace, openWorkspace } from "@repo/database/testing";
import {
  AGENT_MACHINE,
  AGENT_PAYER,
  type AgentPayer,
  LOCAL_AGENT_REFUSAL,
} from "@repo/features/agent-wire";
import { AUTOMATION_FIRING } from "@repo/features/automation-wire";
import { DEVICE_CAPABILITY } from "@repo/features/device-agent-wire";
import { MODEL_PROVIDER, type ModelProvider } from "@repo/features/models-wire";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
  type ProviderKeyKind,
  type ProviderKeyProvider,
} from "@repo/features/provider-key-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { sentLineId } from "@repo/wire/host-ids";
import { eq } from "drizzle-orm";
import { Duration, Effect, Layer, Match, Option, Redacted, Result } from "effect";
import { TestClock } from "effect/testing";
import { sealCodexDeviceCredentials } from "../../accounts/chatgpt-credentials.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../../environment.js";
import {
  credentialMissing,
  HOSTED_REFUSAL,
  type HostedRefusal,
  localAgentRefused,
} from "../../http/http-effect.js";
import { type ModelChoiceRefused, modelCatalogOf } from "../../providers/model-catalog.js";
import {
  connectWorkspaceGitHub,
  githubReaching,
  type InstallationFixture,
  openGithubUser,
} from "../../testing/github-app-fake.js";
import { writesToAgent } from "../agent-reach.js";
import {
  type KeyRefusal,
  MACHINE_UP,
  type PlanRefusal,
  SESSION_CANCEL_OUTCOME,
  SESSION_RESET_OUTCOME,
  SESSION_SEND_OUTCOME,
  type SessionMessage,
} from "../sessions/agent-sessions.js";
import { AgentSandbox, type AgentSandboxService } from "../terminal/agent-sandbox.js";
import { THIS_MAC } from "./agent-runtime-choice.js";
import { NATIVE_SESSION_PREFIX } from "./native-runtime.js";
import {
  NativeAgentSessions,
  type NativeSessions,
  RUNNER_ANSWER,
  RUNNER_CHOICE,
  routedSessions,
  TURN_HANDOVER,
  type TurnHandover,
} from "./runtime-sessions.js";
import { startAgent } from "./start.js";
import { STEER_OUTCOME, steerAgent } from "./steer.js";
import { stoppedTurn } from "./stop.js";
import { CODER_TOOL_SET } from "./tool-set.js";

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
  { name: "a teammate", by: "teammate", sender: MESSAGE_SENDER.MEMBER, taken: false },
  {
    name: "an agent a teammate started",
    by: "teammate",
    sender: MESSAGE_SENDER.AGENT,
    taken: false,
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
      "a Gemini agent whose last launch ran $name takes no teammate's line while its starter keeps the Google AI plan its next launch may spend",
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
  },
);
