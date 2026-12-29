import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { APPROVAL_DECISION, INPUT_LINE } from "@repo/agent-runner/protocol";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { forkUnder } from "@repo/database/models/agent-forks";
import {
  type Agent,
  createAgent,
  latestTurnsOfReached,
  readAgent,
  readAgentByKey,
  readAgentRouting,
  takeAgentMentionedServers,
} from "@repo/database/models/agent-store";
import { changeMachine, registerDevice } from "@repo/database/models/device-store";
import { enrollOwnDevice, removeHost } from "@repo/database/models/host-store";
import { readManagerChatPage } from "@repo/database/models/manager-chat-messages";
import { parseKeyRing, sealProviderKey } from "@repo/database/models/provider-key-seal";
import { saveProviderKey } from "@repo/database/models/provider-key-store";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import { keepRunsOnPick, readRunsOnPick } from "@repo/database/models/runs-on-pick";
import { turnStarted, turnUnstarted } from "@repo/database/models/turn-standing";
import { storeWriter } from "@repo/database/models/writer";
import { messages, turns } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME, MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import {
  createTask,
  DEVICE_LAYOUT,
  getTestDB,
  joinWorkspace,
  openManagerAgent,
  openWorkspace,
} from "@repo/database/testing";
import {
  AGENT_CHAT,
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_PAYER,
  type AgentChatHold,
  type AgentPayer,
  type AgentRunsOnRequest,
  LOCAL_AGENT_REFUSAL,
} from "@repo/features/agent-wire";
import { AUTOMATION_FIRING } from "@repo/features/automation-wire";
import { DEVICE_CAPABILITY } from "@repo/features/device-agent-wire";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { PROVIDER_KEY_KIND, PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { SANDBOX_PROVIDER, TURN_STATUS } from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import { eq, inArray } from "drizzle-orm";
import { Array as Arr, Duration, Effect, Layer, Logger, Option, Redacted, Result } from "effect";
import { HttpClient } from "effect/http";
import { TestClock } from "effect/testing";
import { sealCodexDeviceCredentials } from "../../accounts/chatgpt-credentials.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../../environment.js";
import { keptAfterResponse } from "../../http/after-response.js";
import { credentialMissing, HOSTED_REFUSAL, localAgentRefused } from "../../http/http-effect.js";
import {
  ModelChoiceRefused,
  modelCatalogLayer,
  modelCatalogOf,
} from "../../providers/model-catalog.js";
import {
  connectWorkspaceGitHub,
  githubReaching,
  type InstallationFixture,
  openGithubUser,
} from "../../testing/github-app-fake.js";
import { noHostedEnvironment } from "../../testing/hosted-environment.js";
import { posthogConfigured, posthogServing } from "../../testing/posthog-flags.js";
import { agentChoiceWritten } from "../agent-change.js";
import { warmedAgent } from "../agent-lifecycle.js";
import {
  MACHINE_UP,
  SESSION_CANCEL_OUTCOME,
  SESSION_RESET_OUTCOME,
  SESSION_SEND_OUTCOME,
  type SessionMessage,
} from "../sessions/agent-sessions.js";
import { AgentSandbox, type AgentSandboxService } from "../terminal/agent-sandbox.js";
import { queueAfterSettle } from "./agent-queue.js";
import { macOffers, THIS_MAC, teammateMacOffers } from "./agent-runtime-choice.js";
import { FORK_KEY } from "./fork-key.js";
import { chatOfLine } from "./manager-chat-line.js";
import { NATIVE_SESSION_PREFIX } from "./native-runtime.js";
import {
  NativeAgentSessions,
  type NativeSessions,
  RUNNER_ANSWER,
  RUNNER_CHOICE,
  routedSessions,
  runnerApprovalAnswered,
  runnerChoiceApplied,
  runnerWarmed,
  TURN_HANDOVER,
  turnHandedOver,
} from "./runtime-sessions.js";
import { startAgent } from "./start.js";
import { STEER_OUTCOME, steerAgent, steerMemberWords } from "./steer.js";
import { stoppedAgent, stoppedTurn } from "./stop.js";
import { CODER_TOOL_SET } from "./tool-set.js";

function recording(sessionPrefix: string) {
  const calls: string[] = [];
  const messages: SessionMessage[] = [];
  const booted = new Set<string>();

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

        return true;
      }),
    deliverTurn: (sessionId, conversationId) =>
      Effect.sync(() => {
        calls.push(`deliver:${sessionId}:${conversationId}`);

        return TURN_HANDOVER.HANDED;
      }),
    warm: (sessionId, conversationId) =>
      Effect.sync(() => {
        calls.push(`warm:${sessionId}:${conversationId}`);
      }),
    boot: (conversationId) =>
      Effect.sync(() => {
        calls.push(`open:${conversationId}`);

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

        return {
          outcome: SESSION_SEND_OUTCOME.ACCEPTED,
          sessionId: `${sessionPrefix}${randomUUID()}`,
        };
      }),
    send: (sessionId, message) =>
      Effect.sync(() => {
        messages.push(message);

        if (!booted.delete(sessionId)) calls.push(`send:${sessionId}`);

        return { outcome: SESSION_SEND_OUTCOME.ACCEPTED, sessionId, deliveryId: randomUUID() };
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

  return { calls, messages, sessions };
}

type Recording = ReturnType<typeof recording>;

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

const GITHUB = githubReaching(INSTALLATIONS).layer;

const REACHED = Layer.mergeAll(
  GITHUB,
  memorySandbox().layer,
  // SAFETY: no rewind here restores files, so the Terminal's wake is never asked anything.
  Layer.succeed(AgentSandbox, {} as AgentSandboxService),
);

const RING = `1:${Buffer.alloc(32, 7).toString("base64")}`;

function environment(): Layer.Layer<HostedEnvironment> {
  const values: HostedEnvironmentValues = {
    ...noHostedEnvironment,
    providerKeyEncryptionKeys: Redacted.make(RING),
  };

  return Layer.succeed(HostedEnvironment, values);
}

const openTeam = Effect.gen(function* () {
  const owner = yield* openGithubUser();
  const teammate = yield* openGithubUser();
  const workspaceId = yield* openWorkspace(owner);
  yield* saveApiKey(owner, workspaceId, PROVIDER_KEY_PROVIDER.ANTHROPIC);
  yield* saveApiKey(owner, workspaceId, PROVIDER_KEY_PROVIDER.OPENAI);
  yield* joinWorkspace(workspaceId, teammate);
  const task = yield* createTask(owner, { organizationId: workspaceId, name: "Invitations" });

  return { owner, teammate, workspaceId, taskId: task.id };
});

const agentOn = (owner: string, taskId: string, place: AgentPlace = {}) =>
  Effect.gen(function* () {
    const started = yield* createAgent(owner, {
      taskId,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      descriptionSnapshot: "# Invitations\n",
      prompt: null,
      repository: null,
      runtime: "claude_code",
      payer: AGENT_PAYER.CLAUDE_SUBSCRIPTION,
      ...place,
    });

    assert.ok(Option.isSome(started));

    return started.value.agent;
  });

interface AgentPlace {
  readonly machine?: typeof AGENT_MACHINE.DEVICE;
  readonly deviceId?: string;
  readonly sandboxProvider?: typeof SANDBOX_PROVIDER.HOST;
  readonly payer?: typeof AGENT_PAYER.GEMINI_SUBSCRIPTION;
}

const TEAMMATE_REACHES = [
  {
    name: "its starter's Google AI plan pays for",
    place: (_owner: string) =>
      Effect.succeed<AgentPlace>({ payer: AGENT_PAYER.GEMINI_SUBSCRIPTION }),
  },
  {
    name: "on its starter's own Mac",
    place: (owner: string) =>
      Effect.gen(function* () {
        const deviceId = randomUUID();
        yield* registerDevice(owner, { id: deviceId, name: "Studio", ...HOST_LAYOUT });

        return { machine: AGENT_MACHINE.DEVICE, deviceId } satisfies AgentPlace;
      }),
  },
] as const;

const turnForks = posthogServing(FEATURE_FLAG.PARALLEL_MANAGER_TURNS);

const heard = (each: Recording) => each.calls.map((call) => call.split(":")[0]);

it.layer(Layer.merge(getTestDB(), REACHED))(
  "a coding agent's sessions answered by its runtime",
  (it) => {
    it.effect(
      "opening an agent's chat warms its runner in a VM on its starter's Mac as in the cloud, never in a folder there",
      () =>
        Effect.gen(function* () {
          const { owner, taskId } = yield* openTeam;
          const deviceId = randomUUID();
          yield* registerDevice(owner, {
            id: deviceId,
            name: "Studio",
            ...DEVICE_LAYOUT,
            capabilities: [DEVICE_CAPABILITY.RUNS_VMS],
          });
          const { claudeCode, native } = runtimes();

          const warmedOn = (place: AgentPlace) =>
            Effect.gen(function* () {
              const agent = yield* agentOn(owner, taskId, place);
              const sessionId = `${NATIVE_SESSION_PREFIX.claude_code}000000000001-${randomUUID()}`;
              yield* claimRuntimeSession(
                { userId: owner, conversationId: agent.conversationId },
                sessionId,
                new Date(0),
              );
              yield* runnerWarmed(agent).pipe(Effect.provide(native));

              return `warm:${sessionId}:${agent.conversationId}`;
            });

          const inVm = yield* warmedOn({
            machine: AGENT_MACHINE.DEVICE,
            deviceId,
            sandboxProvider: SANDBOX_PROVIDER.HOST,
          });

          yield* warmedOn({ machine: AGENT_MACHINE.DEVICE, deviceId });

          assert.deepEqual(claudeCode.calls, [inVm]);
        }),
    );

    it.effect(
      "a runtime that never provides the native sessions logs an error, while one with no harness to offer logs none, and neither expires an approval",
      () =>
        Effect.gen(function* () {
          const { owner, taskId } = yield* openTeam;
          const agent = yield* agentOn(owner, taskId);
          const target = { userId: owner, conversationId: agent.conversationId };
          yield* claimRuntimeSession(
            target,
            `${NATIVE_SESSION_PREFIX.claude_code}000000000001-${randomUUID()}`,
            new Date(0),
          );

          const levels: string[] = [];

          const recorder = Logger.layer([
            Logger.make(({ logLevel }) => void levels.push(logLevel)),
          ]);

          const answers = Effect.all({
            choice: runnerChoiceApplied(agent),
            approval: runnerApprovalAnswered(agent, {
              type: INPUT_LINE.APPROVAL,
              requestId: randomUUID(),
              decision: APPROVAL_DECISION.ALLOW,
            }),
            handover: turnHandedOver(target),
            warmed: runnerWarmed(agent),
          }).pipe(Effect.provide(recorder));

          const unreached = {
            choice: RUNNER_CHOICE.NOT_LIVE,
            approval: RUNNER_ANSWER.FAILED,
            handover: TURN_HANDOVER.UNREACHED,
            warmed: undefined,
          };

          const noHarness = Layer.succeed(NativeAgentSessions, { sessions: () => Option.none() });
          expect(yield* answers.pipe(Effect.provide(noHarness))).toEqual(unreached);
          expect(levels).toEqual([]);
          expect(yield* answers).toEqual(unreached);
          expect(levels).toEqual(["Error", "Error", "Error", "Error"]);
        }),
    );

    it.effect(
      "a bare wake starts a cloud agent's runner, while its open chat's beat starts none",
      () =>
        Effect.gen(function* () {
          const { owner, taskId } = yield* openTeam;
          const { claudeCode, native } = runtimes();
          const agent = yield* agentOn(owner, taskId);
          const sessionId = `${NATIVE_SESSION_PREFIX.claude_code}000000000001-${randomUUID()}`;
          yield* claimRuntimeSession(
            { userId: owner, conversationId: agent.conversationId },
            sessionId,
            new Date(0),
          );

          const unreached = Layer.succeed(
            HttpClient.HttpClient,
            HttpClient.make(() => Effect.die("unreached")),
          );

          const warmed = (hold?: AgentChatHold) =>
            Effect.flatMap(memberDb(owner), (db) => warmedAgent(db, agent.id, hold)).pipe(
              Effect.provide(Layer.merge(native, unreached)),
            );

          yield* warmed({ chat: AGENT_CHAT.SHOWN, holder: "panel" });
          const onBeat = claudeCode.calls.length;
          yield* warmed();

          assert.deepEqual(
            { onBeat, onWake: claudeCode.calls },
            { onBeat: 0, onWake: [`warm:${sessionId}:${agent.conversationId}`] },
          );
        }),
    );

    it.effect(
      "who may write to an agent its starter's plan pays for: any member, as today, its words reaching the harness acting for the starter, whose Claude plan pays",
      () =>
        Effect.gen(function* () {
          const { owner, teammate, taskId } = yield* openTeam;
          const onClaudeCode = yield* agentOn(owner, taskId);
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
            forkKey: FORK_KEY.OWN_THREAD,
          };

          assert.equal(
            yield* steerAgent(sessions, writer, teammate, onClaudeCode, line),
            STEER_OUTCOME.SENT,
          );
          assert.deepEqual(heard(claudeCode), ["send"]);
          assert.deepEqual(actingFor, [owner]);
          yield* stoppedTurn(writer, teammate, onClaudeCode).pipe(Effect.provide(native));

          assert.equal(
            yield* steerAgent(sessions, writer, owner, onClaudeCode, {
              ...line,
              clientKey: randomUUID(),
              sender: { kind: MESSAGE_SENDER.MEMBER, userId: owner },
            }),
            STEER_OUTCOME.SENT,
          );

          const texts = claudeCode.messages.map((sent) =>
            Arr.isArray(sent.message)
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

          const [kept] = yield* (yield* Database)
            .select({ parts: messages.parts })
            .from(messages)
            .where(eq(messages.clientId, sentLineId("key-teammate")));

          assert.deepEqual(
            kept?.parts.flatMap((part) => (part.type === "text" ? [part.text] : [])),
            ["Also the emails."],
          );
        }),
    );

    it.effect(
      "a server a teammate's line mentions is never added to the agent, and one its starter's line mentions is",
      () =>
        Effect.gen(function* () {
          const { owner, teammate, taskId } = yield* openTeam;
          const agent = yield* agentOn(owner, taskId);
          const { native } = runtimes();
          const writer = storeWriter({ tools: CODER_TOOL_SET });
          yield* claimRuntimeSession(
            { userId: owner, conversationId: agent.conversationId },
            `${NATIVE_SESSION_PREFIX.claude_code}000000000001-x`,
            new Date(0),
          );
          const text = "Look it up with [@docs-search](mention://mcp/docs-search).";

          const sentBy = (userId: string) =>
            Effect.gen(function* () {
              const sessions = yield* routedSessions(userId).pipe(Effect.provide(native));

              expect(
                yield* steerAgent(sessions, writer, userId, agent, {
                  forkKey: FORK_KEY.OWN_THREAD,
                  text,
                  clientKey: randomUUID(),
                  sender: { kind: MESSAGE_SENDER.MEMBER, userId },
                }),
              ).toBe(STEER_OUTCOME.SENT);

              return yield* takeAgentMentionedServers(owner, agent.conversationId);
            });

          expect(yield* sentBy(teammate)).toEqual([]);
          expect(yield* sentBy(owner)).toEqual(["docs-search"]);
        }),
    );

    it.effect("a message a Manager's fork is sent stands in the Manager's chat, and names it", () =>
      Effect.gen(function* () {
        const { owner, workspaceId } = yield* openTeam;
        const manager = yield* openManagerAgent(owner, workspaceId);
        const fork = Option.getOrThrow(yield* forkUnder(manager, "thread:a"));
        const { claudeCode, native } = runtimes();
        yield* claimRuntimeSession(
          { userId: owner, conversationId: fork.conversationId },
          `${NATIVE_SESSION_PREFIX.claude_code}000000000001-x`,
          new Date(0),
        );
        const sessions = yield* routedSessions(owner).pipe(Effect.provide(native));

        const line = {
          forkKey: FORK_KEY.OWN_THREAD,
          text: "Who is invited?",
          clientKey: randomUUID(),
          sender: { kind: MESSAGE_SENDER.MEMBER, userId: owner },
        } as const;

        const sent = yield* steerAgent(
          sessions,
          storeWriter({ tools: CODER_TOOL_SET }),
          owner,
          fork,
          line,
        );

        expect(sent).toBe(STEER_OUTCOME.SENT);
        const chat = yield* readManagerChatPage(yield* memberDb(owner), manager.id, { limit: 5 });
        expect(chat.map(({ text }) => text)).toEqual(["Who is invited?"]);
        expect((yield* chatOfLine(owner, manager, line))?.id).toBe(chat[0]?.id);
        expect(claudeCode.messages.map(({ conversationId }) => conversationId)).toEqual([
          fork.conversationId,
        ]);
        expect(JSON.stringify(claudeCode.messages)).toContain(`message ${chat[0]?.id}:`);
      }),
    );

    it.effect(
      "with the flag on, each thread of a Manager on a Gemini key goes to a fork of its own",
      () =>
        Effect.gen(function* () {
          const { owner, workspaceId } = yield* openTeam;
          yield* saveApiKey(owner, workspaceId, PROVIDER_KEY_PROVIDER.GOOGLE);

          const started = yield* createAgent(owner, {
            taskId: null,
            workspaceId,
            idempotencyKey: randomUUID(),
            model: "google/gemini-4-neon",
            effort: "high",
            repository: null,
            descriptionSnapshot: null,
            prompt: "Look after the invitations.",
            runtime: CONVERSATION_RUNTIME.GEMINI,
            payer: AGENT_PAYER.API_KEY,
            kind: AGENT_KIND.MANAGER,
          });

          const manager = Option.getOrThrow(started).agent;
          yield* TestClock.adjust("1 hour");
          const { claudeCode, native } = runtimes();

          const chatOn = (
            id: string,
            threadRoot: string | null,
            clientKey: string = randomUUID(),
          ) => {
            const chat = { id, threadRoot };

            return steerMemberWords(storeWriter({ tools: CODER_TOOL_SET }), owner, manager, {
              text: "Who is invited?",
              clientKey,
              chat,
              forkKey: FORK_KEY.thread(chat),
            }).pipe(
              Effect.provide(Layer.merge(native, posthogConfigured)),
              Effect.map(({ outcome }) => outcome),
            );
          };

          const heardIn = () => claudeCode.messages.map(({ conversationId }) => conversationId);

          yield* chatOn("aaaa1111", null);
          expect(heardIn()).toEqual([manager.conversationId]);

          turnForks(owner, true);
          const again = randomUUID();
          yield* chatOn("bbbb1111", null, again);
          yield* chatOn("cccc1111", null);
          yield* chatOn("bbbb2222", "bbbb1111");
          expect(yield* chatOn("dddd1111", null, again)).toBe(STEER_OUTCOME.REPEATED);

          const [main, first, second, reply, ...more] = heardIn();
          expect(more).toEqual([]);
          expect(new Set([main, first, second]).size).toBe(3);
          expect(reply).toBe(first);

          const chat = yield* readManagerChatPage(yield* memberDb(owner), manager.id, { limit: 9 });
          expect(chat.map(({ id }) => id).toSorted()).toEqual([
            "aaaa1111",
            "bbbb1111",
            "bbbb2222",
            "cccc1111",
          ]);
        }),
    );

    it.effect("stopping a Manager stops what its forks are answering", () =>
      Effect.gen(function* () {
        const { owner, workspaceId } = yield* openTeam;
        const manager = yield* openManagerAgent(owner, workspaceId);
        const { native } = runtimes();
        const sessions = yield* routedSessions(owner).pipe(Effect.provide(native));
        const writer = storeWriter({ tools: CODER_TOOL_SET });

        const forks = yield* Effect.forEach(["thread:a", "thread:b"], (forkKey) =>
          Effect.map(forkUnder(manager, forkKey), Option.getOrThrow),
        );

        yield* Effect.forEach(forks, (fork) =>
          steerAgent(sessions, writer, owner, fork, {
            forkKey: FORK_KEY.OWN_THREAD,
            text: "Who is invited?",
            clientKey: randomUUID(),
            sender: { kind: MESSAGE_SENDER.MEMBER, userId: owner },
          }),
        );

        const turnsNow = Effect.map(
          latestTurnsOfReached(forks.map(({ conversationId }) => conversationId)),
          (turns) => [...turns.values()].map((turn) => turnStarted(turn) || turnUnstarted(turn)),
        );

        const stop = stoppedAgent(writer, owner, manager).pipe(Effect.provide(native));
        expect(yield* turnsNow).toEqual([true, true]);
        expect(yield* stop).toBe(true);
        expect(yield* turnsNow).toEqual([false, false]);
        expect(yield* stop).toBe(false);
      }),
    );

    it.effect("past ten forks at work, a thread waits, and the longest waiting goes first", () =>
      Effect.gen(function* () {
        const { owner, workspaceId } = yield* openTeam;
        const manager = yield* openManagerAgent(owner, workspaceId);
        const { claudeCode, native } = runtimes();
        const sessions = yield* routedSessions(owner).pipe(Effect.provide(native));

        const forkOf = (thread: number) =>
          Effect.map(forkUnder(manager, `thread:${thread}`), Option.getOrThrow);

        const sentTo = (fork: Agent, text: string) =>
          steerAgent(sessions, storeWriter({ tools: CODER_TOOL_SET }), owner, fork, {
            forkKey: FORK_KEY.OWN_THREAD,
            text,
            clientKey: randomUUID(),
            sender: { kind: MESSAGE_SENDER.MEMBER, userId: owner },
          });

        const endedTurns = (...forks: readonly [Agent, ...Agent[]]) =>
          Effect.gen(function* () {
            const db = yield* Database;
            yield* db
              .update(turns)
              .set({ status: TURN_STATUS.SETTLED, settledAt: new Date(0) })
              .where(
                inArray(
                  turns.conversationId,
                  forks.map(({ conversationId }) => conversationId),
                ),
              );
            yield* queueAfterSettle(forks[0], Effect.succeed).pipe(Effect.provide(native));
          });

        const [first, second, third, ...others] = yield* Effect.forEach(Arr.range(1, 10), forkOf);
        assert.ok(first !== undefined && second !== undefined && third !== undefined);
        const atWork = [first, second, third, ...others];

        expect(yield* Effect.forEach(atWork, (fork) => sentTo(fork, "Start."))).toEqual(
          atWork.map(() => STEER_OUTCOME.SENT),
        );

        const longest = yield* forkOf(11);
        const newest = yield* forkOf(12);
        expect(yield* sentTo(longest, "Waited longest.")).toBe(STEER_OUTCOME.QUEUED);
        yield* TestClock.adjust("1 second");
        expect(yield* sentTo(newest, "Waited less.")).toBe(STEER_OUTCOME.QUEUED);
        expect(yield* sentTo(second, "And this.")).toBe(STEER_OUTCOME.SENT);

        const heardLast = () => claudeCode.messages.slice(11).map((each) => each.conversationId);
        expect(heardLast()).toEqual([]);
        yield* endedTurns(first);
        expect(heardLast()).toEqual([longest.conversationId]);

        yield* TestClock.adjust("1 second");
        const another = yield* forkOf(13);
        expect(yield* sentTo(another, "Waited least.")).toBe(STEER_OUTCOME.QUEUED);
        yield* endedTurns(second, third);
        expect(heardLast()).toEqual(
          [longest, newest, another].map(({ conversationId }) => conversationId),
        );
      }),
    );

    it.effect.each(TEAMMATE_REACHES)(
      "a teammate's line to an agent $name is taken, acting for its starter",
      ({ place }) =>
        Effect.gen(function* () {
          const { owner, teammate, taskId } = yield* openTeam;
          const onIt = yield* agentOn(owner, taskId, yield* place(owner));
          const { claudeCode, actingFor, native } = runtimes();
          yield* claimRuntimeSession(
            { userId: owner, conversationId: onIt.conversationId },
            `${NATIVE_SESSION_PREFIX.claude_code}000000000001-x`,
            new Date(0),
          );
          const sessions = yield* routedSessions(teammate).pipe(Effect.provide(native));

          const sent = yield* steerAgent(
            sessions,
            storeWriter({ tools: CODER_TOOL_SET }),
            teammate,
            onIt,
            {
              forkKey: FORK_KEY.OWN_THREAD,
              text: "Also the emails.",
              clientKey: randomUUID(),
              sender: { kind: MESSAGE_SENDER.MEMBER, userId: teammate },
            },
          );

          assert.equal(sent, STEER_OUTCOME.SENT);
          assert.deepEqual(heard(claudeCode), ["send"]);
          assert.deepEqual(actingFor, [owner]);
        }),
    );

    it.effect(
      "a pick of another provider's model answers without ending the old harness's runner, and words sent at once go to the new harness, the runner ended after the answer",
      () =>
        Effect.gen(function* () {
          const { owner, taskId } = yield* openTeam;
          const onClaudeCode = yield* agentOn(owner, taskId);
          const { claudeCode, codex, native } = runtimes();
          const kept = keptAfterResponse();
          yield* claimRuntimeSession(
            { userId: owner, conversationId: onClaudeCode.conversationId },
            `${NATIVE_SESSION_PREFIX.claude_code}000000000001-x`,
            new Date(0),
          );

          yield* agentChoiceWritten(yield* memberDb(owner), onClaudeCode, {
            model: "openai/gpt-5.5",
            effort: "high",
          }).pipe(Effect.provide(Layer.merge(native, kept.layer)));
          const haltedInPick = heard(claudeCode).includes("halt");

          const picked = Option.getOrThrow(yield* readAgent(owner, onClaudeCode.id));
          const sessions = yield* routedSessions(owner).pipe(Effect.provide(native));

          const sent = yield* steerAgent(
            sessions,
            storeWriter({ tools: CODER_TOOL_SET }),
            owner,
            picked,
            {
              forkKey: FORK_KEY.OWN_THREAD,
              text: "Which model are you on now?",
              clientKey: randomUUID(),
              sender: { kind: MESSAGE_SENDER.MEMBER, userId: owner },
            },
          ).pipe(Effect.provide(Layer.merge(native, kept.layer)));

          yield* kept.run.pipe(Effect.provide(native));

          assert.deepEqual(
            {
              haltedInPick,
              sent,
              claudeCode: heard(claudeCode),
              codex: heard(codex),
            },
            {
              haltedInPick: false,
              sent: STEER_OUTCOME.SENT,
              claudeCode: ["halt"],
              codex: ["send"],
            },
          );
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

const HOST_LAYOUT = { ...DEVICE_LAYOUT, capabilities: [DEVICE_CAPABILITY.GITHUB_SIGN_IN] };

const openStarter = (setupToken: boolean, chatGpt = false) =>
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

      yield* saveProviderKey({
        userId: owner,
        workspaceId,
        provider: kind.provider,
        kind: kind.kind,
        sealed: sealProviderKey(ring.success, kind, Redacted.make("sk-ant-oat01-fixture")),
        hint: "sk-ant-oat…ture",
        fastAccess: null,
        now: new Date(0),
      });
    }

    if (chatGpt) {
      const ring = parseKeyRing(Redacted.make(RING));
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

      yield* saveProviderKey({
        userId: owner,
        workspaceId,
        provider: PROVIDER_KEY_PROVIDER.OPENAI,
        kind: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
        sealed,
        hint,
        fastAccess: null,
        now: new Date(0),
        accessExpiresAt,
      });
    }

    return { owner, workspaceId };
  });

const saveApiKey = (
  owner: string,
  workspaceId: string,
  provider:
    | typeof PROVIDER_KEY_PROVIDER.ANTHROPIC
    | typeof PROVIDER_KEY_PROVIDER.OPENAI
    | typeof PROVIDER_KEY_PROVIDER.GOOGLE,
) =>
  Effect.gen(function* () {
    const ring = parseKeyRing(Redacted.make(RING));
    assert.ok(Result.isSuccess(ring));
    const kind = { userId: owner, provider, kind: PROVIDER_KEY_KIND.API_KEY };
    yield* saveProviderKey({
      userId: owner,
      workspaceId,
      provider: kind.provider,
      kind: kind.kind,
      sealed: sealProviderKey(ring.success, kind, Redacted.make(`${provider}-api-key-fixture`)),
      hint: "sk-…ture",
      fastAccess: null,
      now: new Date(0),
    });
  });

const startOn = (taskId: string, model: string, key = randomUUID()) => ({
  taskId,
  prompt: "Fix the flaky test.",
  idempotencyKey: key,
  choice: { model, effort: "high" },
});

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
          yield* saveApiKey(teammate, workspaceId, PROVIDER_KEY_PROVIDER.ANTHROPIC);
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

          const ownedAsk = { ...startOn(task.id, "anthropic/claude-opus-5.5"), runsOn: onDevice };
          const owned = yield* start(owner, ownedAsk);
          assert.ok(Result.isSuccess(owned));
          assert.deepEqual(
            yield* whereRuns(owned.success, owner),
            Option.some([AGENT_MACHINE.DEVICE, deviceId]),
          );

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

          yield* TestClock.adjust(Duration.sum(THIS_MAC.FRESH, Duration.seconds(1)));
          const away = { ...startOn(task.id, "anthropic/claude-opus-5.5"), runsOn: onDevice };
          const refused = yield* start(owner, away);
          assert.ok(Result.isFailure(refused));
          assert.deepEqual(refused.failure, localAgentRefused(LOCAL_AGENT_REFUSAL.MAC_AWAY));
          assert.ok(Option.isNone(yield* readAgentByKey(owner, away.idempotencyKey)));

          const retried = yield* start(owner, ownedAsk);
          assert.ok(Result.isSuccess(retried));
          assert.equal(retried.success.agent.id, owned.success.agent.id);

          yield* enrollOwnDevice(yield* memberDb(owner), {
            id: deviceId,
            version: "0.1.0",
            secretHash: `secret-${randomUUID()}`,
          });
          assert.notEqual(yield* removeHost(yield* memberDb(owner), deviceId), undefined);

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
      "a Start naming where it runs runs there, from another agent too, and keeps it as its starter's last pick; one naming none runs where its starter's newest agent on the task runs, never a teammate's, else where its starter last named, else in the cloud; a device named that is the Mac of someone its starter shares no workspace with, or one never registered, is refused and leaves no agent",
      () =>
        Effect.gen(function* () {
          const { owner, workspaceId } = yield* openStarter(true);
          const studio = randomUUID();
          yield* registerDevice(owner, { id: studio, name: "Studio", ...HOST_LAYOUT });
          const teammate = yield* openGithubUser();
          yield* joinWorkspace(workspaceId, teammate);
          yield* saveApiKey(teammate, workspaceId, PROVIDER_KEY_PROVIDER.ANTHROPIC);
          const den = randomUUID();
          const outsider = yield* openGithubUser();
          yield* registerDevice(outsider, { id: den, name: "Den", ...HOST_LAYOUT });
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

          const named = { ...startOn(task.id, model), runsOn: onStudio };
          assert.deepEqual(yield* runsAt(owner, named), [AGENT_MACHINE.DEVICE, studio]);
          assert.deepEqual(yield* readRunsOnPick(owner), Option.some(onStudio));
          assert.deepEqual(yield* runsAt(teammate, startOn(task.id, model)), [
            AGENT_MACHINE.VERCEL,
            null,
          ]);
          assert.deepEqual(yield* runsAt(owner, startOn(task.id, model)), [
            AGENT_MACHINE.DEVICE,
            studio,
          ]);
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

          for (const [deviceId, refusal] of [
            [den, localAgentRefused(LOCAL_AGENT_REFUSAL.MAC_AWAY)],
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
      "a reader is offered the Macs of their workspace's teammates that run agents and are not paused, and never an outsider's or their own",
      () =>
        Effect.gen(function* () {
          const { owner, teammate, workspaceId } = yield* openTeam;
          const outsider = yield* openGithubUser();
          yield* openWorkspace(outsider);

          const [studio, garage, attic, den] = [
            randomUUID(),
            randomUUID(),
            randomUUID(),
            randomUUID(),
          ];

          yield* registerDevice(teammate, { id: studio, name: "Studio", ...HOST_LAYOUT });
          yield* registerDevice(teammate, { id: garage, name: "Garage", ...HOST_LAYOUT });
          yield* changeMachine(yield* memberDb(teammate), garage, { runsAgents: false });
          yield* registerDevice(outsider, { id: attic, name: "Attic", ...HOST_LAYOUT });
          yield* registerDevice(owner, { id: den, name: "Den", ...HOST_LAYOUT });

          const listed = (reader: string) =>
            Effect.map(teammateMacOffers(reader), (offers) =>
              offers.map((offer) => [offer.deviceId, offer.owner?.userId, offer.workspaceIds]),
            );

          assert.deepEqual(yield* listed(owner), [[studio, teammate, [workspaceId]]]);
          assert.deepEqual(yield* listed(outsider), []);
        }),
    );

    it.effect("a host offers Google's models only once it reports an agy to run them", () =>
      Effect.gen(function* () {
        const { owner } = yield* openStarter(true);
        const withAgy = randomUUID();
        const without = randomUUID();
        yield* registerDevice(owner, {
          id: withAgy,
          name: "Studio",
          ...HOST_LAYOUT,
          agyExecutable: "/Users/fixture/.local/bin/agy",
        });

        yield* registerDevice(owner, { id: without, name: "Laptop", ...HOST_LAYOUT });

        const offers = yield* macOffers(owner);

        const google = (deviceId: string) =>
          offers
            .find((offer) => offer.deviceId === deviceId)
            ?.providers.includes(MODEL_PROVIDER.GOOGLE);

        assert.deepEqual([google(withAgy), google(without)], [true, false]);
      }),
    );

    it.effect(
      "a device paused from running agents is refused by name when named and offered to clients as paused, a Start naming no place passes it over for the cloud, and once resumed it runs agents again",
      () =>
        Effect.gen(function* () {
          const { owner, workspaceId } = yield* openStarter(true);
          const studio = randomUUID();
          yield* registerDevice(owner, { id: studio, name: "Studio", ...HOST_LAYOUT });
          const onStudio = { machine: AGENT_MACHINE.DEVICE, deviceId: studio } as const;
          const model = "anthropic/claude-opus-5.5";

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

          const start = (ask: Parameters<typeof startAgent>[2]) =>
            Effect.result(
              startAgent(routedSessions(owner), owner, ask).pipe(Effect.provide(layers)),
            );

          const runsAt = (ask: Parameters<typeof startAgent>[2]) =>
            Effect.gen(function* () {
              const started = yield* start(ask);
              assert.ok(Result.isSuccess(started), JSON.stringify(started));
              const { machine, deviceId } = started.success.agent;

              return [machine, deviceId ?? null];
            });

          const offered = Effect.map(macOffers(owner), (offers) =>
            offers.map((offer) => [offer.deviceId, offer.paused === true]),
          );

          assert.deepEqual(yield* runsAt({ ...startOn(task.id, model), runsOn: onStudio }), [
            AGENT_MACHINE.DEVICE,
            studio,
          ]);

          assert.notEqual(
            yield* changeMachine(yield* memberDb(owner), studio, { runsAgents: false }),
            undefined,
          );
          const named = { ...startOn(task.id, model), runsOn: onStudio };
          assert.deepEqual(
            yield* start(named),
            Result.fail(localAgentRefused(LOCAL_AGENT_REFUSAL.PAUSED)),
          );
          assert.ok(Option.isNone(yield* readAgentByKey(owner, named.idempotencyKey)));
          assert.deepEqual(yield* offered, [[studio, true]]);
          assert.deepEqual(yield* runsAt(startOn(task.id, model)), [AGENT_MACHINE.VERCEL, null]);

          yield* changeMachine(yield* memberDb(owner), studio, { runsAgents: true });
          assert.deepEqual(yield* offered, [[studio, false]]);
          assert.deepEqual(yield* runsAt({ ...startOn(task.id, model), runsOn: onStudio }), [
            AGENT_MACHINE.DEVICE,
            studio,
          ]);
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

            if (each.apiKey) yield* saveApiKey(owner, workspaceId, PROVIDER_KEY_PROVIDER.ANTHROPIC);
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
              assert.ok(Result.isFailure(result), each.name);
              assert.deepEqual(
                result.failure,
                credentialMissing(MODEL_PROVIDER.ANTHROPIC),
                each.name,
              );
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
      "a Start of a model its payer cannot run, an Ultrafast version on a ChatGPT plan or a Mac's own Codex sign-in, is refused naming the model before any agent is made, and one naming a retired model runs on its family's current one",
      () =>
        Effect.gen(function* () {
          const { owner, workspaceId } = yield* openStarter(false, true);
          const { native } = runtimes();

          const layers = Layer.mergeAll(
            githubReaching(INSTALLATIONS).layer,
            modelCatalogLayer,
            environment(),
            native,
          );

          const unpaid = yield* openStarter(false);
          const studio = randomUUID();

          yield* registerDevice(unpaid.owner, {
            id: studio,
            name: "Studio",
            ...HOST_LAYOUT,
            codexExecutable: "/Users/fixture/codex",
          });

          const start = (model: string, runsOn?: AgentRunsOnRequest) =>
            Effect.gen(function* () {
              const starter = runsOn === undefined ? { owner, workspaceId } : unpaid;
              const made = yield* startIn(starter.owner, starter.workspaceId, model);
              const ask = { ...made, runsOn };

              const started = yield* Effect.result(
                startAgent(routedSessions(starter.owner), starter.owner, ask).pipe(
                  Effect.provide(layers),
                ),
              );

              return { ask, started };
            });

          const ultrafast = yield* start("openai/gpt-6.2-sol-ultrafast");
          assert.ok(Result.isFailure(ultrafast.started));
          const refused = ultrafast.started.failure;
          assert.ok(refused instanceof ModelChoiceRefused);
          assert.equal(refused.unrunnable?.id, "openai/gpt-6.2-sol-ultrafast");
          assert.ok(Option.isNone(yield* readAgentByKey(owner, ultrafast.ask.idempotencyKey)));

          const onMac = yield* start("openai/gpt-6.2-sol-ultrafast", {
            machine: AGENT_MACHINE.DEVICE,
            deviceId: studio,
          });

          assert.ok(Result.isFailure(onMac.started));
          assert.ok(onMac.started.failure instanceof ModelChoiceRefused);
          assert.ok(Option.isNone(yield* readAgentByKey(unpaid.owner, onMac.ask.idempotencyKey)));

          const retired = yield* start("openai/gpt-6.1-sol-fast");
          assert.ok(Result.isSuccess(retired.started), JSON.stringify(retired.started));
          assert.equal(retired.started.success.agent.model, "openai/gpt-6.2-sol-fast");
        }),
    );
  },
);
