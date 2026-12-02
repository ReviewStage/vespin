/**
 * cursor.test.ts -- one Cursor launch of the runner against a scripted SDK playing the spike's recorded messages and a fake service: the agent made or resumed on the launch's key and mode, its store mirrored and read back, messages as runs and steers, Stop as a cancel, a run's failure, silence, and cut-off, a warm launch's idle and retire, a summary's instructions, our tools as custom tools, and every message out in order.
 */

import assert from "node:assert/strict";
import type { SDKMessage } from "@cursor/sdk";
import { it } from "@effect/vitest";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { type Cause, Deferred, Effect, Exit, Fiber, Layer, Match, Queue, Stream } from "effect";
import { TestClock } from "effect/testing";
import { afterEach, vi } from "vitest";
import {
  type CursorConfig,
  INPUT_LINE,
  type InputLine,
  RUNNER_CONTROL,
  RUNNER_END,
  RUNNER_ENV,
  RUNNER_EVENT,
  RUNNER_HARNESS,
  RUNNER_TRANSCRIPTS,
  type RunnerEnd,
  type RunnerEvent,
} from "./protocol.js";
import { runAgent } from "./runner.js";
import { fakeAppServer } from "./testing/fake-app-server.js";
import { fakeCheckoutSnapshots, fakeSnapshotOf } from "./testing/fake-checkout-snapshots.js";
import { fakeClaudeCode } from "./testing/fake-claude-code.js";
import { type FakeRun, fakeCursor } from "./testing/fake-cursor.js";
import { fakeProbe } from "./testing/fake-probe.js";
import { type Answer, makeFakeService } from "./testing/fake-service.js";

afterEach(() => {
  vi.restoreAllMocks();
});

const BEARER = "runner-bearer-for-tests";

/** In the cloud's sandbox this is the launch's placeholder, the key itself set at its firewall, which the runner reads alike. */
const CURSOR_KEY = "cursor-api-key-for-tests";
const EVENTS_URL = "https://app.test/runner/events";
const MCP_URL = "https://app.test/runner/mcp";
const TRANSCRIPTS_URL = "https://app.test/api/agents/runner-transcripts";
const FIRST_SEQUENCE = 21;
const SESSION = "cursor-6f1d2a10-2c1d-4c7a-9a55-5e3b7b0f5f3e";

/** A launch in the cloud's sandbox, which names no place. */
const ENV = {
  [RUNNER_ENV.BEARER]: BEARER,
  [RUNNER_ENV.CURSOR_API_KEY]: CURSOR_KEY,
  PATH: "/usr/bin",
};

const CONFIG: CursorConfig = {
  harness: RUNNER_HARNESS.CURSOR,
  cwd: "/vercel/sandbox/repository",
  agentId: "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10",
  sdk: "/opt/agent/cursor-sdk/node_modules/@cursor/sdk/dist/esm/index.js",
  session: SESSION,
  model: { id: "grok-4.7", params: [{ id: "reasoning_effort", value: "high" }] },
  instructions: "You are a Vespin coding agent.",
  firstSequence: FIRST_SEQUENCE,
  eventsUrl: EVENTS_URL,
  mcpUrl: MCP_URL,
};

const LINE = {
  FIRST: "10000000-0000-4000-8000-000000000001",
  SECOND: "10000000-0000-4000-8000-000000000002",
  THIRD: "10000000-0000-4000-8000-000000000005",
} as const;

/** A message line as the service writes it. */
function message(text: string, uuid: string): InputLine {
  return { type: INPUT_LINE.MESSAGE, uuid, content: [{ type: "text", text }] };
}

const IDS = { agent_id: SESSION, run_id: "run-1" } as const;

/** A short turn as the spike recorded one, shortened: a status, thinking and words a token at a time, a read, and the turn's usage. */
const RECORDED_TURN: readonly SDKMessage[] = [
  { type: "status", ...IDS, status: "RUNNING" },
  { type: "thinking", ...IDS, text: "The" },
  { type: "thinking", ...IDS, text: " file" },
  {
    type: "tool_call",
    ...IDS,
    call_id: "call-1",
    name: "read",
    status: "running",
    args: { path: "/vercel/sandbox/repository/README.md" },
  },
  {
    type: "tool_call",
    ...IDS,
    call_id: "call-1",
    name: "read",
    status: "completed",
    args: { path: "/vercel/sandbox/repository/README.md" },
    result: { status: "success", value: { content: "# scratch\n", totalLines: 2, fileSize: 10 } },
  },
  {
    type: "assistant",
    ...IDS,
    message: { role: "assistant", content: [{ type: "text", text: "I" }] },
  },
  {
    type: "usage",
    ...IDS,
    usage: {
      inputTokens: 24726,
      outputTokens: 408,
      cacheReadTokens: 20096,
      cacheWriteTokens: 0,
      totalTokens: 25134,
    },
  },
];

/** The fake events route these launches post to, which settles `seen` once a message applied holds `watchFor`, and answers its posts as `answers` says. */
function fakeService(watchFor?: string, answers?: readonly Answer[]) {
  return makeFakeService({ url: EVENTS_URL, firstSequence: FIRST_SEQUENCE, watchFor, answers });
}

/** Our MCP server as the service answers it: one tool, each call's body and bearer kept, and `called` settled once a tool is called; a tool call never answered where `silent`. */
function fakeMcpRoute(silent: boolean) {
  const calls: {
    readonly authorization: string | null;
    readonly body: { readonly method: string; readonly params?: unknown };
  }[] = [];

  const called = Deferred.makeUnsafe<void>();

  const respond = async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    calls.push({ authorization: new Headers(init.headers).get("authorization"), body });

    if (body.method === "tools/call") Deferred.doneUnsafe(called, Exit.void);

    if (silent && body.method === "tools/call") return new Promise<Response>(() => {});

    const result = Match.value(body.method).pipe(
      Match.when("initialize", () => ({ protocolVersion: "2025-06-18", capabilities: {} })),
      Match.when("tools/list", () => ({
        tools: [
          {
            name: "post_thread",
            description: "Post on a thread in the inbox.",
            inputSchema: { type: "object", properties: { body: { type: "string" } } },
          },
        ],
      })),
      Match.orElse(() => ({ content: [{ type: "text", text: "Posted." }], isError: false })),
    );

    return new Response(JSON.stringify({ jsonrpc: "2.0", id: body.id, result }));
  };

  return { calls, called: Deferred.await(called), respond };
}

/** One launch over stdin lines the test writes, against a fake SDK, a fake MCP route, and a fake service. */
function launch(
  runs: readonly FakeRun[],
  service: ReturnType<typeof fakeService>,
  env: Record<string, string> = ENV,
  machine: { readonly signedIn?: boolean; readonly silentTools?: boolean } = {},
) {
  return Effect.gen(function* () {
    const cursor = fakeCursor(runs, { ...machine, env });
    const mcp = fakeMcpRoute(machine.silentTools === true);
    const cli = yield* fakeClaudeCode([]);
    const stdin = yield* Queue.unbounded<string, Cause.Done>();
    const write = (line: CursorConfig | InputLine) => Queue.offer(stdin, JSON.stringify(line));

    const run = yield* runAgent({ lines: Stream.fromQueue(stdin), env }).pipe(
      Effect.scoped,
      Effect.provide(
        Layer.mergeAll(
          cursor.layer,
          cli.layer,
          fakeHttpClientLayer((url, init) =>
            url === MCP_URL ? mcp.respond(url, init) : service.respond(url, init),
          ),
          fakeAppServer([]).layer,
          fakeProbe().layer,
          fakeCheckoutSnapshots().layer,
        ),
      ),
      Effect.forkScoped,
    );

    return {
      cursor: cursor.record,
      until: cursor.until,
      release: cursor.release,
      mcp,
      write,
      run,
    };
  });
}

/**
 * The launch's outcome, the test clock moved on until it ends, for a launch
 * that waits on its store's mirror, each try of which waits on the clock.
 */
const outcomeOf = Effect.fnUntraced(function* (run: Fiber.Fiber<RunnerEnd, unknown>) {
  for (let step = 0; step < 50 && run.pollUnsafe() === undefined; step += 1) {
    yield* TestClock.adjust(RUNNER_CONTROL.ANSWER_MS);
  }

  return yield* Fiber.join(run);
});

/** Each message applied, in order. */
function messagesOf(events: readonly RunnerEvent[]) {
  return events.map(({ message: posted }) => posted);
}

/** The most a call's body carries at the service, past which it refuses the call, as `runner-transcripts-app.ts` does. */
const TRANSCRIPTS_MAX_BODY_BYTES = 4.5 * 1024 * 1024;

/** The service's transcript store as `fetch` reaches it: every append kept but the first `refused`, which it fails, and a load answered with `held`. */
function fakeTranscripts(held: readonly unknown[] = [], refused = 0) {
  const appended: { readonly key: unknown; readonly entries: readonly unknown[] }[] = [];
  let appends = 0;

  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    const body = String(init?.body);

    if (Buffer.byteLength(body) > TRANSCRIPTS_MAX_BODY_BYTES) {
      return new Response(null, { status: 413 });
    }

    const call = JSON.parse(body);

    if (call.call === RUNNER_TRANSCRIPTS.CALL.APPEND) {
      appends += 1;

      if (appends <= refused) return new Response(null, { status: 503 });
      appended.push({ key: call.key, entries: call.entries });
    }

    const answer =
      call.call === RUNNER_TRANSCRIPTS.CALL.LOAD_PAGE ? { entries: held, next: null } : {};

    return new Response(JSON.stringify(answer));
  });

  return appended;
}

it.effect(
  "makes the agent under the service's id on the launch's key, in its checkout on its model, and never posts the key",
  () =>
    Effect.gen(function* () {
      const service = fakeService();
      const { cursor, write, run } = yield* launch([{ messages: RECORDED_TURN }], service);

      yield* write(CONFIG);
      yield* write(message("Read the README.", LINE.FIRST));

      assert.equal(yield* Fiber.join(run), RUNNER_END.TURN_ENDED);
      const [made] = cursor.created;
      assert.equal(made?.agentId, SESSION);
      assert.equal(made?.apiKey, CURSOR_KEY);
      assert.deepEqual(made?.model, CONFIG.model);
      assert.equal(made?.local?.cwd, CONFIG.cwd);
      assert.deepEqual(made?.local?.settingSources, ["project"]);
      assert.ok(!service.bodies.join("").includes(CURSOR_KEY));
    }),
);

it.effect(
  "takes the bearer and every key out of the environment the agent's shell inherits, and hands it the image's tools",
  () =>
    Effect.gen(function* () {
      const env = { ...ENV, [RUNNER_ENV.OPENAI_API_KEY]: "openai-key-for-tests" };

      const { cursor, write, run } = yield* launch(
        [{ messages: RECORDED_TURN }],
        fakeService(),
        env,
      );

      yield* write(CONFIG);
      yield* write(message("Read the README.", LINE.FIRST));

      assert.equal(yield* Fiber.join(run), RUNNER_END.TURN_ENDED);
      assert.deepEqual(cursor.environment, {
        PATH: "/usr/bin",
        PLAYWRIGHT_BROWSERS_PATH: "0",
        NODE_PATH: "/usr/local/lib/node_modules",
      });
    }),
);

it.effect(
  "leads a new agent's first message with our instructions, and posts every message Cursor streams between ACCEPTED and END",
  () =>
    Effect.gen(function* () {
      const service = fakeService();
      const { cursor, write, run } = yield* launch([{ messages: RECORDED_TURN }], service);

      yield* write(CONFIG);
      yield* write(message("Read the README.", LINE.FIRST));

      assert.equal(yield* Fiber.join(run), RUNNER_END.TURN_ENDED);
      assert.deepEqual(
        cursor.sent.map(({ message: sent }) => sent.text),
        [
          "<coder_instructions>\nYou are a Vespin coding agent.\n</coder_instructions>\n\nRead the README.",
        ],
      );
      assert.deepEqual(messagesOf(service.applied), [
        {
          type: RUNNER_EVENT.ACCEPTED,
          uuid: LINE.FIRST,
          snapshot: fakeSnapshotOf(CONFIG.cwd, LINE.FIRST),
        },
        ...RECORDED_TURN,
        { type: RUNNER_EVENT.END, reason: RUNNER_END.TURN_ENDED },
      ]);
    }),
);

it.effect(
  "ends the launch failed where the service never takes the agent's store, so a turn the next launch cannot resume is never said kept",
  () =>
    Effect.gen(function* () {
      fakeTranscripts([], Number.POSITIVE_INFINITY);
      const service = fakeService();
      const { write, run } = yield* launch([{ messages: RECORDED_TURN }], service);
      yield* write({ ...CONFIG, transcriptsUrl: TRANSCRIPTS_URL });
      yield* write(message("Read the README.", LINE.FIRST));

      assert.equal(yield* outcomeOf(run), RUNNER_END.FAILED);
      assert.deepEqual(messagesOf(service.applied).at(-1), {
        type: RUNNER_EVENT.END,
        reason: RUNNER_END.FAILED,
        detail: "the agent's Cursor store could not be kept at the service",
      });
    }),
);
