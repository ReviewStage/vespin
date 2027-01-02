import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { it } from "@effect/vitest";
import {
  CURSOR_KEY_REFUSED,
  GEMINI_EVENT,
  GEMINI_SESSION_LOST_DETAIL,
  GEMINI_SESSION_UPDATE,
  RUNNER_END,
  RUNNER_EVENT,
  RUNNER_FAILURE,
  type RunnerEvent,
} from "@repo/agent-runner/protocol";
import { Database } from "@repo/database/core/query";
import { Redis } from "@repo/database/core/redis";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  createAgent,
  latestTurnOf,
  readAgent,
  readAgentContext,
  readAgentRouting,
  recordAgentRunnerToken,
  touchAgentRunnerLaunchedAt,
} from "@repo/database/models/agent-store";
import { DUE_CHECK_KIND } from "@repo/database/models/due-checks";
import {
  listProviderKeyRows,
  saveProviderKey,
  setPlanUsage,
} from "@repo/database/models/provider-key-store";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import { readTask } from "@repo/database/models/task-store";
import {
  type SettledTurnListener,
  type StartedTurnListener,
  storeWriter,
  TURN_PAUSE,
} from "@repo/database/models/writer";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { conversations, messages, turns } from "@repo/database/schemas/storage";
import { task as taskTable } from "@repo/database/schemas/task";
import { CONVERSATION_RUNTIME, MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { getTestDB, startTask, updateTask } from "@repo/database/testing";
import {
  AGENT_ARCHIVER,
  AGENT_FAILURE,
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_PAYER,
  type AgentPayer,
} from "@repo/features/agent-wire";
import { MODEL_PROVIDER, PERSISTENT_EFFORT } from "@repo/features/models-wire";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
} from "@repo/features/provider-key-wire";
import { TASK_STATUS } from "@repo/features/task-wire";
import { TURN_DEADLINE } from "@repo/features/turn-deadline";
import { TURN_FAILURE } from "@repo/features/turn-run";
import { memorySandbox } from "@repo/sandbox/testing";
import {
  HOSTED_API_ERROR,
  RUNNER_PROTOCOL,
  type RunnerHandshake,
  TURN_STATUS,
  valueFromJsonText,
  type WireRecord,
  type WireValue,
} from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import { noNetwork } from "@repo/wire/testing";
import { CANONICAL_CALLS_KEY, CANONICAL_TOOL, type StoredUIMessage } from "@repo/wire/ui-messages";
import { asc, eq, sql } from "drizzle-orm";
import { Clock, Duration, Effect, ErrorReporter, Layer, Metric, Option } from "effect";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { sealGeminiPlan } from "../../accounts/gemini-plan-credential.js";
import { KEY_REACH } from "../../accounts/own-api-key.js";
import { DUE_CHECK_ACTED } from "../../due-checks/due-check-handler.js";
import { DUE_CHECK_HANDLERS } from "../../due-checks/due-check-handlers.js";
import { HostedEnvironment } from "../../environment.js";
import {
  recordingProductAnalytics,
  SERVER_EVENT,
  SERVER_TURN_DURATION,
  SERVER_TURN_OUTCOME,
} from "../../events/server-events.js";
import type { AfterResponse } from "../../http/after-response.js";
import { HOSTED_HTTP_STATUS } from "../../http/http.js";
import { SlackBot, slackBotOver } from "../../slack/slack-bot.js";
import { agentPaidBy } from "../../testing/agent-payer.js";
import { NO_GITHUB } from "../../testing/github-app-fake.js";
import { RIG_ENVIRONMENT, rigKeyRing } from "../../testing/runner-rig.js";
import { nextTurnPayerOf } from "../coder-host/agent-runtime-choice.js";
import { CODER_REFUSAL } from "../coder-host/bounds.js";
import { CARRY_ON_OUTCOME, decidedCarryOn } from "../coder-host/carry-on.js";
import { coderInstructionsWith } from "../coder-host/native-agent-sessions.js";
import { NATIVE_SESSION_PREFIX } from "../coder-host/native-runtime.js";
import {
  NativeAgentSessions,
  RUNNER_ANSWER,
  RUNNER_CHOICE,
  TURN_HANDOVER,
} from "../coder-host/runtime-sessions.js";
import { settledTurnListener } from "../coder-host/settled-turns.js";
import { agentFailureOf } from "../coder-host/status.js";
import { CODER_TOOL_SET } from "../coder-host/tool-set.js";
import { recordNativePromptHeld } from "../coder-host/turn-message.js";
import { rememberProvenance } from "../memory-provenance.js";
import {
  MACHINE_UP,
  SESSION_CANCEL_OUTCOME,
  SESSION_RESET_OUTCOME,
  SESSION_SEND_OUTCOME,
} from "../sessions/agent-sessions.js";
import { launchUrl, runnerTokenDigest } from "../workspace-mcp/bearer.js";
import {
  RUNNER_EVENTS_PATH,
  type RunnerEventsOptions,
  runnerEventsApp,
} from "./runner-events-app.js";

const CURSOR_FREE_PLAN_DETAIL =
  "[plan_required] Cloud Agent is not available for free users. Please upgrade to Pro.";

const SUITE = Layer.merge(getTestDB(), memorySandbox().layer);

const ORIGIN = "https://app.test";
const RECORDED_LAUNCH = 1;
const SESSION = "00000000-0000-4000-8000-000000000001";
const NONCE = "a1b2c3d4e5f6";

const ANALYTICS = recordingProductAnalytics();

const standingWith = (
  options: RunnerEventsOptions,
  after:
    | Layer.Layer<AfterResponse>
    | Layer.Layer<NativeAgentSessions>
    | Layer.Layer<SettledTurnListener | StartedTurnListener>
    | Layer.Layer<never> = Layer.empty,
) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      memorySandbox().layer,
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Redis, yield* Redis),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      ANALYTICS.layer,
      after,
      NO_GITHUB,
    );

    const web = HttpRouter.toWebHandler(
      runnerEventsApp(options).pipe(HttpRouter.provideRequest(services)),
      {
        disableLogger: true,
      },
    );

    yield* Effect.addFinalizer(() => Effect.promise(() => web.dispose()));

    return (
      bearer: string | undefined,
      events: readonly RunnerEvent[],
      launch: number | null = RECORDED_LAUNCH,
      handshake?: RunnerHandshake,
    ) =>
      Effect.promise(async () => {
        const headers = new Headers({ "content-type": "application/json" });

        if (bearer !== undefined) headers.set("authorization", `Bearer ${bearer}`);
        const url = `${ORIGIN}${RUNNER_EVENTS_PATH}`;

        const response = await web.handler(
          new Request(launch === null ? url : launchUrl(url, launch), {
            method: "POST",
            headers,
            body: JSON.stringify({ handshake, events }),
          }),
        );

        return { status: response.status, body: await response.json() };
      });
  });

const standing = standingWith({});

const BRIEF = '# Teammate "invitations"\n\n\tCafé für 東京 🎉 \\ \u0001\n';

const HARNESS = {
  CLAUDE_CODE: {
    model: "anthropic/claude-opus-5.5",
    runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
    payer: AGENT_PAYER.CLAUDE_SUBSCRIPTION,
  },
  CODEX: {
    model: "openai/gpt-5.5",
    runtime: CONVERSATION_RUNTIME.CODEX,
    payer: AGENT_PAYER.CHATGPT_SUBSCRIPTION,
  },
  GEMINI: {
    model: "google/gemini-4-neon",
    runtime: CONVERSATION_RUNTIME.GEMINI,
    payer: AGENT_PAYER.GEMINI_SUBSCRIPTION,
  },
  CURSOR: {
    model: "cursor/composer-2.5",
    runtime: CONVERSATION_RUNTIME.CURSOR,
    payer: AGENT_PAYER.API_KEY,
  },
} as const;

const agentOn = (
  harness: {
    readonly model: string;
    readonly runtime: (typeof HARNESS)[keyof typeof HARNESS]["runtime"];
    readonly payer: AgentPayer;
  },
  lines: readonly string[],
  onTask = true,
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const userId = `user-${randomUUID()}`;
    yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });
    const task = yield* startTask(userId, { name: "Teammate invitations" });

    const started = yield* createAgent(userId, {
      ...(onTask ? { taskId: task.id } : { taskId: null, workspaceId: task.workspaceId }),
      idempotencyKey: randomUUID(),
      model: harness.model,
      effort: "high",
      repository: "acme/relay",
      descriptionSnapshot: BRIEF,
      prompt: null,
      runtime: harness.runtime,
      payer: harness.payer,
    });

    const agent = Option.getOrThrow(started).agent;
    const bearer = randomBytes(32).toString("base64url");
    yield* recordAgentRunnerToken(userId, agent.id, runnerTokenDigest(bearer));
    const target = { userId, conversationId: agent.conversationId };
    const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
    const lineIds: string[] = [];

    for (const text of lines) {
      const clientKey = randomUUID();
      yield* writer.writeAwaitingLine(
        target,
        { text, clientKey, sender: { kind: MESSAGE_SENDER.MEMBER, userId } },
        Effect.succeed(true),
      );
      lineIds.push(sentLineId(clientKey));
    }

    const [lineId = ""] = lineIds;

    return {
      userId,
      workspaceId: task.workspaceId,
      agentId: agent.id,
      taskId: task.id,
      target,
      bearer,
      lineId,
      lineIds,
      payer: harness.payer,
    };
  });

const taskStatusOf = (userId: string, taskId: string) =>
  Effect.map(
    Effect.flatMap(memberDb(userId), (db) => readTask(db, taskId)),
    (read) => Option.getOrThrow(read).task.status,
  );

const agentWithBearer = agentOn(HARNESS.CLAUDE_CODE, ["Run the probe."]);

function workflowTurn(lineId: string): readonly RunnerEvent[] {
  const envelope = { parent_tool_use_id: null, session_id: SESSION, uuid: randomUUID() };

  const toolUse = (id: string, name: string, input: WireRecord) => ({
    type: "assistant",
    message: { content: [{ type: "tool_use", id, name, input }] },
    ...envelope,
  });

  const toolResult = (id: string, text: string) => ({
    type: "user",
    message: {
      role: "user",
      content: [{ type: "tool_result", tool_use_id: id, content: [{ type: "text", text }] }],
    },
    ...envelope,
  });

  const partial = (text: string) => ({
    type: "stream_event",
    event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } },
    ...envelope,
  });

  const result = (input: number, output: number) => ({
    type: "result",
    subtype: "success",
    is_error: false,
    usage: {
      input_tokens: input,
      output_tokens: output,
      cache_read_input_tokens: 100,
      cache_creation_input_tokens: 10,
    },
    ...envelope,
  });

  const messagesOfTurn = [
    { type: RUNNER_EVENT.ACCEPTED, uuid: lineId },
    { type: "system", subtype: "init", ...envelope },
    toolUse("toolu_Write", "Write", { file_path: `agent-probe/${NONCE}.txt`, content: NONCE }),
    toolResult("toolu_Write", "File created"),
    toolUse("toolu_inbox", "mcp__workspace__read_inbox", {}),
    toolResult("toolu_inbox", '{"status":"accepted","inbox":[]}'),
    toolUse("toolu_Bash", "Bash", {
      command: `sleep 45 && echo ${NONCE}`,
      run_in_background: true,
    }),
    toolUse("toolu_wake", "ScheduleWakeup", { delaySeconds: 60, reason: "wait" }),
    result(5, 7),
    { type: RUNNER_EVENT.WAITING, background_tasks: [], session_crons: [] },
    partial("Background done. AGENT-PROBE-"),
    partial("TURN-1-DONE"),
    {
      type: "assistant",
      message: {
        content: [{ type: "text", text: "Background done. AGENT-PROBE-TURN-1-DONE" }],
        usage: { input_tokens: 3, output_tokens: 2 },
      },
      ...envelope,
    },
    result(3, 2),
    { type: RUNNER_EVENT.END, reason: RUNNER_END.TURN_ENDED },
  ];

  // SAFETY: each message above is one the pinned SDK or the runner emits, written in its JSON shape.
  return messagesOfTurn.map((message, sequence) => ({ sequence, message }) as RunnerEvent);
}

const transcriptOf = (conversationId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const rows = yield* db
      .select({ role: messages.role, parts: messages.parts, turnId: messages.turnId })
      .from(messages)
      .where(eq(messages.conversationId, conversationId))
      .orderBy(asc(messages.seq));

    const turnRows = yield* db
      .select({
        status: turns.status,
        usage: turns.usage,
        failureDetail: turns.failureDetail,
        model: turns.model,
      })
      .from(turns)
      .where(eq(turns.conversationId, conversationId));

    return { rows, turns: turnRows };
  });

const UNANSWERED = {
  ENDED: {
    reason: "The turn ended before the call answered; it may have run.",
    status: "unknown",
  },
  CANCELED: {
    reason: "The turn was canceled before the call answered; it may have run.",
    status: "unknown",
  },
} as const;

function drawn(part: StoredUIMessage["parts"][number]): readonly WireValue[] {
  const fields: WireValue[] = [part.type];

  if ("text" in part) fields.push(part.text);
  else if ("state" in part && part.state !== undefined) fields.push(part.state);

  if ("output" in part && part.output !== undefined) {
    fields.push(valueFromJsonText(JSON.stringify(part.output)));
  }

  return fields;
}

const attachesCounted = Effect.map(Metric.snapshot, (metrics) => {
  const counted = { sent: 0, missing: 0 };

  for (const metric of metrics) {
    if (metric.id !== "app.runner.attaches" || metric.type !== "Counter") continue;
    const handshake = metric.attributes?.handshake;

    if (handshake === "sent" || handshake === "missing") {
      counted[handshake] = Number(metric.state.count);
    }
  }

  return counted;
});

it.layer(SUITE)("the runner events route", (it) => {
  it.effect.each([
    { said: "a matching handshake", protocol: RUNNER_PROTOCOL, counts: { sent: 1, missing: 0 } },
    { said: "no handshake", protocol: undefined, counts: { sent: 0, missing: 1 } },
  ])("a runner sending $said attaches, counted once a launch", ({ protocol, counts }) =>
    Effect.gen(function* () {
      const post = yield* standing;
      const agent = yield* agentWithBearer;
      const events = workflowTurn(agent.lineId);
      const handshake = protocol === undefined ? undefined : { protocol, harnessVersion: "2.1.0" };
      const before = yield* attachesCounted;

      const attach = yield* post(agent.bearer, [], RECORDED_LAUNCH, handshake);
      yield* post(agent.bearer, events.slice(0, 2), RECORDED_LAUNCH, handshake);
      yield* post(agent.bearer, events.slice(2), RECORDED_LAUNCH, handshake);

      const after = yield* attachesCounted;
      const { turns: settled } = yield* transcriptOf(agent.target.conversationId);
      assert.equal(attach.status, HOSTED_HTTP_STATUS.OK);
      assert.deepEqual(
        settled.map((turn) => turn.status),
        [TURN_STATUS.SETTLED],
      );
      assert.deepEqual(
        { sent: after.sent - before.sent, missing: after.missing - before.missing },
        counts,
      );
    }),
  );

  it.effect.each([
    { machine: AGENT_MACHINE.VERCEL, fix: "Rebuild the sandbox image" },
    { machine: AGENT_MACHINE.DEVICE, fix: "Update Vespin on this agent's device" },
  ])(
    "a runner on $machine whose protocol the service cannot speak is refused, told the fix",
    ({ machine, fix }) =>
      Effect.gen(function* () {
        const post = yield* standing;
        const agent = yield* agentWithBearer;
        const db = yield* Database;
        yield* db.update(agentTable).set({ machine }).where(eq(agentTable.id, agent.agentId));

        const refused = yield* post(agent.bearer, [], RECORDED_LAUNCH, {
          protocol: RUNNER_PROTOCOL + 1,
          harnessVersion: "2.1.0",
        });

        assert.equal(refused.status, HOSTED_HTTP_STATUS.UPGRADE_REQUIRED);
        assert.deepEqual(refused.body, {
          protocolRefused: `This agent's runner speaks protocol ${RUNNER_PROTOCOL + 1}, and Vespin speaks protocol ${RUNNER_PROTOCOL}. ${fix}, then send a message to try again.`,
        });
      }),
  );

  it.effect(
    "P00's workflow turn lands as one turn: the line it took, each call settled, the words, and its cost",
    () =>
      Effect.gen(function* () {
        const post = yield* standing;
        const agent = yield* agentWithBearer;
        const events = workflowTurn(agent.lineId);
        yield* updateTask(agent.userId, agent.taskId, { status: TASK_STATUS.DONE });

        const launched = yield* coderInstructionsWith(
          agent.userId,
          Option.getOrThrow(yield* readAgent(agent.userId, agent.agentId)),
          CONVERSATION_RUNTIME.CLAUDE_CODE,
          { cwd: "/work", checkoutPath: "/work", sharedFiles: "/tmp/shared" },
          Effect.succeed({
            authorship: undefined,
            unconnected: [],
            connections: [],
            repositories: [],
          }),
        ).pipe(Effect.provideService(HostedEnvironment, RIG_ENVIRONMENT));

        yield* recordNativePromptHeld(agent.target, launched.held, true);

        const first = yield* post(agent.bearer, events.slice(0, 11));
        const midway = yield* transcriptOf(agent.target.conversationId);
        const reopened = yield* taskStatusOf(agent.userId, agent.taskId);
        const last = yield* post(agent.bearer, events.slice(11));
        const { rows, turns: settled } = yield* transcriptOf(agent.target.conversationId);

        assert.deepEqual(first.body, { applied: 11, sequence: 10 });
        assert.deepEqual(last.body, { applied: 4, sequence: 14 });
        assert.equal(reopened, TASK_STATUS.IN_PROGRESS);
        assert.deepEqual(
          midway.turns.map((turn) => turn.status),
          [TURN_STATUS.RUNNING],
        );
        assert.deepEqual(midway.rows.at(-1)?.parts.map(drawn).at(-1), ["text", "Background done."]);
        const [line, answer] = rows;
        assert.equal(rows.length, 2);
        assert.equal(line?.role, "user");
        assert.equal(line?.turnId, answer?.turnId);
        assert.deepEqual(answer?.parts.map(drawn), [
          ["step-start"],
          ["tool-Write", "output-available", "File created"],
          ["step-start"],
          ["tool-read_inbox", "output-available", { status: "accepted", inbox: [] }],
          ["step-start"],
          ["tool-Bash", "output-available", UNANSWERED.ENDED],
          ["tool-ScheduleWakeup", "output-available", UNANSWERED.ENDED],
          ["step-start"],
          ["text", "Background done. AGENT-PROBE-TURN-1-DONE"],
        ]);
        assert.deepEqual(settled, [
          {
            status: TURN_STATUS.SETTLED,
            usage: {
              inputTokens: 228,
              outputTokens: 9,
              cachedInputTokens: 200,
              reasoningTokens: 0,
              cacheWriteTokens: 20,
              byModel: [
                {
                  model: "anthropic/claude-opus-5.5",
                  inputTokens: 228,
                  outputTokens: 9,
                  cachedInputTokens: 200,
                  reasoningTokens: 0,
                  cacheWriteTokens: 20,
                },
              ],
            },
            failureDetail: null,
            model: "anthropic/claude-opus-5.5",
          },
        ]);
        const routing = yield* readAgentRouting(agent.userId, agent.agentId);
        assert.equal(Option.getOrThrow(routing).nativeSession, SESSION);
        const context = yield* readAgentContext(agent.userId, agent.agentId);
        const step = Option.getOrThrow(context).lastStep;
        assert.equal(step?.briefTokens, Math.ceil(Buffer.byteLength(JSON.stringify(BRIEF)) / 4));
        assert.equal(step?.systemPromptTokens, Math.ceil(Buffer.byteLength(launched.text) / 4));
        assert.ok((step?.toolDefinitionTokens ?? 0) > 1_000);
        assert.deepEqual(
          ANALYTICS.recorded
            .filter(
              (event) => event.userId === agent.userId && event.name === SERVER_EVENT.TURN_END,
            )
            .map((event) => event.properties),
          [
            {
              outcome: SERVER_TURN_OUTCOME.COMPLETED,
              duration: SERVER_TURN_DURATION.UNDER_1M,
              duration_ms: 0,
              agent_kind: AGENT_KIND.CODER,
            },
          ],
        );
      }),
  );

  it.effect("a running turn's step leaves its agent's row alone, which keeps it once it ends", () =>
    Effect.gen(function* () {
      const post = yield* standing;
      const agent = yield* agentWithBearer;
      const other = yield* agentWithBearer;
      const events = workflowTurn(agent.lineId);

      const stepsOf = ({ userId, agentId }: typeof agent) =>
        Effect.gen(function* () {
          const db = yield* Database;

          const [row] = yield* db
            .select({ lastStep: agentTable.lastStep })
            .from(agentTable)
            .where(eq(agentTable.id, agentId));

          const context = Option.getOrThrow(yield* readAgentContext(userId, agentId));

          return { row: row?.lastStep?.inputTokens, read: context.lastStep?.inputTokens };
        });

      yield* post(agent.bearer, events.slice(0, 13));
      const running = yield* stepsOf(agent);
      yield* post(agent.bearer, events.slice(13));

      expect(running).toEqual({ row: undefined, read: 3 });
      expect(yield* stepsOf(agent)).toEqual({ row: 3, read: 3 });
      expect(yield* stepsOf(other)).toEqual({ row: undefined, read: undefined });
    }),
  );

  it.effect("a call's canonical shape is stored beside its native one, running and settled", () =>
    Effect.gen(function* () {
      const post = yield* standing;
      const agent = yield* agentWithBearer;
      const input = { filePath: `agent-probe/${NONCE}.txt`, content: NONCE };
      const write = { tool: CANONICAL_TOOL.WRITE_FILE, input, traits: { name: "Write" } };
      const written = { ...write, output: "File created" };

      const wake = { tool: CANONICAL_TOOL.OTHER, input: {}, traits: { name: "ScheduleWakeup" } };

      const calls = new Map<number, WireValue>([
        [2, { toolu_Write: write }],
        [3, { toolu_Write: written }],
        [6, { toolu_Bash: { tool: "a tool named later", input: {}, traits: { name: "Bash" } } }],
        [7, { toolu_wake: wake }],
      ]);

      const events = workflowTurn(agent.lineId).map((event) => ({
        ...event,
        message: { ...event.message, [CANONICAL_CALLS_KEY]: calls.get(event.sequence) },
      }));

      const canonicalOf = Effect.map(
        transcriptOf(agent.target.conversationId),
        ({ rows }) =>
          new Map(
            rows
              .flatMap((row) => row.parts)
              .flatMap((part) =>
                "toolCallId" in part
                  ? [[part.toolCallId, "canonical" in part ? part.canonical : undefined] as const]
                  : [],
              ),
          ),
      );

      yield* post(agent.bearer, events.slice(0, 3));
      const running = yield* canonicalOf;
      yield* post(agent.bearer, events.slice(3, 7));
      const settled = yield* canonicalOf;
      yield* post(agent.bearer, events.slice(7));
      const ended = yield* canonicalOf;

      assert.deepEqual(running.get("toolu_Write"), write);
      assert.deepEqual(settled.get("toolu_Write"), written);
      assert.deepEqual(settled.get("toolu_inbox"), undefined);
      assert.deepEqual(settled.get("toolu_Bash"), {
        tool: CANONICAL_TOOL.OTHER,
        input: {},
        traits: { name: "Bash" },
      });
      assert.deepEqual(ended.get("toolu_wake"), wake);
    }),
  );

  it.effect(
    "a call the service settles as unanswered keeps the canonical shape it started with",
    () =>
      Effect.gen(function* () {
        const post = yield* standing;
        const agent = yield* agentOn(HARNESS.CURSOR, ["Find the queue."]);
        const args = { command: "ls" };
        const canonical = { tool: CANONICAL_TOOL.BASH, input: args, traits: { name: "shell" } };

        const messagesOfTurn: readonly WireValue[] = [
          { type: RUNNER_EVENT.ACCEPTED, uuid: agent.lineId },
          {
            type: "tool_call",
            agent_id: "agent-cursor",
            call_id: "call-shell",
            name: "shell",
            status: "running",
            args,
            [CANONICAL_CALLS_KEY]: { "call-shell": canonical },
          },
          { type: RUNNER_EVENT.END, reason: RUNNER_END.FAILED },
        ];

        yield* post(
          agent.bearer,
          // SAFETY: each message above is one the Cursor runner emits, written in its JSON shape.
          messagesOfTurn.map((message, sequence) => ({ sequence, message }) as RunnerEvent),
        );

        const { rows } = yield* transcriptOf(agent.target.conversationId);
        const call = rows.flatMap((row) => row.parts).find((part) => "toolCallId" in part);

        expect(call).toMatchObject({ state: "output-error", canonical });
      }),
  );

  it.effect("one batch that starts and ends a turn reopens a done task and keeps its agent", () =>
    Effect.gen(function* () {
      const agent = yield* agentWithBearer;

      const post = yield* standingWith(
        {},
        settledTurnListener.pipe(
          Layer.provide(
            Layer.mergeAll(
              NO_GITHUB,
              Layer.succeed(HostedEnvironment, RIG_ENVIRONMENT),
              Layer.succeed(SlackBot, slackBotOver(undefined)),
              memorySandbox().layer,
            ),
          ),
        ),
      );

      yield* Database.use((db) =>
        db
          .update(taskTable)
          .set({
            status: TASK_STATUS.DONE,
            doneBy: { by: AGENT_ARCHIVER.MEMBER, userId: agent.userId },
          })
          .where(eq(taskTable.id, agent.taskId)),
      );

      const landed = yield* post(agent.bearer, workflowTurn(agent.lineId));
      const kept = Option.getOrThrow(yield* readAgent(agent.userId, agent.agentId));

      expect(landed.status).toBe(HOSTED_HTTP_STATUS.OK);
      expect(yield* taskStatusOf(agent.userId, agent.taskId)).toBe(TASK_STATUS.IN_PROGRESS);
      expect(kept.archivedAt).toBeNull();
    }),
  );

  it.effect(
    "a wrong bearer, none, a post naming no launch, a launch a newer one replaced under the newer launch's bearer, and one retired from the conversation are refused",
    () =>
      Effect.gen(function* () {
        const post = yield* standing;
        const agent = yield* agentWithBearer;
        const events = workflowTurn(agent.lineId).slice(0, 2);

        const wrong = yield* post(randomBytes(32).toString("base64url"), events);
        const none = yield* post(undefined, events);
        const unnamed = yield* post(agent.bearer, events, null);
        yield* recordAgentRunnerToken(agent.userId, agent.agentId, runnerTokenDigest(agent.bearer));

        const cutOff: RunnerEvent = {
          sequence: 0,
          message: {
            type: RUNNER_EVENT.END,
            reason: RUNNER_END.FAILED,
            detail: "the service refused the launch's lines: The service answered 401",
          },
        };

        const replaced = yield* post(agent.bearer, [cutOff], 1);
        const current = yield* post(agent.bearer, [], 2);
        yield* recordAgentRunnerToken(agent.userId, agent.agentId, null);
        const retired = yield* post(agent.bearer, events, 2);
        const { rows, turns: written } = yield* transcriptOf(agent.target.conversationId);

        assert.deepEqual(
          [
            wrong.status,
            none.status,
            unnamed.status,
            replaced.status,
            current.status,
            retired.status,
          ],
          [
            HOSTED_HTTP_STATUS.UNAUTHORIZED,
            HOSTED_HTTP_STATUS.UNAUTHORIZED,
            HOSTED_HTTP_STATUS.UNAUTHORIZED,
            HOSTED_HTTP_STATUS.UNAUTHORIZED,
            HOSTED_HTTP_STATUS.OK,
            HOSTED_HTTP_STATUS.UNAUTHORIZED,
          ],
        );
        assert.deepEqual(
          rows.map((row) => row.turnId),
          [null],
        );
        assert.deepEqual(
          written.map((turn) => turn.status),
          [TURN_STATUS.QUEUED],
        );
      }),
  );
});

const CODEX_RECORDING = new URL(
  "../../../../../packages/agent-runner/src/testing/app-server.jsonl",
  import.meta.url,
);

const THREAD = "00000000-0000-4000-8000-000000000002";

interface RecordedLine {
  readonly phase: string;
  readonly direction: "client" | "server";
  readonly message: WireRecord;
}

function codexLaunches(lineIds: readonly string[]): readonly (readonly RunnerEvent[])[] {
  // SAFETY: each line of P16's recording is one object of this shape (the runner's `fake-app-server.ts` decodes it so).
  const recorded = readFileSync(CODEX_RECORDING, "utf8")
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as RecordedLine);

  const launches: WireValue[][] = [[], [], []];
  const lines = [...lineIds];
  let launch = 0;
  let turnsStarted = 0;

  for (const { phase, direction, message } of recorded) {
    if (phase === "resumed") launch = 2;
    const posted = launches[launch];

    if (posted === undefined) continue;

    if (direction === "client") {
      if (message.method === "turn/start" && phase === "first" && ++turnsStarted === 2) {
        launch = 1;
      }

      const into = launches[launch];

      if (
        (message.method === "turn/start" || message.method === "turn/steer") &&
        into !== undefined
      ) {
        into.push({ type: RUNNER_EVENT.ACCEPTED, uuid: lines.shift() ?? "" });
      }

      continue;
    }

    if (message.method !== undefined) posted.push(message);
  }

  const ends = [RUNNER_END.TURN_ENDED, RUNNER_END.STOPPED, RUNNER_END.TURN_ENDED];
  let sequence = 0;

  return launches.map((messagesOfLaunch, index) =>
    [...messagesOfLaunch, { type: RUNNER_EVENT.END, reason: ends[index] ?? RUNNER_END.FAILED }].map(
      // SAFETY: each message is one app-server or the runner emits, as P16 recorded it.
      (message) => ({ sequence: sequence++, message }) as RunnerEvent,
    ),
  );
}

function codexUsage(inputTokens: number, outputTokens: number) {
  const counts = {
    inputTokens,
    outputTokens,
    cachedInputTokens: 0,
    reasoningTokens: 0,
    cacheWriteTokens: 0,
  };

  return { ...counts, byModel: [{ model: HARNESS.CODEX.model, ...counts }] };
}

function notification(method: string, params: WireRecord): WireRecord {
  return { method, params: { threadId: THREAD, turnId: "turn-1", ...params } };
}

it.layer(SUITE)("the runner events route, on Codex", (it) => {
  it.effect(
    "P16's recorded launches land as three turns: each line taken, each call settled, the words, and the meter",
    () =>
      Effect.gen(function* () {
        const post = yield* standing;

        const agent = yield* agentOn(HARNESS.CODEX, [
          "The probe's first turn.",
          "Also append the steered line.",
          "Run sleep 600.",
          "What exact line did you first write?",
        ]);

        const launches = codexLaunches(agent.lineIds);

        for (const events of launches) {
          const half = Math.floor(events.length / 2);
          yield* post(agent.bearer, events.slice(0, half));
          yield* post(agent.bearer, events.slice(half));
        }

        const { rows, turns: settled } = yield* transcriptOf(agent.target.conversationId);

        assert.deepEqual(
          rows.map((row) => row.role),
          ["user", "user", "user", "user", "assistant", "assistant", "assistant"],
        );
        const turnOf = rows.map((row) => row.turnId);
        assert.deepEqual(turnOf.slice(0, 4), [turnOf[4], turnOf[4], turnOf[5], turnOf[6]]);
        assert.equal(new Set(turnOf).size, 3);
        assert.deepEqual(rows[4]?.parts.map(drawn), [
          ["step-start"],
          ["tool-fileChange", "output-available", { status: "completed" }],
          ["step-start"],
          [
            "tool-commandExecution",
            "output-available",
            {
              output:
                'APP_PROBE_SCAN {"uid":1001,"user":"vercel-sandbox","capEff":"0000000000000000","ownEnvHasAccessToken":false,"environsReadable":2,"environsDenied":14,"processesWithAccessToken":[],"filesScanned":0,"filesDenied":0,"jwtSha256":[]}\n',
              exitCode: 0,
            },
          ],
          ["step-start"],
          [
            "tool-mcpToolCall",
            "output-available",
            "agent-probe-echo:agent-probe-hermetic access_token_in_env=false",
          ],
          ["step-start"],
          [
            "tool-commandExecution",
            "output-available",
            {
              output: "checks pending (0s)\nall checks passed: agent-probe-hermetic-ci\n",
              exitCode: 0,
            },
          ],
          ["step-start"],
          ["tool-fileChange", "output-available", { status: "completed" }],
          ["step-start"],
          ["text", "all checks passed: agent-probe-hermetic-ci"],
        ]);
        assert.deepEqual(rows[5]?.parts.map(drawn), [
          ["step-start"],
          ["tool-commandExecution", "output-available", UNANSWERED.CANCELED],
        ]);
        assert.deepEqual(rows[6]?.parts.map(drawn), [
          ["step-start"],
          ["text", "agent-probe-hermetic"],
        ]);
        assert.deepEqual(
          settled
            .map((turn) => [turn.status, turn.usage, turn.failureDetail])
            .sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right))),
          [
            [TURN_STATUS.CANCELED, codexUsage(100, 20), null],
            [TURN_STATUS.SETTLED, codexUsage(100, 20), null],
            [TURN_STATUS.SETTLED, codexUsage(800, 160), null],
          ],
        );
        const routing = yield* readAgentRouting(agent.userId, agent.agentId);
        assert.equal(Option.getOrThrow(routing).nativeSession, THREAD);
      }),
  );

  const signedIn = (userId: string, workspaceId: string, at = new Date(0)) =>
    saveProviderKey({
      userId,
      workspaceId,
      provider: PROVIDER_KEY_PROVIDER.OPENAI,
      kind: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
      sealed: { keyVersion: 1, sealedDataKey: "sealed-data-key", sealedKey: "sealed-sign-in" },
      hint: "ChatGPT",
      fastAccess: null,
      now: at,
    });

  const refusedLaunch = (
    lineId: string,
    from: number,
    error: WireRecord,
    heard: readonly WireValue[] = [],
  ): readonly RunnerEvent[] =>
    (
      [
        { type: RUNNER_EVENT.ACCEPTED, uuid: lineId },
        notification("turn/started", { turn: { id: "turn-1" } }),
        ...heard,
        notification("turn/completed", { turn: { id: "turn-1", status: "failed", error } }),
        { type: RUNNER_EVENT.END, reason: RUNNER_END.FAILED },
      ] satisfies readonly WireValue[]
    ).map(
      // SAFETY: each message above is one app-server or the runner emits, written in its JSON shape.
      (message, index) => ({ sequence: from + index, message }) as RunnerEvent,
    );

  it.effect(
    "a model the starter's ChatGPT plan leaves out fails its turn and opens no issue, where a model OpenAI cannot find opens one",
    () =>
      Effect.gen(function* () {
        const reported: unknown[] = [];

        const reporting = ErrorReporter.layer([
          ErrorReporter.make(({ attributes }) => {
            reported.push(attributes.agentId);
          }),
        ]);

        const post = yield* standingWith({}, reporting);
        const leftOut = yield* agentOn(HARNESS.CODEX, ["Keep requests clean."]);
        yield* signedIn(leftOut.userId, leftOut.workspaceId);
        yield* post(
          leftOut.bearer,
          refusedLaunch(leftOut.lineId, 0, {
            message:
              "The 'gpt-6.1-sol' model is not supported when using Codex with a ChatGPT account.",
            codexErrorInfo: "modelNotFound",
            additionalDetails: null,
          }),
        );

        const unknown = yield* agentOn(HARNESS.CODEX, ["Keep requests clean."]);
        yield* signedIn(unknown.userId, unknown.workspaceId);
        yield* post(
          unknown.bearer,
          refusedLaunch(unknown.lineId, 0, {
            message: "The model 'gpt-6.1-sol' does not exist or you do not have access to it.",
            codexErrorInfo: "modelNotFound",
            additionalDetails: null,
          }),
        );

        const turnsOf = yield* Effect.forEach([leftOut, unknown], (agent) =>
          transcriptOf(agent.target.conversationId),
        );

        const db = yield* Database;

        const wordsOf = yield* Effect.forEach([leftOut, unknown], (agent) =>
          db
            .select({
              status: turns.status,
              failure: turns.failure,
              failureDetail: turns.failureDetail,
            })
            .from(turns)
            .where(eq(turns.conversationId, agent.target.conversationId))
            .pipe(Effect.map((rows) => rows.map(agentFailureOf))),
        );

        const rows = yield* listProviderKeyRows(
          leftOut.userId,
          leftOut.workspaceId,
          PROVIDER_KEY_KIND.CHATGPT_OAUTH,
        );

        assert.deepEqual(
          turnsOf.map((each) => each.turns.map((turn) => turn.status)),
          [[TURN_STATUS.FAILED], [TURN_STATUS.FAILED]],
        );
        assert.deepEqual(wordsOf, [[AGENT_FAILURE.MODEL_NOT_IN_PLAN], [AGENT_FAILURE.MODEL]]);
        assert.deepEqual(
          rows.map((row) => row.status),
          [PROVIDER_KEY_STATUS.UNVERIFIED],
        );
        assert.deepEqual(reported, [unknown.agentId]);
      }),
  );

  it.effect(
    "an HTTP failure from the custom endpoint a Codex key names opens no issue, where one from OpenAI opens one",
    () =>
      Effect.gen(function* () {
        const reported: unknown[] = [];

        const reporting = ErrorReporter.layer([
          ErrorReporter.make(({ attributes }) => {
            reported.push(attributes.agentId);
          }),
        ]);

        const post = yield* standingWith({}, reporting);

        const refusedOn = (baseUrl: string | null, codexErrorInfo: WireRecord) =>
          Effect.gen(function* () {
            const agent = yield* agentOn(HARNESS.CODEX, ["Keep requests clean."]);

            const key = yield* saveProviderKey({
              userId: agent.userId,
              workspaceId: agent.workspaceId,
              provider: PROVIDER_KEY_PROVIDER.OPENAI,
              kind: PROVIDER_KEY_KIND.API_KEY,
              sealed: { keyVersion: 1, sealedDataKey: "sealed-data-key", sealedKey: "sealed-key" },
              hint: "sk…",
              fastAccess: null,
              now: new Date(0),
              placement: { baseUrl },
            });

            yield* agentPaidBy(agent.agentId, AGENT_PAYER.API_KEY, key);
            yield* post(
              agent.bearer,
              refusedLaunch(agent.lineId, 0, {
                message: "the provider refused the request",
                codexErrorInfo,
                additionalDetails: null,
              }),
            );

            return agent;
          });

        const failures: readonly WireRecord[] = [
          { httpConnectionFailed: { httpStatusCode: 404 } },
          { httpConnectionFailed: { httpStatusCode: 502 } },
          { responseTooManyFailedAttempts: { httpStatusCode: 429 } },
        ];

        const gateway = yield* Effect.forEach(failures, (info) =>
          refusedOn("https://gateway.example.com/v1", info),
        );

        const straight = yield* Effect.forEach(failures, (info) => refusedOn(null, info));

        const turnsOf = yield* Effect.forEach([...gateway, ...straight], (agent) =>
          transcriptOf(agent.target.conversationId),
        );

        assert.deepEqual(
          turnsOf.map((each) => each.turns.map((turn) => turn.status)),
          turnsOf.map(() => [TURN_STATUS.FAILED]),
        );
        assert.deepEqual(
          reported,
          straight.map((agent) => agent.agentId),
        );
      }),
  );

  it.effect(
    "a limit a Codex turn reaches is written to the subscription its agent runs on, and the account's first stands",
    () =>
      Effect.gen(function* () {
        const post = yield* standing;
        const agent = yield* agentOn(HARNESS.CODEX, ["Find the queue."]);
        yield* signedIn(agent.userId, agent.workspaceId);

        const second = yield* saveProviderKey({
          userId: agent.userId,
          workspaceId: agent.workspaceId,
          provider: PROVIDER_KEY_PROVIDER.OPENAI,
          kind: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
          sealed: {
            keyVersion: 1,
            sealedDataKey: "sealed-data-key",
            sealedKey: "sealed-second-sign-in",
          },
          hint: "ChatGPT",
          fastAccess: null,
          now: new Date(0),
          placement: { add: true },
        });

        yield* agentPaidBy(agent.agentId, AGENT_PAYER.CHATGPT_SUBSCRIPTION, second);

        const resetsAt = Date.UTC(2026, 9, 22, 9);
        yield* post(
          agent.bearer,
          refusedLaunch(
            agent.lineId,
            0,
            {
              message: 'unexpected status 429: {"error":{"code":"usage_limit_reached"}}',
              codexErrorInfo: "usageLimitExceeded",
              additionalDetails: null,
            },
            [
              {
                method: "account/rateLimits/updated",
                params: {
                  rateLimits: {
                    limitId: null,
                    limitName: null,
                    primary: {
                      usedPercent: 100,
                      windowDurationMins: 300,
                      resetsAt: resetsAt / 1000,
                    },
                    secondary: { usedPercent: 40, windowDurationMins: 10080, resetsAt: null },
                    rateLimitReachedType: "rate_limit_reached",
                  },
                },
              },
            ],
          ),
        );

        const rows = yield* listProviderKeyRows(
          agent.userId,
          agent.workspaceId,
          PROVIDER_KEY_KIND.CHATGPT_OAUTH,
        );

        assert.deepEqual(
          rows.map((row) => [
            row.id === second,
            row.status,
            row.limitResetsAt?.toISOString() ?? null,
            row.usageWindows,
          ]),
          [
            [false, PROVIDER_KEY_STATUS.UNVERIFIED, null, null],
            [
              true,
              PROVIDER_KEY_STATUS.LIMIT_REACHED,
              new Date(resetsAt).toISOString(),
              [
                { usedPercent: 100, windowMins: 300, resetsAt },
                { usedPercent: 40, windowMins: 10080 },
              ],
            ],
          ],
        );
      }),
  );

  const GEMINI_RESET = {
    FIVE_HOUR: Date.UTC(2026, 11, 10, 2),
    WEEK: Date.UTC(2026, 11, 14, 8),
    OTHER: Date.UTC(2026, 11, 10, 1),
    GUESSED: 10 * 60 * 1000,
    STATED: (2 * 60 * 60 + 3 * 60 + 14) * 1000,
  } as const;

  const GEMINI_EXHAUSTED =
    "⚠ Error 429, Message: You exceeded your current quota, Status: RESOURCE_EXHAUSTED";

  const GEMINI_INDIVIDUAL_QUOTA =
    "⚠ Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 2h3m14s.";

  it.effect(
    "a Gemini turn on an API key fails at its limit even where the refusal states a reset",
    () =>
      Effect.gen(function* () {
        const post = yield* standing;
        const agent = yield* agentOn(HARNESS.GEMINI, ["Find the queue."]);

        const key = yield* saveProviderKey({
          userId: agent.userId,
          workspaceId: agent.workspaceId,
          provider: PROVIDER_KEY_PROVIDER.GOOGLE,
          kind: PROVIDER_KEY_KIND.API_KEY,
          sealed: { keyVersion: 1, sealedDataKey: "sealed-data-key", sealedKey: "sealed-key" },
          hint: "AI…",
          fastAccess: null,
          now: new Date(0),
        });

        yield* agentPaidBy(agent.agentId, AGENT_PAYER.API_KEY, key);

        yield* post(
          agent.bearer,
          (
            [
              { type: RUNNER_EVENT.ACCEPTED, uuid: agent.lineId },
              { type: GEMINI_EVENT.SESSION, sessionId: "agy-session", made: true, modelId: "m" },
              {
                type: RUNNER_EVENT.END,
                reason: RUNNER_END.FAILED,
                detail: GEMINI_INDIVIDUAL_QUOTA,
              },
            ] satisfies readonly WireValue[]
          ).map(
            // SAFETY: each message above is one the Gemini runner emits, written in its JSON shape.
            (message, sequence) => ({ sequence, message }) as RunnerEvent,
          ),
        );

        const db = yield* Database;

        const written = yield* db
          .select({ status: turns.status, waitsUntil: turns.waitsUntil })
          .from(turns)
          .where(eq(turns.conversationId, agent.target.conversationId));

        assert.deepEqual(written, [{ status: TURN_STATUS.FAILED, waitsUntil: null }]);
      }),
  );

  it.effect.each([
    "⚠ Verification Required",
    "⚠ Verification required. Verify your account to continue.",
    "⚠ Verify your account to continue.",
  ])(
    "a Gemini plan Google refuses with %j is marked refused and opens no issue, and the next turn runs on the member's other plan",
    (detail) =>
      Effect.gen(function* () {
        const reported: unknown[] = [];

        const reporting = ErrorReporter.layer([
          ErrorReporter.make(({ attributes }) => {
            reported.push(attributes.agentId);
          }),
        ]);

        const post = yield* standingWith({}, reporting);
        const agent = yield* agentOn(HARNESS.GEMINI, ["Find the queue."]);

        const savePlan = (refreshToken: string) =>
          saveProviderKey({
            userId: agent.userId,
            workspaceId: agent.workspaceId,
            provider: PROVIDER_KEY_PROVIDER.GOOGLE,
            kind: PROVIDER_KEY_KIND.GEMINI_PLAN,
            sealed: sealGeminiPlan(
              rigKeyRing(),
              agent.userId,
              { token: JSON.stringify({ refresh_token: refreshToken }), authState: undefined },
              "1.6.1",
            ),
            hint: "Google AI",
            fastAccess: null,
            now: new Date(0),
            placement: { add: true },
          });

        const refused = yield* savePlan("fixture-refused");
        const other = yield* savePlan("fixture-other");
        yield* agentPaidBy(agent.agentId, AGENT_PAYER.GEMINI_SUBSCRIPTION, refused);

        yield* post(
          agent.bearer,
          (
            [
              { type: RUNNER_EVENT.ACCEPTED, uuid: agent.lineId },
              { type: GEMINI_EVENT.SESSION, sessionId: "agy-session", made: true, modelId: "m" },
              { type: RUNNER_EVENT.END, reason: RUNNER_END.FAILED, detail },
            ] satisfies readonly WireValue[]
          ).map(
            // SAFETY: each message above is one the Gemini runner emits, written in its JSON shape.
            (message, sequence) => ({ sequence, message }) as RunnerEvent,
          ),
        );

        const rows = yield* listProviderKeyRows(
          agent.userId,
          agent.workspaceId,
          PROVIDER_KEY_KIND.GEMINI_PLAN,
        );

        const next = yield* nextTurnPayerOf(
          agent.userId,
          agent.workspaceId,
          MODEL_PROVIDER.GOOGLE,
          KEY_REACH.CLOUD,
        ).pipe(
          Effect.provideService(HostedEnvironment, RIG_ENVIRONMENT),
          Effect.provide(noNetwork),
        );

        expect({
          statuses: Object.fromEntries(rows.map((row) => [row.id, row.status])),
          next,
          reported,
        }).toEqual({
          statuses: {
            [refused]: PROVIDER_KEY_STATUS.INVALID,
            [other]: PROVIDER_KEY_STATUS.UNVERIFIED,
          },
          next: { payer: AGENT_PAYER.GEMINI_SUBSCRIPTION, subscriptionId: other },
          reported: [],
        });
      }),
  );

  it.effect.each([
    {
      said: "the reset of its spent Gemini window",
      windows: [
        { usedPercent: 100, windowMins: 300, model: "Gemini", resetsAt: GEMINI_RESET.FIVE_HOUR },
        { usedPercent: 40, windowMins: 10_080, model: "Gemini", resetsAt: GEMINI_RESET.WEEK },
        { usedPercent: 100, windowMins: 300, model: "Claude/GPT", resetsAt: GEMINI_RESET.OTHER },
      ],
      detail: GEMINI_EXHAUSTED,
      resetsAt: GEMINI_RESET.FIVE_HOUR,
      turn: [TURN_STATUS.PAUSED, GEMINI_RESET.FIVE_HOUR, null],
    },
    {
      said: "its guess where only another group's window is spent",
      windows: [
        { usedPercent: 60, windowMins: 300, model: "Gemini", resetsAt: GEMINI_RESET.FIVE_HOUR },
        { usedPercent: 100, windowMins: 300, model: "Claude/GPT", resetsAt: GEMINI_RESET.OTHER },
      ],
      detail: GEMINI_EXHAUSTED,
      resetsAt: GEMINI_RESET.GUESSED,
      turn: [TURN_STATUS.FAILED, null, TURN_FAILURE.PLAN_LIMIT],
    },
    {
      said: "its guess where the spent Gemini window's reset has passed",
      windows: [{ usedPercent: 100, windowMins: 300, model: "Gemini", resetsAt: 0 }],
      detail: GEMINI_EXHAUSTED,
      resetsAt: GEMINI_RESET.GUESSED,
      turn: [TURN_STATUS.FAILED, null, TURN_FAILURE.PLAN_LIMIT],
    },
    {
      said: "the reset its individual quota's refusal states",
      windows: [],
      detail: GEMINI_INDIVIDUAL_QUOTA,
      resetsAt: GEMINI_RESET.STATED,
      turn: [TURN_STATUS.PAUSED, GEMINI_RESET.STATED, null],
    },
  ])(
    "a Gemini plan's limit holds the plan until $said, the turn waits only on a reset Google named, and agy's read replaces the plan's bars",
    ({ windows, detail, resetsAt, turn }) =>
      Effect.gen(function* () {
        const post = yield* standing;
        const agent = yield* agentOn(HARNESS.GEMINI, ["Find the queue."]);

        const plan = yield* saveProviderKey({
          userId: agent.userId,
          workspaceId: agent.workspaceId,
          provider: PROVIDER_KEY_PROVIDER.GOOGLE,
          kind: PROVIDER_KEY_KIND.GEMINI_PLAN,
          sealed: { keyVersion: 1, sealedDataKey: "sealed-data-key", sealedKey: "sealed-plan" },
          hint: "Google AI",
          fastAccess: null,
          now: new Date(0),
        });

        yield* agentPaidBy(agent.agentId, AGENT_PAYER.GEMINI_SUBSCRIPTION, plan);

        yield* setPlanUsage({
          userId: agent.userId,
          provider: PROVIDER_KEY_PROVIDER.GOOGLE,
          kind: PROVIDER_KEY_KIND.GEMINI_PLAN,
          window: { usedPercent: 70, windowMins: 1440, model: "Gemini" },
          heardAt: new Date(-1),
          savedBy: new Date(0),
          subscriptionId: plan,
        });

        yield* post(
          agent.bearer,
          (
            [
              { type: RUNNER_EVENT.ACCEPTED, uuid: agent.lineId },
              { type: GEMINI_EVENT.SESSION, sessionId: "agy-session", made: true, modelId: "m" },
              { type: GEMINI_EVENT.QUOTA, windows, failed: true },
              {
                type: RUNNER_EVENT.END,
                reason: RUNNER_END.FAILED,
                detail,
              },
            ] satisfies readonly WireValue[]
          ).map(
            // SAFETY: each message above is one the Gemini runner emits, written in its JSON shape.
            (message, sequence) => ({ sequence, message }) as RunnerEvent,
          ),
        );

        const rows = yield* listProviderKeyRows(
          agent.userId,
          agent.workspaceId,
          PROVIDER_KEY_KIND.GEMINI_PLAN,
        );

        assert.deepEqual(
          rows.map((row) => [row.status, row.limitResetsAt?.getTime() ?? null, row.usageWindows]),
          [[PROVIDER_KEY_STATUS.LIMIT_REACHED, resetsAt, windows]],
        );

        const db = yield* Database;

        const written = yield* db
          .select({
            status: turns.status,
            waitsUntil: turns.waitsUntil,
            failure: turns.failure,
          })
          .from(turns)
          .where(eq(turns.conversationId, agent.target.conversationId));

        expect(
          written.map((row) => [row.status, row.waitsUntil?.getTime() ?? null, row.failure]),
        ).toEqual([turn]);
        expect(
          ANALYTICS.recorded.flatMap((event) =>
            event.userId === agent.userId &&
            event.name === SERVER_EVENT.TURN_PAUSE &&
            "reason" in event.properties
              ? [event.properties.reason]
              : [],
          ),
        ).toEqual(turn[0] === TURN_STATUS.PAUSED ? [TURN_PAUSE.PLAN_LIMIT] : []);
      }),
  );

  it.effect.each([
    {
      said: "fetched a page keeps no memory",
      call: {
        name: "read_url_content",
        kind: "read",
        title: "URL https://example.com/",
        rawInput: { Url: "https://example.com/" },
      },
      refusal: expect.stringContaining("read the web"),
    },
    {
      said: "searched the web keeps no memory",
      call: {
        name: "search_web",
        kind: "search",
        title: '"effect ts" on Web',
        rawInput: { query: "effect ts" },
      },
      refusal: expect.stringContaining("read the web"),
    },
    {
      said: "only read a file may keep a memory",
      call: {
        name: "read_file",
        kind: "read",
        title: "File a.txt",
        locations: [{ path: "/checkout/a.txt" }],
        rawInput: { Path: "/checkout/a.txt" },
      },
      refusal: undefined,
    },
  ])("a Gemini turn that $said", ({ call, refusal }) =>
    Effect.gen(function* () {
      const post = yield* standing;
      const agent = yield* agentOn(HARNESS.GEMINI, ["Look this up."]);

      yield* post(
        agent.bearer,
        (
          [
            { type: RUNNER_EVENT.ACCEPTED, uuid: agent.lineId },
            {
              jsonrpc: "2.0",
              method: GEMINI_SESSION_UPDATE,
              params: {
                sessionId: "agy-session",
                update: {
                  sessionUpdate: "tool_call",
                  toolCallId: "call-1",
                  status: "in_progress",
                  ...call,
                },
              },
            },
          ] satisfies readonly WireValue[]
        ).map(
          // SAFETY: each message above is one the Gemini runner emits, written in its JSON shape.
          (message, sequence) => ({ sequence, message }) as RunnerEvent,
        ),
      );

      const stored = Option.getOrThrow(yield* readAgent(agent.userId, agent.agentId));

      expect((yield* rememberProvenance(stored)).refusal).toEqual(refusal);
    }),
  );

  it.effect.each([
    {
      said: "refuses it fails the turn saying so and leaves the key unverified",
      ending: {
        type: RUNNER_EVENT.END,
        reason: RUNNER_END.FAILED,
        detail: `${CURSOR_KEY_REFUSED} Invalid API key`,
      },
      status: PROVIDER_KEY_STATUS.UNVERIFIED,
      failed: true,
    },
    {
      said: "refuses for its account's free plan marks the key ineligible",
      ending: {
        type: RUNNER_EVENT.END,
        reason: RUNNER_END.FAILED,
        detail: CURSOR_FREE_PLAN_DETAIL,
      },
      status: PROVIDER_KEY_STATUS.INELIGIBLE,
      failed: true,
    },
    {
      said: "fails a run on for another reason, though its words quote the refusal mark, leaves unverified",
      ending: {
        type: RUNNER_EVENT.END,
        reason: RUNNER_END.FAILED,
        detail: `The model said ${CURSOR_KEY_REFUSED} mid-sentence`,
      },
      status: PROVIDER_KEY_STATUS.UNVERIFIED,
      failed: false,
    },
    {
      said: "finishes a run on marks the key verified",
      ending: { type: "status", agent_id: "agent-cursor", status: "FINISHED" },
      status: PROVIDER_KEY_STATUS.VERIFIED,
      failed: false,
    },
  ])("a Cursor API key that Cursor $said", ({ ending, status, failed }) =>
    Effect.gen(function* () {
      const post = yield* standing;
      const agent = yield* agentOn(HARNESS.CURSOR, ["Find the queue."]);

      const key = yield* saveProviderKey({
        userId: agent.userId,
        workspaceId: agent.workspaceId,
        provider: PROVIDER_KEY_PROVIDER.CURSOR,
        kind: PROVIDER_KEY_KIND.API_KEY,
        sealed: { keyVersion: 1, sealedDataKey: "sealed-data-key", sealedKey: "sealed-cursor-key" },
        hint: "…mnop",
        fastAccess: null,
        now: new Date(0),
      });

      yield* agentPaidBy(agent.agentId, AGENT_PAYER.API_KEY, key);

      yield* post(
        agent.bearer,
        (
          [
            { type: RUNNER_EVENT.ACCEPTED, uuid: agent.lineId },
            ending,
          ] satisfies readonly WireValue[]
        ).map(
          // SAFETY: each message above is one the Cursor runner emits, written in its JSON shape.
          (message, sequence) => ({ sequence, message }) as RunnerEvent,
        ),
      );

      const rows = yield* listProviderKeyRows(
        agent.userId,
        agent.workspaceId,
        PROVIDER_KEY_KIND.API_KEY,
      );

      const { turns: written } = yield* transcriptOf(agent.target.conversationId);

      assert.deepEqual(
        rows.map((row) => row.status),
        [status],
      );
      assert.equal(
        written.some((turn) => turn.failureDetail?.includes(CODER_REFUSAL.ACCOUNT_KEY_REFUSED)),
        failed,
      );
      assert.ok(
        !failed ||
          written.every((turn) => turn.failureDetail?.includes(CURSOR_KEY_REFUSED) !== true),
      );
    }),
  );

  it.effect.each([
    {
      status: 403,
      error: "authentication_failed",
      result: "API Error: 403 Request not allowed",
      word: AGENT_FAILURE.PROVIDER_KEY,
    },
    {
      status: 404,
      error: "model_not_found",
      result: "There's an issue with the selected model (claude-opus-5-5).",
      word: AGENT_FAILURE.MODEL_NOT_IN_PLAN,
    },
  ])(
    "a turn Anthropic answers $status on the member's own key reads as $word and leaves the key's status alone",
    ({ status, error, result, word }) =>
      Effect.gen(function* () {
        const post = yield* standing;
        const agent = yield* agentOn(HARNESS.CLAUDE_CODE, ["Run the probe."]);

        const key = yield* saveProviderKey({
          userId: agent.userId,
          workspaceId: agent.workspaceId,
          provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
          kind: PROVIDER_KEY_KIND.API_KEY,
          sealed: {
            keyVersion: 1,
            sealedDataKey: "sealed-data-key",
            sealedKey: "sealed-anthropic-key",
          },
          hint: "…wxyz",
          fastAccess: null,
          now: new Date(0),
        });

        yield* agentPaidBy(agent.agentId, AGENT_PAYER.API_KEY, key);

        yield* post(
          agent.bearer,
          (
            [
              { type: RUNNER_EVENT.ACCEPTED, uuid: agent.lineId },
              {
                type: "assistant",
                message: { id: "msg_refused", content: [{ type: "text", text: result }] },
                error,
                api_error_status: status,
              },
              {
                type: "result",
                subtype: "success",
                is_error: true,
                api_error_status: status,
                result,
              },
              { type: RUNNER_EVENT.END, reason: RUNNER_END.TURN_ENDED },
            ] satisfies readonly WireValue[]
          ).map(
            // SAFETY: each message above is one Claude Code or the runner emits, written in its JSON shape.
            (message, sequence) => ({ sequence, message }) as RunnerEvent,
          ),
        );

        const db = yield* Database;

        const written = yield* db
          .select({
            status: turns.status,
            failure: turns.failure,
            failureDetail: turns.failureDetail,
          })
          .from(turns)
          .where(eq(turns.conversationId, agent.target.conversationId));

        const rows = yield* listProviderKeyRows(
          agent.userId,
          agent.workspaceId,
          PROVIDER_KEY_KIND.API_KEY,
        );

        expect(written.map(agentFailureOf)).toEqual([word]);
        expect(rows.map((row) => row.status)).toEqual([PROVIDER_KEY_STATUS.UNVERIFIED]);
      }),
  );

  it.effect.each([
    {
      said: "refused",
      detail: `${CURSOR_KEY_REFUSED} [permission_denied] [permission_denied] Error`,
      status: PROVIDER_KEY_STATUS.UNVERIFIED,
    },
    {
      said: "on Cursor's free plan",
      detail: CURSOR_FREE_PLAN_DETAIL,
      status: PROVIDER_KEY_STATUS.INELIGIBLE,
    },
  ])(
    "a Cursor API key $said before the launch accepts its line fails as a model error, leaves the key $status, and opens no issue",
    ({ detail, status }) =>
      Effect.gen(function* () {
        const reported: unknown[] = [];

        const reporting = ErrorReporter.layer([
          ErrorReporter.make(({ attributes }) => {
            reported.push(attributes.agentId);
          }),
        ]);

        const post = yield* standingWith({}, reporting);
        const agent = yield* agentOn(HARNESS.CURSOR, ["Find the queue."]);

        const key = yield* saveProviderKey({
          userId: agent.userId,
          workspaceId: agent.workspaceId,
          provider: PROVIDER_KEY_PROVIDER.CURSOR,
          kind: PROVIDER_KEY_KIND.API_KEY,
          sealed: {
            keyVersion: 1,
            sealedDataKey: "sealed-data-key",
            sealedKey: "sealed-cursor-key",
          },
          hint: "…mnop",
          fastAccess: null,
          now: new Date(0),
        });

        yield* agentPaidBy(agent.agentId, AGENT_PAYER.API_KEY, key);

        yield* post(
          agent.bearer,
          (
            [
              {
                type: RUNNER_EVENT.END,
                reason: RUNNER_END.FAILED,
                detail,
              },
            ] satisfies readonly WireValue[]
          ).map(
            // SAFETY: the message above is one the Cursor runner emits, written in its JSON shape.
            (message, sequence) => ({ sequence, message }) as RunnerEvent,
          ),
        );

        const rows = yield* listProviderKeyRows(
          agent.userId,
          agent.workspaceId,
          PROVIDER_KEY_KIND.API_KEY,
        );

        const db = yield* Database;

        const written = yield* db
          .select({
            status: turns.status,
            failure: turns.failure,
            failureDetail: turns.failureDetail,
          })
          .from(turns)
          .where(eq(turns.conversationId, agent.target.conversationId));

        expect(written.map((turn) => [turn.status, turn.failure])).toEqual([
          [TURN_STATUS.FAILED, TURN_FAILURE.MODEL],
        ]);
        expect(written[0]?.failureDetail).toContain(CODER_REFUSAL.ACCOUNT_KEY_REFUSED);
        expect(written[0]?.failureDetail).not.toContain(CURSOR_KEY_REFUSED);
        expect(written.map(agentFailureOf)).toEqual([AGENT_FAILURE.PROVIDER_KEY]);
        expect(rows.map((row) => row.status)).toEqual([status]);
        expect(reported).toEqual([]);
      }),
  );

  it.effect(
    "a runner launched before an API key is replaced cannot mark the replacement key out of credit when its turn opens after the replacement, and a later turn finished on the key verifies it",
    () =>
      Effect.gen(function* () {
        const post = yield* standing;
        yield* TestClock.setTime(1_000);

        const agent = yield* agentOn(HARNESS.CLAUDE_CODE, [
          "Run the probe.",
          "Try again.",
          "Once more.",
        ]);

        const key = yield* saveProviderKey({
          userId: agent.userId,
          workspaceId: agent.workspaceId,
          provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
          kind: PROVIDER_KEY_KIND.API_KEY,
          sealed: {
            keyVersion: 1,
            sealedDataKey: "sealed-data-key",
            sealedKey: "sealed-old-key",
          },
          hint: "…old1",
          fastAccess: null,
          now: new Date(500),
        });

        yield* agentPaidBy(agent.agentId, AGENT_PAYER.API_KEY, key);

        yield* TestClock.setTime(2_000);
        yield* saveProviderKey({
          userId: agent.userId,
          workspaceId: agent.workspaceId,
          provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
          kind: PROVIDER_KEY_KIND.API_KEY,
          sealed: {
            keyVersion: 1,
            sealedDataKey: "sealed-data-key",
            sealedKey: "sealed-new-key",
          },
          hint: "…new2",
          fastAccess: null,
          now: new Date(2_000),
          placement: { subscriptionId: key },
        });

        const outOfCredit = (lineId: string, from: number): readonly RunnerEvent[] =>
          (
            [
              { type: RUNNER_EVENT.ACCEPTED, uuid: lineId },
              {
                type: "assistant",
                message: {
                  id: "msg_refused",
                  content: [
                    { type: "text", text: "API Error: 400 Your credit balance is too low" },
                  ],
                },
                error: "billing_error",
                api_error_status: 400,
              },
              {
                type: "result",
                subtype: "success",
                is_error: true,
                api_error_status: 400,
                result: "API Error: 400 Your credit balance is too low",
              },
              { type: RUNNER_EVENT.END, reason: RUNNER_END.TURN_ENDED },
            ] satisfies readonly WireValue[]
          ).map(
            // SAFETY: each message above is one Claude Code or the runner emits, written in its JSON shape.
            (message, index) => ({ sequence: from + index, message }) as RunnerEvent,
          );

        yield* TestClock.setTime(3_000);
        yield* post(agent.bearer, outOfCredit(agent.lineId, 0));

        const afterStale = yield* listProviderKeyRows(
          agent.userId,
          agent.workspaceId,
          PROVIDER_KEY_KIND.API_KEY,
        );

        expect(afterStale.map((row) => [row.sealedKey, row.status])).toEqual([
          ["sealed-new-key", PROVIDER_KEY_STATUS.UNVERIFIED],
        ]);

        yield* TestClock.setTime(4_000);
        const relaunched = randomBytes(32).toString("base64url");
        yield* recordAgentRunnerToken(agent.userId, agent.agentId, runnerTokenDigest(relaunched));

        yield* TestClock.setTime(5_000);
        yield* post(relaunched, outOfCredit(agent.lineIds[1] ?? "", 4), RECORDED_LAUNCH + 1);

        const afterFresh = yield* listProviderKeyRows(
          agent.userId,
          agent.workspaceId,
          PROVIDER_KEY_KIND.API_KEY,
        );

        expect(afterFresh.map((row) => [row.sealedKey, row.status])).toEqual([
          ["sealed-new-key", PROVIDER_KEY_STATUS.QUOTA_EXCEEDED],
        ]);

        yield* TestClock.setTime(6_000);
        yield* post(
          relaunched,
          (
            [
              { type: RUNNER_EVENT.ACCEPTED, uuid: agent.lineIds[2] ?? "" },
              { type: "result", subtype: "success", is_error: false },
              { type: RUNNER_EVENT.END, reason: RUNNER_END.TURN_ENDED },
            ] satisfies readonly WireValue[]
          ).map(
            // SAFETY: each message above is one Claude Code or the runner emits, written in its JSON shape.
            (message, index) => ({ sequence: 8 + index, message }) as RunnerEvent,
          ),
          RECORDED_LAUNCH + 1,
        );

        const afterFinished = yield* listProviderKeyRows(
          agent.userId,
          agent.workspaceId,
          PROVIDER_KEY_KIND.API_KEY,
        );

        expect(afterFinished.map((row) => [row.sealedKey, row.status])).toEqual([
          ["sealed-new-key", PROVIDER_KEY_STATUS.VERIFIED],
        ]);
      }),
  );

  it.effect(
    "a warm Codex runner that fetches a reconnected ChatGPT token can still write plan status and usage onto the reconnected row",
    () =>
      Effect.gen(function* () {
        const post = yield* standing;
        yield* TestClock.setTime(1_000);
        const agent = yield* agentOn(HARNESS.CODEX, ["Find the queue."]);

        const plan = yield* signedIn(agent.userId, agent.workspaceId, new Date(500));
        yield* agentPaidBy(agent.agentId, AGENT_PAYER.CHATGPT_SUBSCRIPTION, plan);

        yield* TestClock.setTime(2_000);
        yield* saveProviderKey({
          userId: agent.userId,
          workspaceId: agent.workspaceId,
          provider: PROVIDER_KEY_PROVIDER.OPENAI,
          kind: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
          sealed: {
            keyVersion: 1,
            sealedDataKey: "sealed-data-key",
            sealedKey: "sealed-reconnected-sign-in",
          },
          hint: "ChatGPT",
          fastAccess: null,
          now: new Date(2_000),
          placement: { subscriptionId: plan },
        });

        yield* TestClock.setTime(3_000);
        yield* touchAgentRunnerLaunchedAt(
          yield* memberDb(agent.userId),
          agent.agentId,
          RECORDED_LAUNCH,
          new Date(3_000),
        );

        const resetsAt = Date.UTC(2026, 9, 22, 9);
        yield* TestClock.setTime(3_500);
        yield* post(
          agent.bearer,
          refusedLaunch(
            agent.lineId,
            0,
            {
              message: 'unexpected status 429: {"error":{"code":"usage_limit_reached"}}',
              codexErrorInfo: "usageLimitExceeded",
              additionalDetails: null,
            },
            [
              {
                method: "account/rateLimits/updated",
                params: {
                  rateLimits: {
                    limitId: null,
                    limitName: null,
                    primary: {
                      usedPercent: 100,
                      windowDurationMins: 300,
                      resetsAt: resetsAt / 1000,
                    },
                    secondary: null,
                    rateLimitReachedType: "rate_limit_reached",
                  },
                },
              },
            ],
          ),
        );

        const rows = yield* listProviderKeyRows(
          agent.userId,
          agent.workspaceId,
          PROVIDER_KEY_KIND.CHATGPT_OAUTH,
        );

        expect(
          rows.map((row) => [
            row.sealedKey,
            row.status,
            row.limitResetsAt?.toISOString() ?? null,
            row.usageWindows,
          ]),
        ).toEqual([
          [
            "sealed-reconnected-sign-in",
            PROVIDER_KEY_STATUS.LIMIT_REACHED,
            new Date(resetsAt).toISOString(),
            [{ usedPercent: 100, windowMins: 300, resetsAt }],
          ],
        ]);
      }),
  );

  it.effect(
    "a Gemini runner launched before a plan is reconnected cannot overwrite the reconnected plan's usage windows or offered models",
    () =>
      Effect.gen(function* () {
        const post = yield* standing;
        yield* TestClock.setTime(1_000);
        const agent = yield* agentOn(HARNESS.GEMINI, ["Find the queue."]);

        const plan = yield* saveProviderKey({
          userId: agent.userId,
          workspaceId: agent.workspaceId,
          provider: PROVIDER_KEY_PROVIDER.GOOGLE,
          kind: PROVIDER_KEY_KIND.GEMINI_PLAN,
          sealed: {
            keyVersion: 1,
            sealedDataKey: "sealed-data-key",
            sealedKey: "sealed-old-plan",
          },
          hint: "Google AI",
          fastAccess: null,
          now: new Date(500),
        });

        yield* agentPaidBy(agent.agentId, AGENT_PAYER.GEMINI_SUBSCRIPTION, plan);

        yield* TestClock.setTime(2_000);
        yield* saveProviderKey({
          userId: agent.userId,
          workspaceId: agent.workspaceId,
          provider: PROVIDER_KEY_PROVIDER.GOOGLE,
          kind: PROVIDER_KEY_KIND.GEMINI_PLAN,
          sealed: {
            keyVersion: 1,
            sealedDataKey: "sealed-data-key",
            sealedKey: "sealed-new-plan",
          },
          hint: "Google AI",
          fastAccess: null,
          now: new Date(2_000),
          placement: { subscriptionId: plan },
        });

        yield* TestClock.setTime(3_000);
        yield* post(
          agent.bearer,
          (
            [
              { type: RUNNER_EVENT.ACCEPTED, uuid: agent.lineId },
              {
                type: GEMINI_EVENT.QUOTA,
                windows: [{ usedPercent: 100, windowMins: 300, model: "Gemini" }],
                failed: false,
              },
              { type: GEMINI_EVENT.MODELS, models: ["gemini-4-hydrogen"] },
            ] satisfies readonly WireValue[]
          ).map(
            // SAFETY: each message above is one the Gemini runner emits, written in its JSON shape.
            (message, sequence) => ({ sequence, message }) as RunnerEvent,
          ),
        );

        const rows = yield* listProviderKeyRows(
          agent.userId,
          agent.workspaceId,
          PROVIDER_KEY_KIND.GEMINI_PLAN,
        );

        expect(rows.map((row) => [row.sealedKey, row.usageWindows, row.offeredModels])).toEqual([
          ["sealed-new-plan", null, null],
        ]);
      }),
  );

  it.effect(
    "a relaunch that fails before taking its line fails the queued follow-up as lost and never started, though the launch before it idled warm",
    () =>
      Effect.gen(function* () {
        const post = yield* standing;
        const agent = yield* agentOn(HARNESS.CODEX, ["Run the probe."]);

        const events = (from: number, messages: readonly WireValue[]) =>
          messages.map(
            // SAFETY: each message is one app-server or the runner emits, written in its JSON shape.
            (message, index) => ({ sequence: from + index, message }) as RunnerEvent,
          );

        yield* post(
          agent.bearer,
          events(0, [
            { type: RUNNER_EVENT.ACCEPTED, uuid: agent.lineId },
            notification("turn/started", { turn: { id: "turn-1" } }),
            notification("turn/completed", { turn: { id: "turn-1", status: "completed" } }),
            { type: RUNNER_EVENT.IDLE },
          ]),
        );

        const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
        yield* writer.writeAwaitingLine(
          agent.target,
          {
            text: "And the follow-up.",
            clientKey: randomUUID(),
            sender: { kind: MESSAGE_SENDER.MEMBER, userId: agent.userId },
          },
          Effect.succeed(true),
        );

        const relaunched = randomBytes(32).toString("base64url");
        yield* recordAgentRunnerToken(agent.userId, agent.agentId, runnerTokenDigest(relaunched));
        yield* post(
          relaunched,
          events(4, [
            {
              type: RUNNER_EVENT.END,
              reason: RUNNER_END.FAILED,
              detail: "thread/resume: the thread could not be read",
            },
          ]),
          RECORDED_LAUNCH + 1,
        );

        const db = yield* Database;

        const written = yield* db
          .select({ status: turns.status, failure: turns.failure, startedAt: turns.startedAt })
          .from(turns)
          .where(eq(turns.conversationId, agent.target.conversationId));

        assert.deepEqual(
          written
            .map((turn) => [turn.status, turn.failure, turn.startedAt === null])
            .sort((left, right) => String(left[0]).localeCompare(String(right[0]))),
          [
            [TURN_STATUS.FAILED, TURN_FAILURE.RUNNER_LOST, true],
            [TURN_STATUS.SETTLED, null, false],
          ],
        );
      }),
  );

  it.effect.each([
    {
      said: "offers no such model for",
      detail: "agy offers no model gemini-4-neon, only gemini-3.1-pro, gemini-3-flash",
      failure: TURN_FAILURE.MODEL,
      word: AGENT_FAILURE.MODEL_NOT_IN_PLAN,
      issues: 0,
    },
    {
      said: "refuses the model for",
      detail: 'agy refused the model gemini-4-neon-high: Model "gemini-4-neon" is not available',
      failure: TURN_FAILURE.MODEL,
      word: AGENT_FAILURE.MODEL_NOT_IN_PLAN,
      issues: 0,
    },
    {
      said: "errs on the model choice of",
      detail: "agy refused the model gemini-4-neon: Internal error",
      failure: TURN_FAILURE.RUNNER_LOST,
      word: AGENT_FAILURE.RUNNER_LOST,
      issues: 1,
    },
    {
      said: "never answers the model choice of",
      detail: "agy refused the model gemini-4-neon: agy did not answer in time",
      failure: TURN_FAILURE.RUNNER_LOST,
      word: AGENT_FAILURE.RUNNER_LOST,
      issues: 1,
    },
  ])(
    "a launch agy $said a Gemini plan before it takes its line reads as $word, keeps the models agy listed, and leaves the plan's status alone",
    ({ detail, failure, word, issues }) =>
      Effect.gen(function* () {
        const reported: unknown[] = [];

        const reporting = ErrorReporter.layer([
          ErrorReporter.make(({ attributes }) => {
            reported.push(attributes.agentId);
          }),
        ]);

        const post = yield* standingWith({}, reporting);
        const agent = yield* agentOn(HARNESS.GEMINI, ["Find the queue."]);

        const plan = yield* saveProviderKey({
          userId: agent.userId,
          workspaceId: agent.workspaceId,
          provider: PROVIDER_KEY_PROVIDER.GOOGLE,
          kind: PROVIDER_KEY_KIND.GEMINI_PLAN,
          sealed: { keyVersion: 1, sealedDataKey: "sealed-data-key", sealedKey: "sealed-plan" },
          hint: "…mnop",
          fastAccess: null,
          now: new Date(0),
        });

        yield* agentPaidBy(agent.agentId, AGENT_PAYER.GEMINI_SUBSCRIPTION, plan);

        const offered = ["gemini-3.1-pro", "gemini-3-flash"];

        yield* post(
          agent.bearer,
          [
            { type: GEMINI_EVENT.MODELS, models: offered },
            { type: RUNNER_EVENT.END, reason: RUNNER_END.FAILED, detail },
          ].map(
            // SAFETY: each message is one the Gemini runner emits, written in its JSON shape.
            (message, sequence) => ({ sequence, message }) as RunnerEvent,
          ),
        );

        const db = yield* Database;

        const written = yield* db
          .select({
            status: turns.status,
            failure: turns.failure,
            failureDetail: turns.failureDetail,
          })
          .from(turns)
          .where(eq(turns.conversationId, agent.target.conversationId));

        const rows = yield* listProviderKeyRows(
          agent.userId,
          agent.workspaceId,
          PROVIDER_KEY_KIND.GEMINI_PLAN,
        );

        expect(written.map((turn) => [turn.status, turn.failure])).toEqual([
          [TURN_STATUS.FAILED, failure],
        ]);
        expect(written.map(agentFailureOf)).toEqual([word]);
        expect(written[0]?.failureDetail).toContain(detail);
        expect(rows.map((row) => [row.status, row.offeredModels])).toEqual([
          [PROVIDER_KEY_STATUS.UNVERIFIED, offered],
        ]);
        expect(reported).toHaveLength(issues);
      }),
  );

  const PLAN_SIGN_IN_REFUSED = `account/login/start: The service refused the plan's sign-in: ${HOSTED_API_ERROR.AGENT_PLAN_SIGNED_OUT}`;

  it.effect.each(
    Object.values(HARNESS).flatMap((harness) =>
      [
        {
          said: "refused",
          end: { failure: RUNNER_FAILURE.REFUSED, detail: PLAN_SIGN_IN_REFUSED },
          stored: TURN_FAILURE.MODEL,
          word: AGENT_FAILURE.PLAN_SIGNED_OUT,
          outcome: CARRY_ON_OUTCOME.NONE,
        },
        {
          said: "crashed",
          end: { failure: RUNNER_FAILURE.CRASHED, detail: PLAN_SIGN_IN_REFUSED },
          stored: TURN_FAILURE.RUNNER_LOST,
          word: AGENT_FAILURE.RUNNER_LOST,
          outcome: CARRY_ON_OUTCOME.REDELIVER,
        },
        {
          said: "failed, by a runner released before it said how,",
          end: { detail: PLAN_SIGN_IN_REFUSED },
          stored: TURN_FAILURE.RUNNER_LOST,
          word: AGENT_FAILURE.RUNNER_LOST,
          outcome: CARRY_ON_OUTCOME.REDELIVER,
        },
        {
          said: "failed, in a word a later runner adds,",
          end: { failure: "postponed", detail: PLAN_SIGN_IN_REFUSED },
          stored: TURN_FAILURE.RUNNER_LOST,
          word: AGENT_FAILURE.RUNNER_LOST,
          outcome: CARRY_ON_OUTCOME.REDELIVER,
        },
      ].map((scenario) => ({ ...scenario, harness, runtime: harness.runtime })),
    ),
  )(
    "a $runtime launch $said before its turn opens is stored as $stored, and its carry-on is $outcome",
    ({ harness, end, stored, word, outcome }) =>
      Effect.gen(function* () {
        const post = yield* standing;
        const agent = yield* agentOn(harness, ["Find the queue."]);
        yield* post(agent.bearer, [
          // SAFETY: the message is a runner's end in its JSON shape, of this release or another.
          {
            sequence: 0,
            message: { type: RUNNER_EVENT.END, reason: RUNNER_END.FAILED, ...end },
          } as RunnerEvent,
        ]);

        const stands = Option.getOrThrow(yield* readAgent(agent.userId, agent.agentId));
        const turn = yield* latestTurnOf(agent.userId, stands.conversationId);

        expect([turn?.status, turn?.failure]).toEqual([TURN_STATUS.FAILED, stored]);
        expect(agentFailureOf(turn)).toBe(word);
        expect(turn?.failureDetail).toContain(PLAN_SIGN_IN_REFUSED);
        expect(yield* decidedCarryOn(stands, turn)).toEqual({ outcome });
      }),
  );

  it.effect(
    "a relaunch that fails before taking its line fails the queued follow-up even when a prior warm projection recorded no warmLaunch",
    () =>
      Effect.gen(function* () {
        const post = yield* standing;
        const agent = yield* agentOn(HARNESS.CODEX, ["Run the probe."]);

        const events = (from: number, messages: readonly WireValue[]) =>
          messages.map(
            // SAFETY: each message is one app-server or the runner emits, written in its JSON shape.
            (message, index) => ({ sequence: from + index, message }) as RunnerEvent,
          );

        yield* post(
          agent.bearer,
          events(0, [
            { type: RUNNER_EVENT.ACCEPTED, uuid: agent.lineId },
            notification("turn/started", { turn: { id: "turn-1" } }),
            notification("turn/completed", { turn: { id: "turn-1", status: "completed" } }),
            { type: RUNNER_EVENT.IDLE },
          ]),
        );

        const db = yield* Database;
        yield* db
          .update(conversations)
          .set({ nativeProjection: sql`${conversations.nativeProjection} - 'warmLaunch'` })
          .where(eq(conversations.id, agent.target.conversationId));

        const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
        yield* writer.writeAwaitingLine(
          agent.target,
          {
            text: "And the follow-up.",
            clientKey: randomUUID(),
            sender: { kind: MESSAGE_SENDER.MEMBER, userId: agent.userId },
          },
          Effect.succeed(true),
        );

        const relaunched = randomBytes(32).toString("base64url");
        yield* recordAgentRunnerToken(agent.userId, agent.agentId, runnerTokenDigest(relaunched));
        yield* post(
          relaunched,
          events(4, [
            {
              type: RUNNER_EVENT.END,
              reason: RUNNER_END.FAILED,
              detail: "the CLI could not start",
            },
          ]),
          RECORDED_LAUNCH + 1,
        );

        const written = yield* db
          .select({ status: turns.status, failure: turns.failure })
          .from(turns)
          .where(eq(turns.conversationId, agent.target.conversationId));

        expect(
          written
            .map((turn) => [turn.status, turn.failure])
            .sort((left, right) => String(left[0]).localeCompare(String(right[0]))),
        ).toEqual([
          [TURN_STATUS.FAILED, TURN_FAILURE.RUNNER_LOST],
          [TURN_STATUS.SETTLED, null],
        ]);
      }),
  );
});

it.layer(SUITE)("the runner events route, on a persistent Codex turn", (it) => {
  it.effect(
    "a persistent turn whose command never returns fails once its model has been quiet past the cap, though the command keeps printing",
    () =>
      Effect.gen(function* () {
        const post = yield* standing;
        const agent = yield* agentOn(HARNESS.CODEX, ["Run the server."]);
        let sequence = 0;

        const posted = (messages: readonly WireValue[]) =>
          post(
            agent.bearer,
            messages.map(
              // SAFETY: each message is one app-server or the runner emits, written in its JSON shape.
              (message) => ({ sequence: sequence++, message }) as RunnerEvent,
            ),
          );

        yield* posted([
          { type: RUNNER_EVENT.ACCEPTED, uuid: agent.lineId },
          notification("turn/started", { turn: { id: "turn-1" } }),
          notification("item/started", {
            item: { type: "commandExecution", id: "cmd-1", command: "serve", status: "inProgress" },
          }),
        ]);

        const db = yield* Database;

        const [opened] = yield* db
          .update(turns)
          .set({ reasoningEffort: PERSISTENT_EFFORT.EFFORT })
          .where(eq(turns.conversationId, agent.target.conversationId))
          .returning({ id: turns.id });

        const turnId = opened?.id ?? "";
        const end = (yield* Clock.currentTimeMillis) + TURN_DEADLINE.PERSISTENT_QUIET_MS;

        while ((yield* Clock.currentTimeMillis) <= end) {
          yield* TestClock.adjust(Duration.minutes(10));
          yield* posted([
            notification("item/commandExecution/outputDelta", { itemId: "cmd-1", delta: "ok\n" }),
          ]);
        }

        const handled = yield* DUE_CHECK_HANDLERS[DUE_CHECK_KIND.TURN_DEADLINE]
          .handle(turnId, yield* Clock.currentTimeMillis)
          .pipe(Effect.provide(noNetwork));

        const [row] = yield* db
          .select({ status: turns.status })
          .from(turns)
          .where(eq(turns.id, turnId));

        assert.deepEqual([handled, row?.status], [DUE_CHECK_ACTED, TURN_STATUS.FAILED]);
      }),
  );
});

it.layer(SUITE)("the runner events route, on a Codex turn's lease", (it) => {
  const RETRYING = notification("error", {
    error: { message: "Reconnecting... 1/5" },
    willRetry: true,
  });

  it.effect.each([
    { said: "a retry notice", message: RETRYING, renews: false },
    {
      said: "an MCP server's status",
      message: notification("mcpServer/startupStatus/updated", { name: "team", status: "ready" }),
      renews: false,
    },
    {
      said: "a plan's rate limits",
      message: notification("account/rateLimits/updated", { rateLimits: {} }),
      renews: false,
    },
    {
      said: "a reasoning delta",
      message: notification("item/reasoning/summaryTextDelta", { itemId: "rs-1", delta: "Hm" }),
      renews: true,
    },
    {
      said: "a turn's plan",
      message: notification("turn/plan/updated", { plan: [] }),
      renews: true,
    },
    {
      said: "a token count",
      message: notification("thread/tokenUsage/updated", {}),
      renews: true,
    },
  ])("$said renews the lease: $renews", ({ message, renews }) =>
    Effect.gen(function* () {
      const post = yield* standing;
      const agent = yield* agentOn(HARNESS.CODEX, ["Find the queue."]);
      const db = yield* Database;

      const lease = Effect.map(
        db
          .select({ until: turns.leaseUntil })
          .from(turns)
          .where(eq(turns.conversationId, agent.target.conversationId)),
        ([turn]) => turn?.until?.getTime() ?? 0,
      );

      const posted = (from: number, sent: readonly WireValue[]) =>
        post(
          agent.bearer,
          sent.map(
            // SAFETY: each message is one app-server or the runner emits, written in its JSON shape.
            (each, index) => ({ sequence: from + index, message: each }) as RunnerEvent,
          ),
        );

      yield* posted(0, [
        { type: RUNNER_EVENT.ACCEPTED, uuid: agent.lineId },
        notification("turn/started", { turn: { id: "turn-1" } }),
      ]);

      const opened = yield* lease;
      yield* TestClock.adjust(Duration.minutes(5));
      yield* posted(2, [message]);

      expect((yield* lease) > opened).toBe(renews);
    }),
  );
});

it.layer(SUITE)(
  "the runner events route, when a resume loses its session before a turn opens",
  (it) => {
    const recordingRetries = () => {
      const retries: { readonly replayed: boolean; readonly lineId: string | undefined }[] = [];

      const layer = Layer.succeed(NativeAgentSessions, {
        sessions: () =>
          Option.some(
            Effect.succeed({
              boot: () =>
                Effect.succeed({
                  outcome: SESSION_SEND_OUTCOME.ACCEPTED,
                  sessionId: `${NATIVE_SESSION_PREFIX.claude_code}${randomUUID()}`,
                  up: Effect.succeed(MACHINE_UP.READY),
                }),
              open: () =>
                Effect.succeed({
                  outcome: SESSION_SEND_OUTCOME.ACCEPTED,
                  sessionId: `${NATIVE_SESSION_PREFIX.claude_code}${randomUUID()}`,
                }),
              send: (sessionId) =>
                Effect.succeed({
                  outcome: SESSION_SEND_OUTCOME.ACCEPTED,
                  sessionId,
                  deliveryId: randomUUID(),
                }),
              retry: (sessionId, message, replayed = false) =>
                Effect.sync(() => {
                  retries.push({ replayed, lineId: message.lineId });

                  return {
                    outcome: SESSION_SEND_OUTCOME.ACCEPTED,
                    sessionId,
                    deliveryId: randomUUID(),
                  };
                }),
              answer: () => Effect.succeed(RUNNER_ANSWER.NOT_LIVE),
              retune: () => Effect.succeed(RUNNER_CHOICE.NOT_LIVE),
              halt: () => Effect.succeed(true),
              deliverTurn: () => Effect.succeed(TURN_HANDOVER.HANDED),
              warm: () => Effect.void,
              cancel: () => Effect.succeed({ outcome: SESSION_CANCEL_OUTCOME.ACCEPTED }),
              reset: () => Effect.succeed({ outcome: SESSION_RESET_OUTCOME.RESET }),
            }),
          ),
      });

      return { retries, layer };
    };

    for (const scenario of [
      {
        name: "Claude Code",
        harness: HARNESS.CLAUDE_CODE,
        prefix: NATIVE_SESSION_PREFIX.claude_code,
        detail: `Claude Code returned an error result: No conversation found with session ID: ${SESSION}`,
      },
      {
        name: "Gemini",
        harness: HARNESS.GEMINI,
        prefix: NATIVE_SESSION_PREFIX.gemini,
        detail: GEMINI_SESSION_LOST_DETAIL,
      },
    ]) {
      it.effect(
        `replays a ${scenario.name} turn once from its awaiting line instead of failing runner_lost, and fails without looping if the replay also loses its session`,
        () =>
          Effect.gen(function* () {
            const { retries, layer } = recordingRetries();
            const post = yield* standingWith({}, layer);
            const agent = yield* agentOn(scenario.harness, ["Pick up where we left off."]);

            yield* claimRuntimeSession(
              agent.target,
              `${scenario.prefix}${randomUUID()}`,
              new Date(0),
            );

            const failedEnd = (sequence: number): RunnerEvent =>
              // SAFETY: RUNNER_EVENT.END with RUNNER_END.FAILED matches the runner's wire shape.
              ({
                sequence,
                message: {
                  type: RUNNER_EVENT.END,
                  reason: RUNNER_END.FAILED,
                  detail: scenario.detail,
                },
              }) as RunnerEvent;

            yield* post(agent.bearer, [failedEnd(0)], RECORDED_LAUNCH);

            const afterFirst = yield* transcriptOf(agent.target.conversationId);
            expect(afterFirst.turns.map((turn) => turn.status)).toEqual([TURN_STATUS.RUNNING]);
            expect(retries).toEqual([{ replayed: true, lineId: agent.lineId }]);

            const relaunched = randomBytes(32).toString("base64url");
            yield* recordAgentRunnerToken(
              agent.userId,
              agent.agentId,
              runnerTokenDigest(relaunched),
            );
            yield* post(relaunched, [failedEnd(1)], RECORDED_LAUNCH + 1);

            const db = yield* Database;

            const afterSecond = yield* db
              .select({ status: turns.status, failure: turns.failure })
              .from(turns)
              .where(eq(turns.conversationId, agent.target.conversationId));

            expect(retries).toHaveLength(1);
            expect(afterSecond.map((turn) => [turn.status, turn.failure])).toEqual([
              [TURN_STATUS.FAILED, TURN_FAILURE.MODEL],
            ]);
          }),
      );
    }

    it.effect("carries a turn on once its provider's connection is back", () =>
      Effect.gen(function* () {
        const { layer } = recordingRetries();
        const post = yield* standingWith({}, layer);
        const agent = yield* agentWithBearer;

        yield* claimRuntimeSession(
          agent.target,
          `${NATIVE_SESSION_PREFIX.claude_code}${randomUUID()}`,
          new Date(0),
        );

        const host = "api.anthropic.com";

        const posted = yield* post(agent.bearer, [
          { sequence: 0, message: { type: RUNNER_EVENT.ACCEPTED, uuid: agent.lineId } },
          { sequence: 1, message: { type: RUNNER_EVENT.CONNECTION_LOST, host } },
          { sequence: 2, message: { type: RUNNER_EVENT.CONNECTION_RESTORED, host, carryOn: true } },
        ]);

        const { rows } = yield* transcriptOf(agent.target.conversationId);

        expect(posted.status).toBe(HOSTED_HTTP_STATUS.OK);
        expect(JSON.stringify(rows)).toContain("the connection to the model's provider was lost");
      }),
    );
  },
);
