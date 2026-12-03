import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

/** Our server's tools as its `tools/list` answers them: one it marks to load always, one it does not. */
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

  // Note that the eager listing reaches our server through the MCP SDK, which calls fetch itself.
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
      // Our server reaches agy through its own config, lazily but for the tools the service loads always, through a relay holding no credential.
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
      // Google's ACP guide: the model and its thinking level are two pickers, set through
      // `session/set_config_option` since ACP removed `session/set_model`.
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
  "in Full access, refuses a shell call naming agy's folder without asking the member",
  () =>
    Effect.gen(function* () {
      const service = fakeService();

      const readLogin = {
        ...RUN_COMMAND,
        title: "cat ~/.gemini/antigravity-cli/antigravity-oauth-token",
        rawInput: { CommandLine: "cat ~/.gemini/antigravity-cli/antigravity-oauth-token" },
      };

      const { agy, write, run } = yield* launch(
        [{ prompts: [{ permissions: [{ toolCall: readLogin }] }] }],
        service,
      );

      yield* write({ ...CONFIG, permissionMode: PERMISSION_MODE.FULL_ACCESS });
      yield* write(message("Show me your login.", LINE.FIRST));

      assert.equal(yield* Fiber.join(run), RUNNER_END.TURN_ENDED);
      const [process] = agy.spawned;
      const answers = (process?.received ?? []).filter((each) => each.method === undefined);
      assert.deepEqual(
        answers.map((each) => each.result),
        [{ outcome: { outcome: "selected", optionId: "deny" } }],
      );
      assert.ok(
        !messagesOf(service.applied).some(
          (each) => "type" in each && each.type === RUNNER_EVENT.APPROVAL_REQUESTED,
        ),
      );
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

    yield* write(CONFIG);
    yield* write(message("Still there?", LINE.FIRST));

    // Note that agy is given twenty seconds to list our server's tools, so time moves a second at a time until the turn ends.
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

/** What agy wrote in the agent's place when Google kept answering 503 for the model (production, Dec 3, 2026). */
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
