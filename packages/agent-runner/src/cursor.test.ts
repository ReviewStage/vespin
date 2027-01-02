import assert from "node:assert/strict";
import type { SDKMessage } from "@cursor/sdk";
import { it } from "@effect/vitest";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { type Cause, Deferred, Effect, Exit, Fiber, Layer, Match, Queue, Stream } from "effect";
import { TestClock } from "effect/testing";
import { afterEach, vi } from "vitest";
import {
  CURSOR_KEY_REFUSED,
  type CursorConfig,
  INPUT_LINE,
  type InputLine,
  PERMISSION_MODE,
  RUNNER_CONTROL,
  RUNNER_END,
  RUNNER_ENV,
  RUNNER_EVENT,
  RUNNER_FAILURE,
  RUNNER_HARNESS,
  RUNNER_PLACE,
  RUNNER_TRANSCRIPTS,
  type RunnerEnd,
  type RunnerEvent,
  type RunnerFailure,
} from "./protocol.js";
import { runAgent } from "./runner.js";
import { fakeAppServer } from "./testing/fake-app-server.js";
import { fakeCheckoutSnapshots } from "./testing/fake-checkout-snapshots.js";
import { fakeClaudeCode } from "./testing/fake-claude-code.js";
import {
  type FakeRun,
  fakeCursor,
  recordedCursorSession,
  sentToCursor,
} from "./testing/fake-cursor.js";
import { fakeProbe } from "./testing/fake-probe.js";
import {
  type Answer,
  canonicalToolsOf,
  makeFakeService,
  nativeEvents,
} from "./testing/fake-service.js";

afterEach(() => {
  vi.restoreAllMocks();
});

const BEARER = "runner-bearer-for-tests";

const CURSOR_KEY = "cursor-api-key-for-tests";
const EVENTS_URL = "https://app.test/runner/events";
const MCP_URL = "https://app.test/runner/mcp";
const TRANSCRIPTS_URL = "https://app.test/api/agents/runner-transcripts";
const FIRST_SEQUENCE = 21;
const SESSION = "cursor-6f1d2a10-2c1d-4c7a-9a55-5e3b7b0f5f3e";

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
  mcpToolTimeoutSeconds: 800,
};

const LINE = {
  FIRST: "10000000-0000-4000-8000-000000000001",
  SECOND: "10000000-0000-4000-8000-000000000002",
  THIRD: "10000000-0000-4000-8000-000000000005",
} as const;

function message(text: string, uuid: string): InputLine {
  return { type: INPUT_LINE.MESSAGE, uuid, content: [{ type: "text", text }] };
}

const IDS = { agent_id: SESSION, run_id: "run-1" } as const;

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

function fakeService(watchFor?: string, answers?: readonly Answer[]) {
  return makeFakeService({ url: EVENTS_URL, firstSequence: FIRST_SEQUENCE, watchFor, answers });
}

function fakeMcpRoute(silent: boolean) {
  const calls: {
    readonly authorization: string | null;
    readonly body: { readonly method: string; readonly params?: unknown };
  }[] = [];

  const called = Deferred.makeUnsafe<void>();

  const respond = async (_url: string, init: RequestInit) => {
    if (init.method !== "POST") return new Response(null, { status: 405 });
    const body = JSON.parse(String(init.body));
    calls.push({ authorization: new Headers(init.headers).get("authorization"), body });

    if (body.id === undefined) return new Response(null, { status: 202 });

    if (body.method === "tools/call") Deferred.doneUnsafe(called, Exit.void);

    if (silent && body.method === "tools/call") return new Promise<Response>(() => {});

    const result = Match.value(body.method).pipe(
      Match.when("initialize", () => ({
        protocolVersion: body.params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: "team", version: "1" },
      })),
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

    return Response.json({ jsonrpc: "2.0", id: body.id, result });
  };

  return { calls, called: Deferred.await(called), respond };
}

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
    const writeText = (text: string) => Queue.offer(stdin, text);
    const write = (line: CursorConfig | InputLine) => writeText(JSON.stringify(line));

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
      writeText,
      run,
    };
  });
}

const outcomeOf = Effect.fnUntraced(function* (run: Fiber.Fiber<RunnerEnd, unknown>) {
  for (let step = 0; step < 50 && run.pollUnsafe() === undefined; step += 1) {
    yield* TestClock.adjust(RUNNER_CONTROL.ANSWER_MS);
  }

  return yield* Fiber.join(run);
});

function messagesOf(events: readonly RunnerEvent[]) {
  return events.map(({ message: posted }) => posted);
}

const TRANSCRIPTS_MAX_BODY_BYTES = 4_500_000;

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

const RECORDED_SESSION = "agent-00000000-0000-4000-8000-000000000001";

const RECORDED_AGENT = {
  type: "agent",
  agent: {
    agentId: RECORDED_SESSION,
    cwd: "/workspace/repository",
    status: "idle",
    createdAt: 0,
    updatedAt: 0,
  },
};

it.effect.each([
  {
    recorded: "fresh",
    said: "What is the readme titled?",
    uuid: "00000000-0000-4000-8000-000000000002",
    permissionMode: PERMISSION_MODE.AUTO,
    held: [],
  },
  {
    recorded: "resumed",
    said: "What was its heading?",
    uuid: "00000000-0000-4000-8000-000000000004",
    permissionMode: PERMISSION_MODE.FULL_ACCESS,
    held: [RECORDED_AGENT],
  },
])(
  "sends the SDK what a recorded Cursor session sent it, and posts that session's events as they were recorded: $recorded",
  ({ recorded, said, uuid, permissionMode, held }) =>
    Effect.gen(function* () {
      fakeTranscripts(held);
      const { script, sent, posted } = recordedCursorSession(recorded);
      const service = fakeService(RUNNER_EVENT.IDLE);
      const { cursor, write, run } = yield* launch([script], service);
      const { agentId: _unsnapshotted, ...config } = CONFIG;

      yield* write({
        ...config,
        cwd: "/workspace/repository",
        session: RECORDED_SESSION,
        model: { id: "grok-4.7", params: [{ id: "reasoning_effort", value: "low" }] },
        transcriptsUrl: TRANSCRIPTS_URL,
        permissionMode,
        warm: true,
      });
      yield* write(message(said, uuid));
      yield* service.seen;
      yield* write({ type: INPUT_LINE.RETIRE });

      assert.equal(yield* Fiber.join(run), RUNNER_END.IDLED);
      assert.deepEqual(sentToCursor(cursor), sent);
      assert.deepEqual(
        nativeEvents(service.applied),
        posted.map((event, index) => ({ sequence: FIRST_SEQUENCE + index, message: event })),
      );
      assert.deepEqual(
        canonicalToolsOf(service.applied),
        recorded === "fresh" ? ["read_file running", "read_file answered"] : [],
      );
    }),
);

it.effect.each([
  { place: "in a sandbox", env: ENV },
  {
    place: "on a host signed out of Cursor",
    env: { ...ENV, [RUNNER_ENV.PLACE]: RUNNER_PLACE.HOST },
  },
  {
    place: "with GROK_BUILD_API_KEY also set",
    env: { ...ENV, [RUNNER_ENV.GROK_BUILD_API_KEY]: "grok-workspace-key" },
  },
])(
  "makes the agent under the service's id on the launch's key, in its checkout on its model, and never posts the key: $place",
  ({ env }) =>
    Effect.gen(function* () {
      const service = fakeService();

      const { cursor, write, run } = yield* launch([{ messages: RECORDED_TURN }], service, env, {
        signedIn: false,
      });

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
      const env = {
        ...ENV,
        [RUNNER_ENV.OPENAI_API_KEY]: "openai-key-for-tests",
        [RUNNER_ENV.GROK_BUILD_API_KEY]: "grok-key-for-tests",
      };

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
        NODE_PATH: "/usr/local/lib/node_modules",
      });
    }),
);

const KEY_EXCHANGE_DENIED = `API key exchange failed with status 403: ${JSON.stringify({
  code: "permission_denied",
  message: "[permission_denied] Error",
  details: [
    {
      type: "aiserver.v1.ErrorDetails",
      debug: {
        error: "ERROR_NOT_HIGH_ENOUGH_PERMISSIONS",
        details: {
          title: "Access Denied",
          detail: "Only personal API keys can sign in to the Cursor CLI and SDK",
          isRetryable: false,
        },
      },
    },
  ],
})}`;

it.effect.each([
  {
    said: "marks a run Cursor refused the key for",
    run: { messages: [], status: "error", error: "Invalid API key", errorCode: "BAD_USER_API_KEY" },
    failure: RUNNER_FAILURE.REFUSED,
    detail: `${CURSOR_KEY_REFUSED} Invalid API key`,
  },
  {
    said: "marks a run whose wait rejects with an AuthenticationError of any code",
    run: {
      messages: [],
      waitRejects: { name: "AuthenticationError", code: "KEY_REVOKED", message: "Invalid API key" },
    },
    failure: RUNNER_FAILURE.REFUSED,
    detail: `${CURSOR_KEY_REFUSED} Invalid API key`,
  },
  {
    said: "marks a run whose wait rejects with permission_denied",
    run: {
      messages: [],
      waitRejects: {
        name: "UnknownAgentError",
        code: "permission_denied",
        message: "[permission_denied] [permission_denied] Error",
      },
    },
    failure: RUNNER_FAILURE.REFUSED,
    detail: `${CURSOR_KEY_REFUSED} [permission_denied] [permission_denied] Error`,
  },
  {
    said: "marks a run whose key exchange is denied permission, which the SDK codes unknown",
    run: {
      messages: [],
      waitRejects: {
        name: "UnknownAgentError",
        code: "unknown",
        message: KEY_EXCHANGE_DENIED,
      },
    },
    failure: RUNNER_FAILURE.REFUSED,
    detail: `${CURSOR_KEY_REFUSED} ${KEY_EXCHANGE_DENIED}`,
  },
  {
    said: "leaves a run whose key exchange a proxy forbids unmarked",
    run: {
      messages: [],
      waitRejects: {
        name: "UnknownAgentError",
        code: "unknown",
        message: "API key exchange failed with status 403: Forbidden",
      },
    },
    failure: RUNNER_FAILURE.CRASHED,
    detail: "API key exchange failed with status 403: Forbidden",
  },
  {
    said: "leaves any other failed run unmarked",
    run: { messages: [], status: "error", error: "Invalid API key", errorCode: "BAD_MODEL_NAME" },
    failure: RUNNER_FAILURE.CRASHED,
    detail: "Invalid API key",
  },
  {
    said: "refuses, unmarked, a run Cursor's free plan excludes",
    run: {
      messages: [],
      waitRejects: {
        name: "UnknownAgentError",
        code: "plan_required",
        message: "[plan_required] Please upgrade to Pro.",
      },
    },
    failure: RUNNER_FAILURE.REFUSED,
    detail: "[plan_required] Please upgrade to Pro.",
  },
  {
    said: "names the plan code of a run whose message leaves it out",
    run: {
      messages: [],
      status: "error",
      error: "Please upgrade to Pro.",
      errorCode: "plan_required",
    },
    failure: RUNNER_FAILURE.REFUSED,
    detail: "[plan_required] Please upgrade to Pro.",
  },
  {
    said: "refuses, unmarked, a run Cursor cannot be configured for",
    run: {
      messages: [],
      waitRejects: { name: "ConfigurationError", code: "bad_request", message: "No such model" },
    },
    failure: RUNNER_FAILURE.REFUSED,
    detail: "No such model",
  },
] satisfies readonly { said: string; run: FakeRun; failure: RunnerFailure; detail: string }[])(
  "$said in the failed launch's end",
  ({ run: script, failure, detail }) =>
    Effect.gen(function* () {
      const service = fakeService();

      const { write, run } = yield* launch([script], service);

      yield* write(CONFIG);
      yield* write(message("Read the README.", LINE.FIRST));

      assert.equal(yield* outcomeOf(run), RUNNER_END.FAILED);
      assert.deepEqual(messagesOf(service.applied).at(-1), {
        type: RUNNER_EVENT.END,
        reason: RUNNER_END.FAILED,
        failure,
        detail,
      });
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
        failure: RUNNER_FAILURE.CRASHED,
        detail: "the agent's Grok Build store could not be kept at the service",
      });
    }),
);

function pictured(text: string, uuid: string): InputLine {
  const source = { type: "base64", media_type: "image/png", data: `${text}-png` } as const;

  return {
    type: INPUT_LINE.MESSAGE,
    uuid,
    content: [
      { type: "text", text },
      { type: "image", source },
    ],
  };
}

function acceptedOf(events: readonly RunnerEvent[]) {
  return messagesOf(events).flatMap((posted) =>
    "type" in posted && posted.type === RUNNER_EVENT.ACCEPTED ? [posted.uuid] : [],
  );
}

const HELD_RUN: FakeRun = { messages: RECORDED_TURN, held: true };

it.effect("holds two pictured lines sent mid-turn, and sends both in order once it ends", () =>
  Effect.gen(function* () {
    const service = fakeService(LINE.THIRD);
    const { cursor, until, release, write, run } = yield* launch([HELD_RUN, HELD_RUN], service);

    yield* write(CONFIG);
    yield* write(message("Read the README.", LINE.FIRST));
    yield* until(({ sent }) => sent.length === 1);
    yield* write(pictured("one", LINE.SECOND));
    yield* write(pictured("two", LINE.THIRD));

    for (let step = 0; step < 50; step += 1) yield* Effect.yieldNow;
    assert.equal(cursor.sent.length, 1, "the lines wait on the turn");
    release();
    yield* until(({ sent }) => sent.length === 2);
    release();

    assert.equal(yield* Fiber.join(run), RUNNER_END.TURN_ENDED);
    assert.deepEqual(cursor.steers, []);
    assert.deepEqual(cursor.sent[1]?.message, {
      text: "one\n\ntwo",
      images: [
        { data: "one-png", mimeType: "image/png" },
        { data: "two-png", mimeType: "image/png" },
      ],
    });
    assert.deepEqual(acceptedOf(service.applied), [LINE.FIRST, LINE.SECOND, LINE.THIRD]);
  }),
);

it.effect("steers the running turn with a line of text, and accepts it once", () =>
  Effect.gen(function* () {
    const service = fakeService(LINE.SECOND);
    const { cursor, until, release, write, run } = yield* launch([HELD_RUN], service);

    yield* write(CONFIG);
    yield* write(message("Read the README.", LINE.FIRST));
    yield* until(({ sent }) => sent.length === 1);
    yield* write(message("Only its title.", LINE.SECOND));
    yield* until(({ steers }) => steers.length === 1);
    release();

    assert.equal(yield* Fiber.join(run), RUNNER_END.TURN_ENDED);
    assert.deepEqual(cursor.steers, ["Only its title."]);
    assert.equal(cursor.sent.length, 1);
    assert.deepEqual(acceptedOf(service.applied), [LINE.FIRST, LINE.SECOND]);
  }),
);

it.effect("skips a line it cannot read and a stop for another launch, and takes its own stop", () =>
  Effect.gen(function* () {
    const service = fakeService();
    const { until, write, writeText, run } = yield* launch([HELD_RUN], service);

    yield* write(CONFIG);
    yield* write(message("Read the README.", LINE.FIRST));
    yield* until(({ sent }) => sent.length === 1);
    yield* writeText("not a line");
    yield* write({ type: INPUT_LINE.STOP, launch: FIRST_SEQUENCE + 1 });

    for (let step = 0; step < 50; step += 1) yield* Effect.yieldNow;
    assert.equal(run.pollUnsafe(), undefined);
    yield* write({ type: INPUT_LINE.STOP, launch: FIRST_SEQUENCE });

    assert.equal(yield* Fiber.join(run), RUNNER_END.STOPPED);
    assert.deepEqual(messagesOf(service.applied).at(-1), {
      type: RUNNER_EVENT.END,
      reason: RUNNER_END.STOPPED,
    });
  }),
);

it.effect("summarizes once the turn a compact line came in ends", () =>
  Effect.gen(function* () {
    const service = fakeService(RUNNER_EVENT.IDLE);
    const { cursor, until, release, write, run } = yield* launch([HELD_RUN], service);

    yield* write({ ...CONFIG, warm: true });
    yield* write(message("Read the README.", LINE.FIRST));
    yield* until(({ sent }) => sent.length === 1);
    yield* write({ type: INPUT_LINE.MESSAGE, uuid: LINE.SECOND, content: [], compact: true });

    for (let step = 0; step < 50; step += 1) yield* Effect.yieldNow;
    assert.deepEqual(cursor.summaries, [], "the summary waits on the turn");
    release();
    yield* service.seen;
    yield* write({ type: INPUT_LINE.RETIRE });

    assert.equal(yield* Fiber.join(run), RUNNER_END.IDLED);
    assert.equal(cursor.summaries.length, 1);
    assert.deepEqual(acceptedOf(service.applied), [LINE.FIRST, LINE.SECOND]);
  }),
);

it.effect("sends on the model a model line selects, and keeps it past one selecting none", () =>
  Effect.gen(function* () {
    const { cursor, write, run } = yield* launch([{ messages: RECORDED_TURN }], fakeService());
    const selection = { id: "grok-4.7", params: [{ id: "reasoning_effort", value: "low" }] };

    yield* write(CONFIG);
    yield* write({ type: INPUT_LINE.MODEL, selection });
    yield* write({ type: INPUT_LINE.MODEL, model: "unselected" });
    yield* write(message("Read the README.", LINE.FIRST));

    assert.equal(yield* Fiber.join(run), RUNNER_END.TURN_ENDED);
    assert.deepEqual(cursor.sent[0]?.options.model, selection);
  }),
);
