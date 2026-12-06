import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { it } from "@effect/vitest";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { type Cause, Effect, Fiber, Layer, Queue, type Schema, Stream } from "effect";
import { TestClock } from "effect/testing";
import { afterEach, vi } from "vitest";
import { agyPath } from "./agy-install.js";
import { AGY_MCP_RELAY_ARG, AGY_RELAY_BEARER } from "./agy-mcp.js";
import {
  GEMINI_EVENT,
  GEMINI_PLAN_SIGNED_OUT_DETAIL,
  GEMINI_SESSION_UPDATE,
  GEMINI_TOOLS_MISSING_DETAIL,
  GEMINI_UPDATE,
  type GeminiConfig,
  INPUT_LINE,
  type InputLine,
  PERMISSION_MODE,
  RUNNER_END,
  RUNNER_ENV,
  RUNNER_EVENT,
  RUNNER_HARNESS,
  type RunnerEvent,
} from "./protocol.js";
import { runAgent } from "./runner.js";
import { FAKE_SESSION, type FakeAgyScript, fakeAgy, receivedParams } from "./testing/fake-agy.js";
import { fakeCheckoutSnapshots, fakeSnapshotOf } from "./testing/fake-checkout-snapshots.js";
import { fakeClaudeCode } from "./testing/fake-claude-code.js";
import { fakeProbe } from "./testing/fake-probe.js";
import { makeFakeService } from "./testing/fake-service.js";
import { RUNNER_SPAN } from "./trace.js";

const BEARER = "runner-bearer-for-tests";

const GEMINI_KEY = "gemini-api-key-for-tests";
const EVENTS_URL = "https://app.test/runner/events";
const MCP_URL = "https://app.test/runner/mcp";
const FIRST_SEQUENCE = 31;
const INSTRUCTIONS = "You are a Vespin coding agent.";

const homes: string[] = [];

afterEach(() => {
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
  vi.restoreAllMocks();
});

function sandboxEnv() {
  const home = mkdtempSync(join(tmpdir(), "gemini-home-"));
  homes.push(home);

  return {
    [RUNNER_ENV.BEARER]: BEARER,
    [RUNNER_ENV.GEMINI_API_KEY]: GEMINI_KEY,
    [RUNNER_ENV.OPENAI_API_KEY]: "openai-key-for-tests",
    HOME: home,
    PATH: "/usr/bin",
  };
}

const CONFIG: GeminiConfig = {
  harness: RUNNER_HARNESS.GEMINI,
  cwd: "/vercel/sandbox/repository",
  agentId: "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10",
  model: "gemini-4-neon",
  effort: "high",
  instructions: INSTRUCTIONS,
  firstSequence: FIRST_SEQUENCE,
  eventsUrl: EVENTS_URL,
  mcpUrl: MCP_URL,
  mcpToolTimeoutSeconds: 800,
  toolLists: { team: { names: ["chat_send", "read_slack"], readOnly: [] } },
};

const LINE = {
  FIRST: "10000000-0000-4000-8000-000000000001",
  SECOND: "10000000-0000-4000-8000-000000000002",
  THIRD: "10000000-0000-4000-8000-000000000003",
} as const;

function message(text: string, uuid: string): InputLine {
  return { type: INPUT_LINE.MESSAGE, uuid, content: [{ type: "text", text }] };
}

const RUN_COMMAND = {
  toolCallId: "5beca05f-0000-4000-8000-000000000001",
  name: "run_command",
  kind: "execute",
  status: "pending",
  title: "pnpm test",
  rawInput: { CommandLine: "pnpm test", WaitMsBeforeAsync: 2000, toolSummary: "run tests" },
};

const RECORDED_TURN: readonly Schema.Json[] = [
  { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Run the tests." } },
  { sessionUpdate: "tool_call", ...RUN_COMMAND, status: "in_progress" },
  { sessionUpdate: "tool_call_update", toolCallId: RUN_COMMAND.toolCallId, status: "completed" },
  { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "All green." } },
];

const LISTED_TOOLS = [
  { name: "chat_send", inputSchema: { type: "object" } },
  { name: "read_slack", inputSchema: { type: "object" } },
];

function fakeService(watchFor?: string, tools: readonly unknown[] = LISTED_TOOLS) {
  const service = makeFakeService({
    url: EVENTS_URL,
    firstSequence: FIRST_SEQUENCE,
    watchFor,
    mcp: { url: MCP_URL, tools },
  });

  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) =>
    service.respond(String(input), init ?? {}),
  );

  return service;
}

function launch(
  scripts: readonly FakeAgyScript[],
  service: ReturnType<typeof fakeService>,
  env: Record<string, string> = sandboxEnv(),
  install: { readonly stalls?: boolean } = {},
) {
  return Effect.gen(function* () {
    const agy = fakeAgy(scripts, install);
    const cli = yield* fakeClaudeCode([]);
    const stdin = yield* Queue.unbounded<string, Cause.Done>();
    const write = (line: GeminiConfig | InputLine) => Queue.offer(stdin, JSON.stringify(line));

    const run = yield* runAgent({ lines: Stream.fromQueue(stdin), env }).pipe(
      Effect.scoped,
      Effect.provide(
        Layer.mergeAll(
          agy.layer,
          cli.layer,
          fakeHttpClientLayer(service.respond),
          fakeProbe().layer,
          fakeCheckoutSnapshots().layer,
        ),
      ),
      Effect.forkScoped,
    );

    return { agy, write, close: Queue.end(stdin), run, env };
  });
}

function messagesOf(events: readonly RunnerEvent[]) {
  return events.map(({ message: posted }) => posted);
}

function promptWords(prompts: readonly Schema.Json[]): string[] {
  return prompts.map((params) => JSON.stringify(params));
}

it.effect(
  "runs a multi-turn conversation on the key alone: agy installed and spawned without the bearer or another key, the agent's model and thinking level set through agy's config options, instructions leading the first prompt only, every update and each prompt's usage posted, and the key never posted",
  () =>
    Effect.gen(function* () {
      const service = fakeService(RUNNER_EVENT.IDLE);

      const { agy, write, run, env } = yield* launch(
        [{ prompts: [{ updates: RECORDED_TURN }, { updates: RECORDED_TURN }] }],
        service,
      );

      yield* write({ ...CONFIG, warm: true });
      yield* write(message("Run the tests.", LINE.FIRST));
      yield* write(message("Again.", LINE.SECOND));
      yield* service.seen;
      assert.match(
        readFileSync(agy.spawned[0]?.env.BASH_ENV ?? "", "utf8"),
        /^unset GEMINI_API_KEY VESPIN_AGY_MCP_BEARER BASH_ENV$/m,
      );
      yield* write({ type: INPUT_LINE.RETIRE });

      assert.equal(yield* Fiber.join(run), RUNNER_END.IDLED);
      const [process] = agy.spawned;
      assert.ok(!existsSync(process?.env.BASH_ENV ?? ""), "the launch removes its file as it ends");
      assert.equal(agy.installs[0]?.slice(0, 3).join(" "), "-n sh -c");
      assert.equal(process?.program, agyPath());
      assert.deepEqual(process?.args, [
        "acp",
        "--disable-telemetry",
        "--log-file",
        join(env.HOME ?? "", ".gemini/antigravity-cli/vespin-acp.log"),
      ]);
      assert.equal(process?.cwd, CONFIG.cwd);
      assert.equal(process?.env[RUNNER_ENV.GEMINI_API_KEY], GEMINI_KEY);
      assert.equal(process?.env[RUNNER_ENV.BEARER], undefined);
      assert.equal(process?.env[RUNNER_ENV.OPENAI_API_KEY], undefined);
      assert.equal(process?.env.AGY_CLI_DISABLE_AUTO_UPDATE, "true");

      const settings = JSON.parse(
        readFileSync(join(env.HOME ?? "", ".gemini/antigravity-cli/settings.json"), "utf8"),
      );

      assert.equal(settings.modelProvider, "gemini");
      assert.deepEqual(receivedParams(process, "session/new"), [
        { cwd: CONFIG.cwd, mcpServers: [] },
      ]);

      const mcpConfig = readFileSync(
        join(env.HOME ?? "", ".gemini/config/mcp_config.json"),
        "utf8",
      );

      assert.deepEqual(JSON.parse(mcpConfig).mcpServers.team, {
        command: globalThis.process.execPath,
        args: [globalThis.process.argv[1], AGY_MCP_RELAY_ARG, MCP_URL, "team", "800"],
        timeoutSeconds: 800,
        tools: { chat_send: { eager: true } },
      });
      assert.ok(!mcpConfig.includes(BEARER));
      assert.equal(process?.env[AGY_RELAY_BEARER], BEARER);
      assert.deepEqual(receivedParams(process, "session/set_config_option"), [
        { sessionId: FAKE_SESSION, configId: "model", value: "gemini-4-neon" },
        { sessionId: FAKE_SESSION, configId: "thought_level", value: "high" },
      ]);
      assert.deepEqual(receivedParams(process, "session/set_model"), []);
      const prompts = promptWords(receivedParams(process, "session/prompt"));
      assert.equal(prompts.length, 2);
      assert.ok(prompts[0]?.includes(INSTRUCTIONS) && prompts[0].includes("Run the tests."));
      assert.ok(!prompts[1]?.includes(INSTRUCTIONS) && prompts[1]?.includes("Again."));
      const posted = messagesOf(service.applied);
      assert.deepEqual(posted[0], {
        type: GEMINI_EVENT.SESSION,
        sessionId: FAKE_SESSION,
        made: true,
        modelId: "gemini-4-neon-high",
      });
      assert.deepEqual(posted[1], {
        type: RUNNER_EVENT.ACCEPTED,
        uuid: LINE.FIRST,
        snapshot: fakeSnapshotOf(CONFIG.cwd, LINE.FIRST),
      });

      const updates = RECORDED_TURN.map((update) => ({
        jsonrpc: "2.0",
        method: GEMINI_SESSION_UPDATE,
        params: { sessionId: FAKE_SESSION, update },
      }));

      const answered = {
        type: GEMINI_EVENT.PROMPT_ENDED,
        sessionId: FAKE_SESSION,
        stopReason: "end_turn",
        usage: {
          inputTokens: 234,
          outputTokens: 63,
          cachedReadTokens: 1000,
          cachedWriteTokens: 0,
          thoughtTokens: 7,
          totalTokens: 1297,
        },
      };

      assert.deepEqual(posted.slice(2), [
        ...updates,
        answered,
        { type: RUNNER_EVENT.ACCEPTED, uuid: LINE.SECOND },
        ...updates,
        answered,
        { type: RUNNER_EVENT.IDLE },
        { type: RUNNER_EVENT.END, reason: RUNNER_END.IDLED },
      ]);
      assert.ok(!service.bodies.join("").includes(GEMINI_KEY));
    }),
);

it.effect(
  "runs on the plan's sign-in, withholding a key its environment holds, its settings naming no provider and its token kept as a file, and ends asking for a new sign-in where agy reads none it can use, at its open or at a prompt",
  () =>
    Effect.gen(function* () {
      const planEnv = sandboxEnv();
      const folder = join(planEnv.HOME, ".gemini/antigravity-cli");
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, "settings.json"), '{"modelProvider":"gemini","theme":"kept"}');

      const ran = yield* launch([{ prompts: [{}] }], fakeService(), planEnv);
      yield* ran.write({ ...CONFIG, plan: true });
      yield* ran.write(message("Go on.", LINE.FIRST));

      assert.equal(yield* Fiber.join(ran.run), RUNNER_END.TURN_ENDED);
      const process = ran.agy.spawned[0];
      assert.equal(process?.env[RUNNER_ENV.GEMINI_API_KEY], undefined);
      assert.equal(process?.env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE, "true");

      assert.deepEqual(JSON.parse(readFileSync(join(folder, "settings.json"), "utf8")), {
        theme: "kept",
      });

      const refusedOn = (script: FakeAgyScript) =>
        Effect.gen(function* () {
          const service = fakeService();
          const refused = yield* launch([script], service, planEnv);
          yield* refused.write({ ...CONFIG, plan: true });
          yield* refused.write(message("Go on.", LINE.FIRST));

          return [yield* Fiber.join(refused.run), messagesOf(service.applied).at(-1)];
        });

      const signedOut = [
        RUNNER_END.FAILED,
        {
          type: RUNNER_EVENT.END,
          reason: RUNNER_END.FAILED,
          detail: GEMINI_PLAN_SIGNED_OUT_DETAIL,
        },
      ];

      assert.deepEqual(yield* refusedOn({ signedOut: true, prompts: [] }), signedOut);
      assert.deepEqual(yield* refusedOn({ prompts: [{ signedOut: true }] }), signedOut);
    }),
);

it.effect(
  "in Full access, allows a request as ACP may send it: null fields and only the always kinds offered",
  () =>
    Effect.gen(function* () {
      const nullFields = {
        toolCallId: "5beca05f-0000-4000-8000-000000000002",
        kind: "edit",
        title: null,
        locations: null,
        rawInput: null,
      };

      const { agy, write, run } = yield* launch(
        [
          {
            prompts: [
              {
                permissions: [
                  {
                    toolCall: nullFields,
                    options: [
                      { optionId: "always-allow", name: "Always allow", kind: "allow_always" },
                      { optionId: "always-reject", name: "Always reject", kind: "reject_always" },
                    ],
                  },
                ],
              },
            ],
          },
        ],
        fakeService(),
      );

      yield* write({ ...CONFIG, permissionMode: PERMISSION_MODE.FULL_ACCESS });
      yield* write(message("Edit the file.", LINE.FIRST));

      assert.equal(yield* Fiber.join(run), RUNNER_END.TURN_ENDED);
      const answers = (agy.spawned[0]?.received ?? []).filter((each) => each.method === undefined);
      assert.deepEqual(
        answers.map((each) => each.result),
        [{ outcome: { outcome: "selected", optionId: "always-allow" } }],
      );
    }),
);

it.effect.each([
  {
    name: "fails the turn as it starts, saying why and prompting nothing, where our server lists none of the tools an agent answers with",
    tools: [{ name: "read_slack", inputSchema: { type: "object" } }],
    lists: true,
    spawned: 0,
  },
  {
    name: "fails the turn as it starts, saying why and prompting nothing, where agy has not listed our server's tools within the wait",
    tools: LISTED_TOOLS,
    lists: false,
    spawned: 1,
  },
])("$name", ({ tools, lists, spawned }) =>
  Effect.gen(function* () {
    const service = fakeService(undefined, tools);
    const { agy, write, run } = yield* launch([{ lists, prompts: [] }], service);

    yield* write({
      ...CONFIG,
      toolLists: { team: { names: tools.map((tool) => tool.name), readOnly: [] } },
    });
    yield* write(message("Still there?", LINE.FIRST));

    for (let second = 0; second < 30 && run.pollUnsafe() === undefined; second += 1) {
      yield* Effect.promise(() => new Promise((done) => setImmediate(done)));
      yield* TestClock.adjust("1 second");
    }

    const prompted = agy.spawned.flatMap((process) => receivedParams(process, "session/prompt"));

    assert.deepEqual(
      [yield* Fiber.join(run), messagesOf(service.applied).at(-1), prompted, agy.spawned.length],
      [
        RUNNER_END.FAILED,
        { type: RUNNER_EVENT.END, reason: RUNNER_END.FAILED, detail: GEMINI_TOOLS_MISSING_DETAIL },
        [],
        spawned,
      ],
    );
  }),
);

const NETWORK_ISSUE = "⚠ There was a network issue connecting to the server, please try again.";

const QUOTA_REFUSAL =
  "⚠ agent executor error: generating and executing: Error 429, Message: You exceeded your current quota, please check your plan and billing details., Status: RESOURCE_EXHAUSTED";

it.effect.each([
  {
    name: "fails a turn whose only words are agy's own executor error, a Gemini quota refusal, naming it",
    said: `\n${QUOTA_REFUSAL}\n`,
    end: { type: RUNNER_EVENT.END, reason: RUNNER_END.FAILED, detail: QUOTA_REFUSAL },
  },
  {
    name: "fails a turn whose only words are any other error agy writes in the agent's place, naming it",
    said: `\n${NETWORK_ISSUE}\n`,
    end: { type: RUNNER_EVENT.END, reason: RUNNER_END.FAILED, detail: NETWORK_ISSUE },
  },
  {
    name: "ends a turn whose reply only quotes such an error as answered",
    said: `That key hit its quota:\n\n\`\`\`\n${QUOTA_REFUSAL}\n\`\`\`\n\nTurn on billing for it.`,
    end: { type: RUNNER_EVENT.END, reason: RUNNER_END.TURN_ENDED },
  },
])("$name", ({ said, end }) =>
  Effect.gen(function* () {
    const service = fakeService();

    const { write, run } = yield* launch(
      [
        {
          prompts: [
            {
              updates: [
                { sessionUpdate: "agent_message_chunk", content: { type: "text", text: said } },
              ],
            },
          ],
        },
      ],
      service,
    );

    yield* write(CONFIG);
    yield* write(message("Still there?", LINE.FIRST));

    assert.deepEqual(
      [yield* Fiber.join(run), messagesOf(service.applied).at(-1)],
      [end.reason, end],
    );
  }),
);

const TRACE_ID = "4f1d2c3b4a5968778695a4b3c2d1e0f1";

interface SentSpan {
  readonly name: string;
  readonly traceId: string;
  readonly end: number;
  readonly status: string;
}

function sentSpansOf(envelope: string): readonly SentSpan[] {
  return envelope
    .split("\n")
    .filter((line) => line.startsWith('{"version":2,"items":'))
    .flatMap((line) =>
      JSON.parse(line).items.map(
        (span: { name: string; trace_id: string; end_timestamp: number; status: string }) => ({
          name: span.name,
          traceId: span.trace_id,
          end: span.end_timestamp,
          status: span.status,
        }),
      ),
    );
}

const fakeSentry = Effect.acquireRelease(
  Effect.callback<{ readonly dsn: string; readonly spans: SentSpan[]; readonly server: Server }>(
    (resume) => {
      const spans: SentSpan[] = [];

      const server = createServer((request, response) => {
        const chunks: Buffer[] = [];
        request.on("data", (chunk: Buffer) => chunks.push(chunk));
        request.on("end", () => {
          const body = Buffer.concat(chunks);
          const bytes = request.headers["content-encoding"] === "gzip" ? gunzipSync(body) : body;
          spans.push(...sentSpansOf(bytes.toString("utf8")));
          response.end("{}");
        });
      });

      server.listen(0, "127.0.0.1", () => {
        // SAFETY: a server listening on a TCP port answers its address as one.
        const { port } = server.address() as AddressInfo;
        resume(Effect.succeed({ dsn: `http://public@127.0.0.1:${port}/1`, spans, server }));
      });
    },
  ),
  (sentry) => Effect.sync(() => sentry.server.close()),
);

function tracedConfig(dsn: string): GeminiConfig {
  return {
    ...CONFIG,
    trace: { dsn, environment: "test", sentryTrace: `${TRACE_ID}-1a2b3c4d5e6f7a8b-1` },
  };
}

function sentSpan(spans: readonly SentSpan[], name: string): SentSpan | undefined {
  return spans.find((span) => span.name === name && span.traceId === TRACE_ID);
}

it.effect(
  "times agy's first streamed chunk: the launch's first request and the prompt's own first-chunk span both end there, before the turn does",
  () =>
    Effect.gen(function* () {
      const sentry = yield* fakeSentry;
      const service = fakeService(GEMINI_UPDATE.AGENT_THOUGHT_CHUNK);

      const { write, run } = yield* launch(
        [{ prompts: [{ updates: [RECORDED_TURN[0] ?? {}], hang: true }] }],
        service,
      );

      yield* write(tracedConfig(sentry.dsn));
      yield* write(message("Still there?", LINE.FIRST));
      yield* service.seen;
      const stoppedAt = Date.now() / 1000;
      yield* write({ type: INPUT_LINE.STOP });
      yield* Fiber.join(run);

      const endOf = (name: string) => sentSpan(sentry.spans, name)?.end ?? Number.POSITIVE_INFINITY;

      assert.ok(endOf(RUNNER_SPAN.FIRST_REQUEST) <= stoppedAt);
      assert.ok(endOf(RUNNER_SPAN.FIRST_CHUNK) <= stoppedAt);
    }),
);

it.effect(
  "marks a prompt agy refuses before streaming as unanswered on the launch's first request and the prompt's first chunk",
  () =>
    Effect.gen(function* () {
      const sentry = yield* fakeSentry;
      const service = fakeService();

      const { write, run } = yield* launch(
        [{ prompts: [{ error: { code: -32603, message: "the model is unavailable" } }] }],
        service,
      );

      yield* write(tracedConfig(sentry.dsn));
      yield* write(message("Still there?", LINE.FIRST));
      yield* Fiber.join(run);

      assert.deepEqual(
        [
          sentSpan(sentry.spans, RUNNER_SPAN.FIRST_REQUEST)?.status,
          sentSpan(sentry.spans, RUNNER_SPAN.FIRST_CHUNK)?.status,
        ],
        ["error", "error"],
      );
    }),
);
