import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { it } from "@effect/vitest";
import { RUNNER_END, RUNNER_EVENT, type RunnerEvent } from "@repo/agent-runner/protocol";
import { Database } from "@repo/database/core/query";
import {
  createAgent,
  latestTurnsOfReached,
  readAgentRouting,
  recordAgentPayer,
  recordAgentRunnerLaunch,
  recordAgentRunnerToken,
} from "@repo/database/models/agent-store";
import { listProviderKeyRows, saveProviderKey } from "@repo/database/models/provider-key-store";
import { readTask, updateTask } from "@repo/database/models/task-store";
import { releaseWaitedTurns } from "@repo/database/models/turn-state";
import {
  type SettledTurnListener,
  type StartedTurnListener,
  storeWriter,
} from "@repo/database/models/writer";
import { user } from "@repo/database/schemas/auth";
import { messages, turns } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME, MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { getTestDB, startTask } from "@repo/database/testing";
import { AGENT_KIND, AGENT_PAYER, type AgentPayer } from "@repo/features/agent-wire";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
} from "@repo/features/provider-key-wire";
import { TASK_STATUS } from "@repo/features/task-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { TURN_STATUS, valueFromJsonText, type WireRecord, type WireValue } from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import type { StoredUIMessage } from "@repo/wire/ui-messages";
import { asc, eq } from "drizzle-orm";
import { Clock, Effect, Layer, Option } from "effect";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import {
  recordingProductAnalytics,
  SERVER_EVENT,
  SERVER_TURN_DURATION,
  SERVER_TURN_OUTCOME,
} from "../../events/server-events.js";
import type { AfterResponse } from "../../http/after-response.js";
import { HOSTED_HTTP_STATUS } from "../../http/http.js";
import { NO_GITHUB } from "../../testing/github-app-fake.js";
import { CODER_TOOL_SET } from "../coder-host/tool-set.js";
import { launchUrl, runnerTokenDigest } from "../workspace-mcp/bearer.js";
import { claudeCodeMoments } from "./claude-code-moments.js";
import {
  RUNNER_EVENTS_PATH,
  type RunnerEventsOptions,
  runnerEventsApp,
} from "./runner-events-app.js";

/** What every case runs over: the store, and sandboxes kept in memory. */
const SUITE = Layer.merge(getTestDB(), memorySandbox().layer);

/**
 * The events route, answered by its group the way a function answers it,
 * over a real dialect: a runner's batches of Claude Code's SDK messages,
 * posted under its bearer, land in the agent's transcript as the retired
 * runtime's relay wrote its own, a batch posted again changes nothing, and a wrong or
 * retired bearer is refused before anything is read. The stream is P00's
 * hermetic one, as the runner's own tests replay it
 * (`packages/agent-runner/src/testing/recorded-stream.ts`), numbered as the
 * runner posts it. Synthetic accounts, words, and ids throughout.
 */

const ORIGIN = "https://app.test";
const SESSION = "00000000-0000-4000-8000-000000000001";
const NONCE = "a1b2c3d4e5f6";

/** What the route counted, across the file; a test reads its own account's. */
const ANALYTICS = recordingProductAnalytics();

/** The route's group over the test's database, as a fetch. */
const standingWith = (
  options: RunnerEventsOptions,
  after:
    | Layer.Layer<AfterResponse>
    | Layer.Layer<SettledTurnListener | StartedTurnListener>
    | Layer.Layer<never> = Layer.empty,
) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      memorySandbox().layer,
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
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

    return (bearer: string | undefined, events: readonly RunnerEvent[], launch?: number) =>
      Effect.promise(async () => {
        const headers = new Headers({ "content-type": "application/json" });

        if (bearer !== undefined) headers.set("authorization", `Bearer ${bearer}`);
        const url = `${ORIGIN}${RUNNER_EVENTS_PATH}`;

        const response = await web.handler(
          new Request(launch === undefined ? url : launchUrl(url, launch), {
            method: "POST",
            headers,
            body: JSON.stringify({ events }),
          }),
        );

        return { status: response.status, body: await response.json() };
      });
  });

const standing = standingWith({});

/** What each harness's agent is started on. */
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
} as const;

/** A coding agent on the harness given, on a task or in the task's workspace on none, a runner's bearer recorded for it, and the developer's lines awaiting their turns. */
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
      descriptionSnapshot: "# Teammate invitations\n",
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
      agentId: agent.id,
      taskId: task.id,
      target,
      bearer,
      lineId,
      lineIds,
      payer: harness.payer,
    };
  });

/** The task's status as the account reads it. */
const taskStatusOf = (userId: string, taskId: string) =>
  Effect.map(readTask(userId, taskId), (read) => Option.getOrThrow(read).task.status);

const agentWithBearer = agentOn(HARNESS.CLAUDE_CODE, ["Run the probe."]);

/** The SDK messages of P00's workflow turn, in the pinned SDK's shapes, as the runner numbers and posts them. */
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
      message: { content: [{ type: "text", text: "Background done. AGENT-PROBE-TURN-1-DONE" }] },
      ...envelope,
    },
    result(3, 2),
    { type: RUNNER_EVENT.END, reason: RUNNER_END.TURN_ENDED },
  ];

  // SAFETY: each message above is one the pinned SDK or the runner emits, written in its JSON shape.
  return messagesOfTurn.map((message, sequence) => ({ sequence, message }) as RunnerEvent);
}

/** The conversation's rows as a reader of the transcript sees them: each message's role and parts, and each turn's end. */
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

/** What the record settles a call with that its turn ended, or was canceled, before it answered. */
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

/** A part as the transcript draws it: its type, and its words, state, and output where it has them. */
function drawn(part: StoredUIMessage["parts"][number]): readonly WireValue[] {
  const fields: WireValue[] = [part.type];

  if ("text" in part) fields.push(part.text);
  else if ("state" in part && part.state !== undefined) fields.push(part.state);

  if ("output" in part && part.output !== undefined) {
    fields.push(valueFromJsonText(JSON.stringify(part.output)));
  }

  return fields;
}

it.layer(SUITE)("the runner events route", (it) => {
  it.effect(
    "P00's workflow turn lands as one turn: the line it took, each call settled, the words, and its cost",
    () =>
      Effect.gen(function* () {
        const post = yield* standing;
        const agent = yield* agentWithBearer;
        const events = workflowTurn(agent.lineId);
        // The task was marked done: its turn takes the task up again (`tasks/task-finish.ts`).
        yield* updateTask(agent.userId, agent.taskId, { status: TASK_STATUS.DONE });

        const first = yield* post(agent.bearer, events.slice(0, 11));
        const midway = yield* transcriptOf(agent.target.conversationId);
        const reopened = yield* taskStatusOf(agent.userId, agent.taskId);
        const last = yield* post(agent.bearer, events.slice(11));
        const { rows, turns: settled } = yield* transcriptOf(agent.target.conversationId);

        assert.deepEqual(first.body, { applied: 11, sequence: 10 });
        assert.deepEqual(last.body, { applied: 4, sequence: 14 });
        assert.equal(reopened, TASK_STATUS.IN_PROGRESS);
        // A model turn that ends with work still in flight leaves the agent's turn running,
        // and the words forming after it are told through their last finished sentence.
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
          // P00's stream never answers these two, so the turn's end settles them as unanswered.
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
              agent_kind: AGENT_KIND.CODER,
            },
          ],
        );
      }),
  );

  it.effect("a batch posted again, whole or overlapping, changes nothing", () =>
    Effect.gen(function* () {
      const post = yield* standing;
      const agent = yield* agentWithBearer;
      const events = workflowTurn(agent.lineId);
      yield* post(agent.bearer, events.slice(0, 12));
      const once = yield* transcriptOf(agent.target.conversationId);

      const again = yield* post(agent.bearer, events.slice(0, 12));
      const overlapping = yield* post(agent.bearer, events.slice(8, 12));
      const twice = yield* transcriptOf(agent.target.conversationId);

      assert.deepEqual(again.body, { applied: 0, sequence: 11 });
      assert.deepEqual(overlapping.body, { applied: 0, sequence: 11 });
      assert.deepEqual(twice, once);
    }),
  );

  it.effect(
    "a NUL or half a character a tool's answer carries, in its text or in the JSON our own tool answers, lands as a replacement character, not a refused batch",
    () =>
      Effect.gen(function* () {
        const post = yield* standing;
        const agent = yield* agentWithBearer;

        // A command's output may hold a NUL, and our own tool's JSON may spell one, or half an
        // emoji a cut of its words split (STAG-3994), that its reading makes real, which no Postgres
        // jsonb value can hold.
        const events = workflowTurn(agent.lineId).map(
          (event) =>
            // SAFETY: each event is one the pinned SDK or the runner emits, two tool answers' text alone changed.
            JSON.parse(
              JSON.stringify(event)
                .replace("File created", "File\\u0000created\\ud83d")
                .replace('\\"inbox\\":[]', '\\"inbox\\":[\\"a\\\\u0000b\\",\\"adds \\\\ud83d\\"]'),
            ) as RunnerEvent,
        );

        const landed = yield* post(agent.bearer, events.slice(0, 6));
        const { rows } = yield* transcriptOf(agent.target.conversationId);

        assert.deepEqual(landed, {
          status: HOSTED_HTTP_STATUS.OK,
          body: { applied: 6, sequence: 5 },
        });
        assert.deepEqual(rows.at(-1)?.parts.map(drawn).slice(1, 4), [
          ["tool-Write", "output-available", "File�created�"],
          ["step-start"],
          ["tool-read_inbox", "output-available", { status: "accepted", inbox: ["a�b", "adds �"] }],
        ]);
      }),
  );

  it.effect(
    "an event read as a value the store can never keep is passed over, the events around it land, and the batch posted again applies nothing",
    () =>
      Effect.gen(function* () {
        // Half a character the boundary's cleaning did not foresee, as a reader would hand on a value
        // it had not met, which Postgres refuses in a JSON value as a data exception.
        const post = yield* standingWith({
          read: (message, held) =>
            // SAFETY: the moments are the real reader's, one marked word in them replaced.
            JSON.parse(
              JSON.stringify(claudeCodeMoments(message, held)).replaceAll("UNKEPT", "\\ud83d"),
            ) as ReturnType<typeof claudeCodeMoments>,
        });

        const agent = yield* agentWithBearer;

        const events = workflowTurn(agent.lineId).map(
          (event) =>
            // SAFETY: each event is one the pinned SDK or the runner emits, one tool answer's text alone changed.
            JSON.parse(
              JSON.stringify(event).replace('\\"inbox\\":[]', '\\"inbox\\":[\\"UNKEPT\\"]'),
            ) as RunnerEvent,
        );

        const landed = yield* post(agent.bearer, events.slice(0, 7));
        const again = yield* post(agent.bearer, events.slice(0, 7));
        const { rows } = yield* transcriptOf(agent.target.conversationId);

        assert.deepEqual(landed, {
          status: HOSTED_HTTP_STATUS.OK,
          body: { applied: 6, sequence: 6 },
        });
        assert.deepEqual(again.body, { applied: 0, sequence: 6 });
        assert.deepEqual(rows.at(-1)?.parts.map(drawn).slice(1), [
          ["tool-Write", "output-available", "File created"],
          ["step-start"],
          // The answer passed over took its step's boundary with it, and the call stands unanswered.
          ["tool-read_inbox", "input-available"],
          ["tool-Bash", "input-available"],
        ]);
      }),
  );

  it.effect(
    "a wrong bearer, none, a launch a newer one replaced under the bearer its sandbox's firewall now swaps in, and one retired from the conversation are refused",
    () =>
      Effect.gen(function* () {
        const post = yield* standing;
        const agent = yield* agentWithBearer;
        const events = workflowTurn(agent.lineId).slice(0, 2);

        const wrong = yield* post(randomBytes(32).toString("base64url"), events);
        const none = yield* post(undefined, events);
        // A newer launch in the same sandbox records the bearer its one firewall swap hands both runners.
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
        // The launch now recorded is admitted under the same bearer, its heartbeat taken.
        const current = yield* post(agent.bearer, [], 2);
        yield* recordAgentRunnerToken(agent.userId, agent.agentId, null);
        const retired = yield* post(agent.bearer, events);
        const { rows, turns: written } = yield* transcriptOf(agent.target.conversationId);

        assert.deepEqual(
          [wrong.status, none.status, replaced.status, current.status, retired.status],
          [
            HOSTED_HTTP_STATUS.UNAUTHORIZED,
            HOSTED_HTTP_STATUS.UNAUTHORIZED,
            HOSTED_HTTP_STATUS.UNAUTHORIZED,
            HOSTED_HTTP_STATUS.OK,
            HOSTED_HTTP_STATUS.UNAUTHORIZED,
          ],
        );
        // The awaiting line and the turn it queued alone stand: nothing of the batch was applied.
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

/** P16's hermetic recording of app-server's stdio, as the runner's own tests play it. */
const CODEX_RECORDING = new URL(
  "../../../../../packages/agent-runner/src/testing/app-server.jsonl",
  import.meta.url,
);

const THREAD = "00000000-0000-4000-8000-000000000002";

/** One line of the recording: which phase of the probe, which way it went, and what it said. */
interface RecordedLine {
  readonly phase: string;
  readonly direction: "client" | "server";
  readonly message: WireRecord;
}

/**
 * P16's recording cut into the launches P20's runner makes of it, each as
 * the events it posts: the notifications app-server sent, an ACCEPTED for
 * each of our lines where the runner's `turn/start` or `turn/steer` hands
 * one over, and the launch's END. The first launch runs the workflow turn
 * (steered once), the second the `sleep 600` turn it stops, and the third,
 * after a restart, the resumed thread's turn.
 */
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

/** The usage the record keeps of a Codex turn: its counts, on the model the agent ran on. */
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

/** One notification app-server sends on the session's thread, as the runner posts it. */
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
          // Each launch is posted in two batches, as the runner may split it.
          const half = Math.floor(events.length / 2);
          yield* post(agent.bearer, events.slice(0, half));
          yield* post(agent.bearer, events.slice(half));
        }

        const { rows, turns: settled } = yield* transcriptOf(agent.target.conversationId);

        assert.deepEqual(
          rows.map((row) => row.role),
          ["user", "user", "user", "user", "assistant", "assistant", "assistant"],
        );
        // Each line joins the turn that took it, the steered one beside the line that opened the first.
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
        // The resumed thread reports its total again before its turn: that meters nothing.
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

  /** The account's ChatGPT sign-in, kept as connecting keeps it: sealed, and not yet answered. */
  const signedIn = (userId: string, at = new Date(0)) =>
    saveProviderKey(
      userId,
      PROVIDER_KEY_PROVIDER.OPENAI,
      PROVIDER_KEY_KIND.CHATGPT_OAUTH,
      { keyVersion: 1, sealedDataKey: "sealed-data-key", sealedKey: "sealed-sign-in" },
      "ChatGPT",
      null,
      at,
    );

  /** One launch whose one turn OpenAI refused as said, numbered from `from`, with what Codex heard first. */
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
    "a limit a Codex turn reaches is written to the subscription its agent runs on, and the account's first stands",
    () =>
      Effect.gen(function* () {
        const post = yield* standing;
        const agent = yield* agentOn(HARNESS.CODEX, ["Find the queue."]);
        yield* signedIn(agent.userId);

        const second = yield* saveProviderKey(
          agent.userId,
          PROVIDER_KEY_PROVIDER.OPENAI,
          PROVIDER_KEY_KIND.CHATGPT_OAUTH,
          { keyVersion: 1, sealedDataKey: "sealed-data-key", sealedKey: "sealed-second-sign-in" },
          "ChatGPT",
          null,
          new Date(0),
          null,
          { add: true },
        );

        yield* recordAgentPayer(
          agent.userId,
          agent.agentId,
          AGENT_PAYER.CHATGPT_SUBSCRIPTION,
          second,
        );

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
        const rows = yield* listProviderKeyRows(agent.userId, PROVIDER_KEY_KIND.CHATGPT_OAUTH);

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

  /** The account's Claude setup-token, kept as pasting keeps it: sealed, and not yet answered. */
  const pasted = (userId: string, at = new Date(0)) =>
    saveProviderKey(
      userId,
      PROVIDER_KEY_PROVIDER.ANTHROPIC,
      PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
      { keyVersion: 1, sealedDataKey: "sealed-data-key", sealedKey: "sealed-setup-token" },
      "sk-ant-oat01…fake",
      null,
      at,
    );

  /** Events numbered on from where the last batch left off. */
  const numberedFrom = (from: number, messagesOfLaunch: readonly unknown[]) =>
    // SAFETY: each message is one the pinned SDK or the runner emits, written in its JSON shape.
    messagesOfLaunch.map((message, index) => ({ sequence: from + index, message }) as RunnerEvent);

  /** One launch whose one turn Claude Code ended in error, with what it said first. */
  const failedClaudeLaunch = (
    lineId: string,
    said: readonly WireValue[],
    limitReply = false,
  ): readonly unknown[] => {
    const top = { parent_tool_use_id: null, session_id: SESSION };

    return [
      { type: RUNNER_EVENT.ACCEPTED, uuid: lineId },
      { type: "system", subtype: "init", ...top },
      ...said,
      ...(limitReply
        ? [
            {
              type: "assistant",
              error: "rate_limit",
              message: {
                id: "msg_limit",
                content: [
                  { type: "text", text: "You've hit your session limit · resets 11pm (UTC)" },
                ],
              },
              ...top,
            },
          ]
        : []),
      { type: "result", subtype: "success", is_error: true, ...top },
      { type: RUNNER_EVENT.END, reason: RUNNER_END.TURN_ENDED },
    ];
  };

  it.effect(
    "a turn the plan's limit cuts short, with no other payer but a reset named, stays open until the reset, which the sweep releases it at for the next launch to finish",
    () =>
      Effect.gen(function* () {
        const post = yield* standing;
        const agent = yield* agentOn(HARNESS.CLAUDE_CODE, ["Run the probe."]);
        const only = yield* pasted(agent.userId);
        yield* recordAgentPayer(agent.userId, agent.agentId, AGENT_PAYER.CLAUDE_SUBSCRIPTION, only);
        const resetsAt = Date.UTC(2026, 9, 21, 15, 40);
        const top = { parent_tool_use_id: null, session_id: SESSION };

        const limited = numberedFrom(
          0,
          failedClaudeLaunch(
            agent.lineId,
            [
              {
                type: "rate_limit_event",
                rate_limit_info: {
                  status: "rejected",
                  rateLimitType: "five_hour",
                  resetsAt: resetsAt / 1000,
                },
                uuid: randomUUID(),
                ...top,
              },
            ],
            true,
          ),
        );

        yield* post(agent.bearer, limited);

        const waiting = (yield* latestTurnsOfReached([agent.target.conversationId])).get(
          agent.target.conversationId,
        );

        const early = yield* releaseWaitedTurns(new Date(resetsAt - 1), 1000);
        const released = yield* releaseWaitedTurns(new Date(resetsAt), 1000);

        // The launch the sweep hands it on to, past the reset, handed the turn's own line again.
        const bearer = randomBytes(32).toString("base64url");

        const launch = Option.getOrThrow(
          yield* recordAgentRunnerLaunch(agent.userId, agent.agentId, runnerTokenDigest(bearer)),
        );

        const ran = workflowTurn(agent.lineId).map((event) => event.message);
        yield* post(bearer, numberedFrom(limited.length, ran), launch);
        const finished = yield* transcriptOf(agent.target.conversationId);

        assert.deepEqual(
          finished.rows.flatMap((row) =>
            row.parts.flatMap((part) => (part.type === "data-usage-limit" ? [part.data] : [])),
          ),
          [{ agent: "Claude", resetsAt }],
        );
        assert.ok(!JSON.stringify(finished.rows).includes("You've hit your session limit"));
        assert.equal(waiting?.status, TURN_STATUS.RUNNING);
        assert.equal(waiting?.waitsUntil?.getTime(), resetsAt);
        assert.ok((waiting?.leaseUntil?.getTime() ?? 0) > resetsAt);
        assert.deepEqual(
          early.filter((turn) => turn.conversationId === agent.target.conversationId),
          [],
        );
        assert.deepEqual(
          released
            .filter((turn) => turn.conversationId === agent.target.conversationId)
            .map((turn) => turn.turnId),
          [waiting?.id],
        );
        assert.deepEqual(
          finished.turns.map((turn) => turn.status),
          [TURN_STATUS.SETTLED],
        );
        assert.equal(finished.rows.filter((row) => row.role === "user").length, 1);
      }),
  );
});
