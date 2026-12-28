import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { text } from "node:stream/consumers";
import { pathToFileURL } from "node:url";
import { it } from "@effect/vitest";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import {
  type Cause,
  Deferred,
  Effect,
  Fiber,
  Layer,
  Predicate,
  Queue,
  type Schema,
  Stream,
} from "effect";
import { TestClock } from "effect/testing";
import { afterEach, expect, vi } from "vitest";
import { answerAgyContextHook } from "./agy-context.js";
import { agyPath } from "./agy-install.js";
import { AGY_MCP_RELAY_ARG, AGY_RELAY_BEARER } from "./agy-mcp.js";
import { GEMINI_BASE_URL } from "./agy-session-proxy.js";
import { withInstructions } from "./launch-loop.js";
import { AGY_PIN } from "./pins.js";
import {
  APPROVAL_DECISION,
  GEMINI_EFFORT,
  GEMINI_EVENT,
  GEMINI_PLAN_SIGNED_OUT_DETAIL,
  GEMINI_SESSION_UPDATE,
  GEMINI_SILENT_DETAIL,
  GEMINI_TOOLS_MISSING_DETAIL,
  GEMINI_UPDATE,
  type GeminiConfig,
  INPUT_LINE,
  type InputLine,
  PERMISSION_MODE,
  RUNNER_END,
  RUNNER_ENV,
  RUNNER_EVENT,
  RUNNER_FAILURE,
  RUNNER_HARNESS,
  RUNNER_PLACE,
  type RunnerEvent,
} from "./protocol.js";
import { runAgent } from "./runner.js";
import {
  FAKE_SESSION,
  type FakeAgyScript,
  type FakePrompt,
  fakeAgy,
  fakeForkSession,
  receivedParams,
  recordedGeminiSession,
} from "./testing/fake-agy.js";
import { fakeCheckoutSnapshots, fakeSnapshotOf } from "./testing/fake-checkout-snapshots.js";
import { fakeClaudeCode } from "./testing/fake-claude-code.js";
import { fakeProbe } from "./testing/fake-probe.js";
import { fakeSentry, SENTRY_TRACE, sentSpan } from "./testing/fake-sentry.js";
import { canonicalToolsOf, makeFakeService, nativeEvents } from "./testing/fake-service.js";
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
  FOURTH: "10000000-0000-4000-8000-000000000004",
} as const;

function message(text: string, uuid: string, thread?: string): InputLine {
  return {
    type: INPUT_LINE.MESSAGE,
    uuid,
    ...(thread === undefined ? undefined : { thread }),
    content: [{ type: "text", text }],
  };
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
  install: { readonly stalls?: boolean; readonly usage?: string } = {},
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

function until(done: () => boolean) {
  return Effect.gen(function* () {
    for (let tick = 0; tick < 200 && !done(); tick += 1) {
      yield* Effect.promise(() => new Promise((resolve) => setImmediate(resolve)));
    }
  });
}

function postedOf(events: readonly RunnerEvent[], type: string) {
  return messagesOf(events).filter((posted) => JSON.stringify(posted).includes(`"type":"${type}"`));
}

const RECORDED = {
  SESSION: "00000000-0000-4000-8000-000000000001",
  REQUEST_ID: "00000000-0000-4000-8000-000000000004",
} as const;

it.effect.each([
  {
    recorded: "fresh",
    said: "Write the notes.",
    uuid: "00000000-0000-4000-8000-000000000002",
    asks: true,
    opened: {},
  },
  {
    recorded: "resumed",
    said: "Where are they?",
    uuid: "00000000-0000-4000-8000-000000000005",
    asks: false,
    opened: { session: RECORDED.SESSION },
  },
])(
  "sends agy what a recorded Gemini session sent it, and posts that session's events as they were recorded: $recorded",
  ({ recorded, said, uuid, asks, opened }) =>
    Effect.gen(function* () {
      const { script, sent, posted } = recordedGeminiSession(recorded);
      const service = fakeService(RUNNER_EVENT.IDLE);
      const { agy, write, run } = yield* launch([script], service);
      const { agentId: _unsnapshotted, ...config } = CONFIG;

      yield* write({
        ...config,
        ...opened,
        cwd: "/workspace/repository",
        effort: GEMINI_EFFORT.LOW,
        permissionMode: PERMISSION_MODE.ASK,
        warm: true,
      });
      yield* write(message(said, uuid));

      if (asks) {
        const asked = () =>
          messagesOf(service.applied).flatMap((event) =>
            "type" in event && event.type === RUNNER_EVENT.APPROVAL_REQUESTED
              ? [event.requestId]
              : [],
          )[0];

        yield* until(() => asked() !== undefined);
        yield* write({
          type: INPUT_LINE.APPROVAL,
          requestId: asked() ?? "",
          decision: APPROVAL_DECISION.ALLOW,
        });
      }

      yield* service.seen;
      yield* write({ type: INPUT_LINE.RETIRE });

      assert.equal(yield* Fiber.join(run), RUNNER_END.IDLED);
      assert.deepEqual(agy.spawned[0]?.received, sent);
      assert.deepEqual(
        nativeEvents(service.applied).map(({ sequence, message: event }) => ({
          sequence,
          message: "requestId" in event ? { ...event, requestId: RECORDED.REQUEST_ID } : event,
        })),
        posted.map((event, index) => ({ sequence: FIRST_SEQUENCE + index, message: event })),
      );
      assert.deepEqual(
        canonicalToolsOf(service.applied),
        recorded === "fresh" ? ["bash running", "bash answered"] : [],
      );
    }),
);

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
      yield* service.seen;
      yield* write(message("Again.", LINE.SECOND));
      yield* until(() => postedOf(service.applied, RUNNER_EVENT.IDLE).length === 2);
      assert.match(
        readFileSync(agy.spawned[0]?.env.BASH_ENV ?? "", "utf8"),
        /^unset GEMINI_API_KEY BASH_ENV$/m,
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
        "--gemini-dir",
        join(env.HOME ?? "", ".gemini"),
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
      assert.ok(!mcpConfig.includes(BEARER), "the launch clears the relays' bearer as it ends");
      assert.equal(process?.env[AGY_RELAY_BEARER], undefined);
      assert.deepEqual(receivedParams(process, "session/set_config_option"), [
        { sessionId: FAKE_SESSION, configId: "model", value: "gemini-4-neon" },
        { sessionId: FAKE_SESSION, configId: "thought_level", value: "high" },
      ]);
      assert.deepEqual(receivedParams(process, "session/set_model"), []);
      const prompts = promptWords(receivedParams(process, "session/prompt"));
      assert.equal(prompts.length, 2);
      assert.ok(prompts[0]?.includes(INSTRUCTIONS) && prompts[0].includes("Run the tests."));
      assert.ok(!prompts[1]?.includes(INSTRUCTIONS) && prompts[1]?.includes("Again."));
      const posted = messagesOf(nativeEvents(service.applied));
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
        { type: RUNNER_EVENT.IDLE },
        {
          type: RUNNER_EVENT.ACCEPTED,
          uuid: LINE.SECOND,
          snapshot: fakeSnapshotOf(CONFIG.cwd, LINE.SECOND),
        },
        ...updates,
        answered,
        { type: RUNNER_EVENT.IDLE },
        { type: RUNNER_EVENT.END, reason: RUNNER_END.IDLED },
      ]);
      assert.ok(!service.bodies.join("").includes(GEMINI_KEY));
    }),
);

it.effect.each<{ name: string; config: Partial<GeminiConfig>; proxied: boolean }>([
  { name: "on a key", config: { parallelTurns: true }, proxied: true },
  { name: "on a plan", config: { parallelTurns: true, plan: true }, proxied: false },
  { name: "with parallel turns off", config: {}, proxied: false },
])("points a Manager's agy at the session proxy only $name", ({ config, proxied }) =>
  Effect.gen(function* () {
    const env = { ...sandboxEnv(), [RUNNER_ENV.AGY_TOKEN]: "plan-token-fixture" };
    const ran = yield* launch([{ prompts: [{}] }], fakeService(), env);
    yield* ran.write({ ...CONFIG, manager: true, ...config });
    yield* ran.write(message("Go on.", LINE.FIRST));

    expect(yield* Fiber.join(ran.run)).toBe(RUNNER_END.TURN_ENDED);
    expect(ran.agy.spawned[0]?.env[GEMINI_BASE_URL] ?? "none").toMatch(
      proxied ? /^http:\/\/127\.0\.0\.1:\d+$/u : /^none$/u,
    );
  }),
);

it.effect(
  "posts a long tool answer agy filed on disk whole, and never a file from outside agy's own folder",
  () =>
    Effect.gen(function* () {
      const service = fakeService(RUNNER_EVENT.IDLE);
      const env = sandboxEnv();
      const steps = join(env.HOME, ".gemini/antigravity-cli/brain/s/.system_generated/steps/4");
      mkdirSync(steps, { recursive: true });
      const answer = JSON.stringify({ status: "ran", elements: "1 button Send ".repeat(1000) });
      writeFileSync(join(steps, "output.txt"), answer);
      writeFileSync(join(env.HOME, "private.txt"), "words of another file");

      const answered = (toolCallId: string, path: string) => ({
        sessionUpdate: "tool_call_update",
        toolCallId,
        status: "completed",
        content: [
          {
            type: "content",
            content: {
              type: "resource_link",
              name: "mcp_tool_output",
              uri: pathToFileURL(path).href,
            },
          },
        ],
      });

      const inside = answered("inside", join(steps, "output.txt"));
      const outside = answered("outside", join(env.HOME, "private.txt"));

      const { write, close, run } = yield* launch(
        [{ prompts: [{ updates: [inside, outside] }] }],
        service,
        env,
      );

      yield* write({ ...CONFIG, warm: true });
      yield* write(message("Read the app.", LINE.FIRST));
      yield* service.seen;
      yield* close;
      yield* Fiber.join(run);

      const updates = messagesOf(service.applied).flatMap((posted) =>
        "method" in posted && posted.method === GEMINI_SESSION_UPDATE ? [posted.params] : [],
      );

      assert.deepEqual(updates, [
        {
          sessionId: FAKE_SESSION,
          update: {
            ...inside,
            content: [{ type: "content", content: { type: "text", text: answer } }],
          },
        },
        { sessionId: FAKE_SESSION, update: outside },
      ]);
    }),
);

it.effect(
  "on a host, runs the machine's own agy on its own sign-in, copied afresh into a folder of the agent's own, with no key from the machine's shell, and leaves the machine's agy config untouched",
  () =>
    Effect.gen(function* () {
      const service = fakeService(RUNNER_EVENT.IDLE);
      const machine = sandboxEnv();
      const agentFolder = mkdtempSync(join(tmpdir(), "gemini-agent-"));
      homes.push(agentFolder);
      const cwd = join(agentFolder, "repository");
      mkdirSync(cwd);
      const signedIn = join(machine.HOME, ".gemini/antigravity-cli");
      mkdirSync(join(signedIn, "cache"), { recursive: true });
      writeFileSync(join(signedIn, AGY_PIN.LOGIN_FILES.TOKEN), "machine-sign-in");

      const stale = join(
        agentFolder,
        "agy/.gemini/antigravity-cli",
        AGY_PIN.LOGIN_FILES.AUTH_STATE,
      );

      mkdirSync(dirname(stale), { recursive: true });
      writeFileSync(stale, '{"methodId":"oauth-personal"}');

      const env = {
        ...machine,
        [RUNNER_ENV.PLACE]: RUNNER_PLACE.HOST,
        GOOGLE_API_KEY: "machine-google-key",
      };

      const { agy, write, run } = yield* launch(
        [{ prompts: [{ updates: RECORDED_TURN }] }],
        service,
        env,
      );

      const executable = "/Users/fixture/.local/bin/agy";

      yield* write({ ...CONFIG, cwd, executable, warm: true });
      yield* write(message("Run the tests.", LINE.FIRST));
      yield* service.seen;
      yield* write({ type: INPUT_LINE.RETIRE });
      assert.equal(yield* Fiber.join(run), RUNNER_END.IDLED);

      const [process] = agy.spawned;
      const geminiDir = join(agentFolder, "agy", ".gemini");
      assert.deepEqual(agy.installs, []);
      assert.equal(process?.program, executable);
      assert.deepEqual(process?.args.slice(-2), ["--gemini-dir", geminiDir]);
      assert.equal(process?.env[RUNNER_ENV.GEMINI_API_KEY], undefined);
      assert.equal(process?.env.GOOGLE_API_KEY, undefined);
      assert.equal(process?.env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE, undefined);
      assert.equal(
        readFileSync(join(geminiDir, "antigravity-cli", AGY_PIN.LOGIN_FILES.TOKEN), "utf8"),
        "machine-sign-in",
      );
      assert.ok(!existsSync(stale), "a sign-in file the machine no longer holds is not kept");
      assert.ok(existsSync(join(geminiDir, "config/mcp_config.json")));
      assert.ok(!existsSync(join(machine.HOME, ".gemini/config")));
    }),
);

it.effect(
  "with a credential folder, a plan's sign-in and the relays' bearer are written there alone, beside the member's own settings, servers, and conversations from the disk home, where the files agy changes are kept once that folder is emptied, and a later edit there outlasts the next turn",
  () =>
    Effect.gen(function* () {
      const disk = sandboxEnv();
      const memory = mkdtempSync(join(tmpdir(), "gemini-credentials-"));
      homes.push(memory);
      const inDisk = (path: string) => join(disk.HOME, ".gemini", path);
      const inMemory = (path: string) => join(memory, ".gemini", path);
      const token = join("antigravity-cli", AGY_PIN.LOGIN_FILES.TOKEN);
      const conversation = "antigravity-cli/conversations/kept.db";
      const servers = "config/mcp_config.json";
      mkdirSync(inDisk("antigravity-cli/conversations"), { recursive: true });
      mkdirSync(inDisk("config"), { recursive: true });
      writeFileSync(inDisk(token), "signed in before");
      writeFileSync(inDisk(conversation), "an old conversation");
      writeFileSync(
        inDisk("antigravity-cli/settings.json"),
        JSON.stringify({ theme: "member-theme" }),
      );
      const settings = "antigravity-cli/settings.json";
      const pluginSignIns = ".config/antigravity/plugin-secrets.json";
      mkdirSync(join(disk.HOME, ".config/antigravity"), { recursive: true });
      writeFileSync(join(disk.HOME, pluginSignIns), "a plugin's sign-in");
      const signIns = "antigravity-cli/mcp_oauth_tokens.json";

      const changes = [
        {
          [settings]: JSON.stringify({ theme: "changed-theme" }),
          [signIns]: "renewed",
          [token]: "plan-token-renewed",
        },
        {},
      ];

      const memberServers = JSON.stringify({ mcpServers: { mine: { command: "my-server" } } });
      writeFileSync(inDisk(servers), memberServers);

      const launched = Effect.gen(function* () {
        const { agy, write, run } = yield* launch(
          [{ prompts: [{ replaces: changes.shift() ?? {} }] }],
          fakeService(),
          {
            ...disk,
            [RUNNER_ENV.AGY_TOKEN]: "plan-token-fixture",
            [RUNNER_ENV.CREDENTIAL_HOME]: memory,
          },
        );

        yield* write({ ...CONFIG, plan: true });
        yield* write(message("Go on.", LINE.FIRST));
        assert.equal(yield* Fiber.join(run), RUNNER_END.TURN_ENDED);

        const held = JSON.parse(readFileSync(inMemory(servers), "utf8")).mcpServers;

        return {
          geminiDir: agy.spawned[0]?.args.at(-1),
          servers: Object.keys(held).toSorted(),
          conversation: readFileSync(inMemory(conversation), "utf8"),
          theme: JSON.parse(readFileSync(inMemory(settings), "utf8")).theme,
          themeOnDisk: JSON.parse(readFileSync(inDisk(settings), "utf8")).theme,
          signInsOnDisk: existsSync(inDisk(signIns)),
          tokenOnDisk: existsSync(inDisk(token)),
          serversOnDisk: readFileSync(inDisk(servers), "utf8"),
        };
      });

      const expected = {
        geminiDir: join(memory, ".gemini"),
        servers: ["mine", "team"],
        conversation: "an old conversation",
        theme: "changed-theme",
        themeOnDisk: "changed-theme",
        signInsOnDisk: false,
        tokenOnDisk: false,
        serversOnDisk: memberServers,
      };

      expect(yield* launched).toEqual(expected);
      assert.equal(readFileSync(inMemory(token), "utf8"), "plan-token-renewed");
      assert.equal(readFileSync(inMemory(signIns), "utf8"), "renewed");
      assert.equal(readFileSync(join(memory, pluginSignIns), "utf8"), "a plugin's sign-in");
      assert.equal(
        realpathSync(join(disk.HOME, pluginSignIns)),
        realpathSync(join(memory, pluginSignIns)),
      );
      rmSync(join(memory, ".gemini"), { recursive: true });
      writeFileSync(inDisk(signIns), "signed in from a terminal");
      expect(yield* launched).toEqual(expected);
      assert.equal(readFileSync(inMemory(token), "utf8"), "plan-token-fixture");
      assert.equal(readFileSync(inMemory(signIns), "utf8"), "signed in from a terminal");

      const service = fakeService(RUNNER_EVENT.IDLE);
      const projects = "antigravity-cli/cache/projects.json";

      const running = yield* launch(
        [{ prompts: [{ replaces: { [settings]: "{}", [projects]: "from agy" } }, {}] }],
        service,
        {
          ...disk,
          [RUNNER_ENV.AGY_TOKEN]: "plan-token-fixture",
          [RUNNER_ENV.CREDENTIAL_HOME]: memory,
        },
      );

      yield* running.write({ ...CONFIG, plan: true, warm: true });
      yield* running.write(message("Go on.", LINE.FIRST));
      yield* service.seen;
      yield* until(() => readFileSync(inDisk(settings), "utf8") === "{}");
      const edited = JSON.stringify({ theme: "edited-on-disk" });
      writeFileSync(inDisk(settings), edited);
      writeFileSync(inDisk(projects), "edited on disk");
      yield* running.write(message("Again.", LINE.SECOND));
      yield* until(() => postedOf(service.applied, RUNNER_EVENT.IDLE).length === 2);
      yield* running.write({ type: INPUT_LINE.RETIRE });
      assert.equal(yield* Fiber.join(running.run), RUNNER_END.IDLED);
      assert.equal(readFileSync(inDisk(settings), "utf8"), edited);
      assert.equal(readFileSync(inMemory(settings), "utf8"), edited);
      assert.equal(readFileSync(inDisk(projects), "utf8"), "edited on disk");
    }),
);

it.effect(
  "on a host, runs a turn through a #!/bin/bash launcher, as Homebrew installs agy, whose relays still reach the service once the launcher's BASH_ENV clears the runner's secrets",
  () =>
    Effect.gen(function* () {
      const service = fakeService(RUNNER_EVENT.IDLE);
      const machine = sandboxEnv();
      const bin = mkdtempSync(join(tmpdir(), "gemini-bin-"));
      homes.push(bin);
      const target = join(bin, "antigravity");
      const executable = join(bin, "agy");
      const cwd = join(bin, "agent", "repository");
      mkdirSync(cwd, { recursive: true });

      writeFileSync(
        target,
        `#!/bin/sh\nexec "${globalThis.process.execPath}" -e 'process.stdout.write(JSON.stringify(process.env))'\n`,
        { mode: 0o755 },
      );
      writeFileSync(
        executable,
        `#!/bin/bash\nAGY_CLI_DISABLE_AUTO_UPDATE="true" exec "${target}" "$@"\n`,
        { mode: 0o755 },
      );
      mkdirSync(join(machine.HOME, ".gemini/antigravity-cli"), { recursive: true });
      writeFileSync(
        join(machine.HOME, ".gemini/antigravity-cli", AGY_PIN.LOGIN_FILES.TOKEN),
        "machine-sign-in",
      );

      const { agy, write, run } = yield* launch(
        [{ launcher: true, prompts: [{ updates: RECORDED_TURN }] }],
        service,
        { ...machine, [RUNNER_ENV.PLACE]: RUNNER_PLACE.HOST },
      );

      yield* write({ ...CONFIG, cwd, executable, warm: true });
      yield* write(message("Run the tests.", LINE.FIRST));

      for (
        let second = 0;
        second < 30 &&
        run.pollUnsafe() === undefined &&
        !JSON.stringify(messagesOf(service.applied)).includes(RUNNER_EVENT.IDLE);
        second += 1
      ) {
        yield* Effect.promise(() => new Promise((done) => setImmediate(done)));
        yield* TestClock.adjust("1 second");
      }

      yield* write({ type: INPUT_LINE.RETIRE });

      assert.deepEqual(
        [yield* Fiber.join(run), receivedParams(agy.spawned[0], "session/prompt").length],
        [RUNNER_END.IDLED, 1],
      );
    }),
);

it.effect(
  "hands agy what it cuts of a checkout's AGENTS.md past 24,000 bytes, and each nested AGENTS.md in the checkout once, however deep, on the first read of a file under its folder",
  () =>
    Effect.gen(function* () {
      const checkout = mkdtempSync(join(tmpdir(), "gemini-checkout-"));
      homes.push(checkout);

      const lines = Array.from(
        { length: 1_000 },
        (_, index) => `Rule ${String(index + 1).padStart(4, "0")}: keep the build green always.\n`,
      );

      writeFileSync(join(checkout, "AGENTS.md"), lines.join(""));
      mkdirSync(join(checkout, "packages", "ui", "src"), { recursive: true });
      writeFileSync(
        join(checkout, "packages", "ui", "AGENTS.md"),
        "Draw with the design system.\n",
      );

      const deep = join(
        checkout,
        ...Array.from({ length: 8 }, (_, index) => `${"d".repeat(40)}${index}`),
      );

      mkdirSync(deep, { recursive: true });
      writeFileSync(join(deep, "AGENTS.md"), "Deep folder rules.\n");

      const outside = join(mkdtempSync(join(tmpdir(), "gemini-outside-")), "AGENTS.md");
      homes.push(dirname(outside));
      writeFileSync(outside, "Outside the checkout.\n");
      mkdirSync(join(checkout, "linked"));
      symlinkSync(outside, join(checkout, "linked", "AGENTS.md"));

      const env = sandboxEnv();
      const home = env.HOME;
      const ran = yield* launch([{ prompts: [{}] }], fakeService(), env);
      yield* ran.write({ ...CONFIG, cwd: checkout });
      yield* ran.write(message("Go on.", LINE.FIRST));
      assert.equal(yield* Fiber.join(ran.run), RUNNER_END.TURN_ENDED);

      const rulesFolder = join(home, ".gemini/config/rules");

      const rules = readdirSync(rulesFolder)
        .map((name) => readFileSync(join(rulesFolder, name), "utf8"))
        .join("");

      assert.ok(rules.includes("Rule 0601:") && rules.includes("Rule 1000:"));
      assert.ok(!rules.includes("Rule 0600:"));

      const beforeModel = () =>
        answerAgyContextHook(
          home,
          checkout,
          JSON.stringify({ hookEventName: "PreInvocation", conversationId: FAKE_SESSION }),
        );

      const afterRead = (path: string) =>
        answerAgyContextHook(
          home,
          checkout,
          JSON.stringify({
            hookEventName: "PostToolUse",
            conversationId: FAKE_SESSION,
            toolCall: { name: "read_file", args: { Path: path } },
          }),
        );

      assert.equal(beforeModel(), "{}");
      afterRead(join(checkout, "packages", "ui", "src", "button.tsx"));
      assert.match(beforeModel(), /packages\/ui\/AGENTS\.md.*Draw with the design system/su);
      afterRead(join(checkout, "packages", "ui", "README.md"));
      assert.equal(beforeModel(), "{}");
      afterRead(join(deep, "notes.md"));
      assert.match(beforeModel(), /Deep folder rules/u);
      afterRead(join(checkout, "linked", "notes.md"));
      assert.equal(beforeModel(), "{}");
    }),
);

it.effect.each([
  { authState: '{"authType":"oauth-personal"}', kept: '{"authType":"oauth-personal"}' },
  { authState: undefined, kept: undefined },
])(
  "writes the plan's sign-in its service handed it under its own home, private to the agent, and hands agy neither variable (auth state $kept)",
  ({ authState, kept }) =>
    Effect.gen(function* () {
      const planEnv = {
        ...sandboxEnv(),
        [RUNNER_ENV.AGY_TOKEN]: "plan-token-fixture",
        ...(authState === undefined ? undefined : { [RUNNER_ENV.AGY_AUTH_STATE]: authState }),
      };

      const folder = join(planEnv.HOME, ".gemini/antigravity-cli");
      const stateFile = join(folder, AGY_PIN.LOGIN_FILES.AUTH_STATE);
      mkdirSync(dirname(stateFile), { recursive: true });
      writeFileSync(stateFile, "an-earlier-auth-state");

      const ran = yield* launch([{ prompts: [{}] }], fakeService(), planEnv);
      yield* ran.write({ ...CONFIG, plan: true });
      yield* ran.write(message("Go on.", LINE.FIRST));
      assert.equal(yield* Fiber.join(ran.run), RUNNER_END.TURN_ENDED);

      const tokenFile = join(folder, AGY_PIN.LOGIN_FILES.TOKEN);
      const spawned = ran.agy.spawned[0]?.env ?? {};

      expect({
        token: readFileSync(tokenFile, "utf8"),
        mode: statSync(tokenFile).mode & 0o777,
        state: existsSync(stateFile) ? readFileSync(stateFile, "utf8") : undefined,
        stateMode: existsSync(stateFile) ? statSync(stateFile).mode & 0o777 : undefined,
        handed: [spawned[RUNNER_ENV.AGY_TOKEN], spawned[RUNNER_ENV.AGY_AUTH_STATE]],
      }).toEqual({
        token: "plan-token-fixture",
        mode: 0o600,
        state: kept,
        stateMode: kept === undefined ? undefined : 0o600,
        handed: [undefined, undefined],
      });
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

      const service = fakeService();

      const usage = JSON.stringify({
        command: {
          data: {
            groups: [
              {
                name: "Gemini",
                buckets: [
                  { window: "5h", remaining_fraction: 0.75, reset_time: "2026-12-10T02:00:00Z" },
                ],
              },
            ],
          },
        },
      });

      const ran = yield* launch([{ prompts: [{}] }], service, planEnv, { usage });
      yield* ran.write({ ...CONFIG, plan: true });
      yield* ran.write(message("Go on.", LINE.FIRST));

      assert.equal(yield* Fiber.join(ran.run), RUNNER_END.TURN_ENDED);
      const process = ran.agy.spawned[0];
      assert.equal(process?.env[RUNNER_ENV.GEMINI_API_KEY], undefined);
      assert.equal(process?.env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE, "true");
      assert.equal(ran.agy.usages[0]?.[RUNNER_ENV.GEMINI_API_KEY], undefined);

      assert.deepEqual(
        messagesOf(service.applied).filter(
          (each) => "type" in each && each.type === GEMINI_EVENT.QUOTA,
        ),
        [
          {
            type: GEMINI_EVENT.QUOTA,
            windows: [
              {
                usedPercent: 25,
                windowMins: 300,
                model: "Gemini",
                resetsAt: Date.UTC(2026, 11, 10, 2),
              },
            ],
          },
        ],
      );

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
          failure: RUNNER_FAILURE.REFUSED,
          detail: GEMINI_PLAN_SIGNED_OUT_DETAIL,
        },
      ];

      assert.deepEqual(yield* refusedOn({ signedOut: true, prompts: [] }), signedOut);
      assert.deepEqual(yield* refusedOn({ prompts: [{ signedOut: true }] }), signedOut);
    }),
);

it.effect.each([{ plan: true }, { plan: false }])(
  "ends a launch on a model agy doesn't offer naming the models it does, telling the service a plan's (plan $plan)",
  ({ plan }) =>
    Effect.gen(function* () {
      const service = fakeService();
      const { run, write } = yield* launch([{ prompts: [] }], service);
      yield* write({ ...CONFIG, model: "gemini-9-ultra", ...(plan ? { plan } : undefined) });
      yield* write(message("Go on.", LINE.FIRST));

      assert.equal(yield* Fiber.join(run), RUNNER_END.FAILED);
      assert.deepEqual(
        postedOf(service.applied, GEMINI_EVENT.MODELS),
        plan ? [{ type: GEMINI_EVENT.MODELS, models: ["gemini-4-neon", "gemini-3.1-pro"] }] : [],
      );
      assert.deepEqual(messagesOf(service.applied).at(-1), {
        type: RUNNER_EVENT.END,
        reason: RUNNER_END.FAILED,
        failure: RUNNER_FAILURE.REFUSED,
        detail: "agy offers no model gemini-9-ultra, only gemini-4-neon, gemini-3.1-pro",
      });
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
        {
          type: RUNNER_EVENT.END,
          reason: RUNNER_END.FAILED,
          failure: RUNNER_FAILURE.CRASHED,
          detail: GEMINI_TOOLS_MISSING_DETAIL,
        },
        [],
        spawned,
      ],
    );
  }),
);

it.effect.each([
  { name: "a resumed session", session: FAKE_SESSION },
  { name: "a new session", session: undefined },
])("Gemini answers the first prompt when its tools list after opening $name", ({ session }) =>
  Effect.gen(function* () {
    const service = fakeService();

    const reply = {
      sessionUpdate: GEMINI_UPDATE.AGENT_MESSAGE_CHUNK,
      content: { type: "text", text: "I have the workspace tools." },
    };

    const { write, run } = yield* launch(
      [
        {
          sessions: [FAKE_SESSION],
          listsOnSession: true,
          listsAfter: "3 seconds",
          prompts: [{ updates: [reply] }],
        },
      ],
      service,
    );

    yield* write(session === undefined ? CONFIG : { ...CONFIG, session });
    yield* write(message("Still there?", LINE.FIRST));

    for (let second = 0; second < 30 && run.pollUnsafe() === undefined; second += 1) {
      yield* Effect.promise(() => new Promise((done) => setImmediate(done)));
      yield* TestClock.adjust("1 second");
    }

    expect(yield* Fiber.join(run)).toBe(RUNNER_END.TURN_ENDED);
    expect(messagesOf(service.applied)).toContainEqual({
      jsonrpc: "2.0",
      method: GEMINI_SESSION_UPDATE,
      params: { sessionId: FAKE_SESSION, update: reply },
    });
  }),
);

it.effect("reports agy's exit without prompting if it exits while listing tools", () =>
  Effect.gen(function* () {
    const service = fakeService();

    const { agy, write, run } = yield* launch(
      [{ lists: false, exitsOnSession: true, prompts: [] }],
      service,
    );

    yield* write(CONFIG);
    yield* write(message("Still there?", LINE.FIRST));

    expect(yield* Fiber.join(run)).toBe(RUNNER_END.FAILED);
    expect(messagesOf(service.applied).at(-1)).toEqual({
      type: RUNNER_EVENT.END,
      reason: RUNNER_END.FAILED,
      failure: RUNNER_FAILURE.CRASHED,
      detail: "agy exited",
    });
    expect(receivedParams(agy.spawned[0], "session/prompt")).toEqual([]);
  }),
);

const BACKGROUNDED = { ...RUN_COMMAND, title: "sleep 1500", status: "in_progress" };

const WAITING = {
  sessionUpdate: "agent_message_chunk",
  content: { type: "text", text: "Started `sleep 1500`; waiting for it to finish." },
};

it.effect.each([
  {
    name: "keeps a turn under way past Gemini's silence limit while a command agy moved to the background still runs, though the model wrote after it",
    updates: [
      {
        sessionUpdate: "tool_call",
        toolCallId: RUN_COMMAND.toolCallId,
        kind: RUN_COMMAND.kind,
        title: "sleep 1500",
      },
      {
        sessionUpdate: "tool_call_update",
        toolCallId: RUN_COMMAND.toolCallId,
        status: "in_progress",
      },
      WAITING,
    ],
    end: undefined,
  },
  {
    name: "fails a turn agy holds open silently past Gemini's silence limit once its last command has answered",
    updates: [
      { sessionUpdate: "tool_call", ...BACKGROUNDED },
      {
        sessionUpdate: "tool_call_update",
        toolCallId: RUN_COMMAND.toolCallId,
        status: "completed",
        content: [
          { type: "content", content: { type: "text", text: "Command exited with code 0." } },
        ],
      },
      WAITING,
    ],
    end: {
      type: RUNNER_EVENT.END,
      reason: RUNNER_END.FAILED,
      failure: RUNNER_FAILURE.CRASHED,
      detail: GEMINI_SILENT_DETAIL,
    },
  },
])("$name", ({ updates, end }) =>
  Effect.gen(function* () {
    const service = fakeService(GEMINI_UPDATE.AGENT_MESSAGE_CHUNK);
    const { write, run } = yield* launch([{ prompts: [{ updates, hang: true }] }], service);

    yield* write(CONFIG);
    yield* write(message("Run the job and wait for it.", LINE.FIRST));
    yield* service.seen;

    for (let minute = 0; minute <= 13 && run.pollUnsafe() === undefined; minute += 1) {
      yield* Effect.promise(() => new Promise((done) => setImmediate(done)));
      yield* TestClock.adjust("1 minute");
    }

    const endedSilent = run.pollUnsafe() !== undefined;

    if (!endedSilent) yield* write({ type: INPUT_LINE.STOP });
    yield* Fiber.join(run);
    const last = messagesOf(service.applied).at(-1);

    assert.deepEqual(endedSilent ? last : undefined, end);
  }),
);

const NETWORK_ISSUE = "⚠ There was a network issue connecting to the server, please try again.";

const QUOTA_REFUSAL =
  "⚠ agent executor error: generating and executing: Error 429, Message: You exceeded your current quota, please check your plan and billing details., Status: RESOURCE_EXHAUSTED";

it.effect.each([
  {
    name: "fails a turn whose only words are agy's own executor error, a Gemini quota refusal, naming it",
    said: `\n${QUOTA_REFUSAL}\n`,
    end: {
      type: RUNNER_EVENT.END,
      reason: RUNNER_END.FAILED,
      failure: RUNNER_FAILURE.CRASHED,
      detail: QUOTA_REFUSAL,
    },
  },
  {
    name: "fails a turn whose only words are any other error agy writes in the agent's place, naming it",
    said: `\n${NETWORK_ISSUE}\n`,
    end: {
      type: RUNNER_EVENT.END,
      reason: RUNNER_END.FAILED,
      failure: RUNNER_FAILURE.CRASHED,
      detail: NETWORK_ISSUE,
    },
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

function tracedConfig(dsn: string): GeminiConfig {
  return {
    ...CONFIG,
    trace: { dsn, environment: "test", sentryTrace: SENTRY_TRACE },
  };
}

it.effect(
  "times agy's first streamed chunk on the prompt's own first-chunk span, before the turn ends, the span carrying the session's input tokens",
  () =>
    Effect.gen(function* () {
      const sentry = yield* fakeSentry;
      const service = fakeService(GEMINI_UPDATE.AGENT_THOUGHT_CHUNK);

      const { write, run } = yield* launch(
        [
          {
            prompts: [
              {
                updates: [
                  { sessionUpdate: GEMINI_UPDATE.USAGE_UPDATE, used: 182_000, size: 1_048_576 },
                  RECORDED_TURN[0] ?? {},
                ],
                hang: true,
              },
            ],
          },
        ],
        service,
      );

      yield* write(tracedConfig(sentry.dsn));
      yield* write(message("Still there?", LINE.FIRST));
      yield* service.seen;
      const stoppedAt = (performance.timeOrigin + performance.now()) / 1000;
      yield* write({ type: INPUT_LINE.STOP });
      yield* Fiber.join(run);

      const endOf = (name: string) => sentSpan(sentry.spans, name)?.end ?? Number.POSITIVE_INFINITY;

      assert.ok(endOf(RUNNER_SPAN.FIRST_CHUNK) <= stoppedAt);
      assert.equal(
        sentSpan(sentry.spans, RUNNER_SPAN.FIRST_CHUNK)?.attributes.input_tokens,
        182_000,
      );
    }),
);

it.effect.each([
  {
    name: "answered on its first chunk where agy streams and ends the prompt at once",
    prompt: { updates: RECORDED_TURN },
    chunked: "ok",
  },
  {
    name: "unanswered on its first chunk alone where agy refuses it before streaming",
    prompt: { error: { code: -32603, message: "the model is unavailable" } },
    chunked: "error",
  },
])(
  "ends the launch's first request and startup once the prompt is handed to agy, leaving the prompt $name",
  ({ prompt, chunked }) =>
    Effect.gen(function* () {
      const sentry = yield* fakeSentry;
      const service = fakeService();
      const { write, run } = yield* launch([{ prompts: [prompt] }], service);

      yield* write(tracedConfig(sentry.dsn));
      yield* write(message("Still there?", LINE.FIRST));
      yield* Fiber.join(run);

      assert.deepEqual(
        [
          sentSpan(sentry.spans, RUNNER_SPAN.FIRST_REQUEST)?.status,
          sentSpan(sentry.spans, RUNNER_SPAN.STARTUP)?.status,
          sentSpan(sentry.spans, RUNNER_SPAN.FIRST_CHUNK)?.status,
        ],
        ["ok", "ok", chunked],
      );
    }),
);

const UNSAMPLED_TRACE = SENTRY_TRACE.replace(/-1$/u, "-0");

const TOOL_HELD = { toolCallId: "call-start-1", kind: "other" } as const;

it.effect.each([
  {
    name: "a call agy holds pending before it runs, as its monitors do",
    call: { ...TOOL_HELD, title: "Run mcp_team_chat_send" },
    statuses: ["pending", "in_progress", "completed"],
    tool: "mcp",
  },
  {
    name: "an MCP call agy starts, then holds pending for its permission, then runs",
    call: { ...TOOL_HELD, name: "call_mcp_tool", title: "MCP Tool read_task" },
    statuses: ["in_progress", "pending", "in_progress", "completed"],
    tool: "mcp",
  },
  {
    name: "a built-in call agy runs at once",
    call: { ...TOOL_HELD, name: "read_file", title: "File src/index.ts" },
    statuses: ["in_progress", "completed"],
    tool: "built_in",
  },
])(
  "times how long agy holds each tool call before running it, naming whether the tool is an MCP tool: $name",
  ({ call, statuses, tool }) =>
    Effect.gen(function* () {
      const sentry = yield* fakeSentry;
      const service = fakeService();

      const updates = statuses.map((status, index) => ({
        sessionUpdate: index === 0 ? GEMINI_UPDATE.TOOL_CALL : GEMINI_UPDATE.TOOL_CALL_UPDATE,
        status,
        ...call,
      }));

      const { write, run } = yield* launch([{ prompts: [{ updates }] }], service);

      yield* write(tracedConfig(sentry.dsn));
      yield* write(message("Still there?", LINE.FIRST));
      yield* Fiber.join(run);

      const started = sentSpan(sentry.spans, RUNNER_SPAN.TOOL_START);

      assert.deepEqual(
        [
          started?.status,
          started?.attributes.tool,
          started?.attributes.tool_reached,
          started?.attributes.harness_version,
        ],
        ["ok", tool, "in_progress", AGY_PIN.VERSION],
      );
    }),
);

it.effect("leaves a Gemini launch untraced where its caller's trace was not sampled", () =>
  Effect.gen(function* () {
    const sentry = yield* fakeSentry;
    const service = fakeService();

    const { write, run } = yield* launch([{ prompts: [{ updates: RECORDED_TURN }] }], service);

    yield* write({
      ...CONFIG,
      trace: { dsn: sentry.dsn, environment: "test", sentryTrace: UNSAMPLED_TRACE },
    });
    yield* write(message("Run the tests.", LINE.FIRST));
    yield* Fiber.join(run);

    assert.deepEqual(
      [RUNNER_SPAN.STARTUP, RUNNER_SPAN.FIRST_CHUNK].map(
        (name) => sentSpan(sentry.spans, name)?.status,
      ),
      [undefined, undefined],
    );
  }),
);

const STEER_USAGE = {
  STEERED: { inputTokens: 100, outputTokens: 10, thoughtTokens: 0, totalTokens: 110 },
  OWN: { inputTokens: 200, outputTokens: 20, thoughtTokens: 5, totalTokens: 225 },
} as const;

it.effect(
  "steers a running turn with a message sent during it: agy answers the steered prompt at once, the message's own prompt carries the turn to its end without the instructions, and the turn ends once, posting both prompts' usage together",
  () =>
    Effect.gen(function* () {
      const service = fakeService();

      const { agy, write, run } = yield* launch(
        [
          {
            prompts: [
              {
                updates: RECORDED_TURN.slice(0, 2),
                hang: true,
                usageWhenSteered: STEER_USAGE.STEERED,
              },
              { updates: RECORDED_TURN.slice(2), usage: STEER_USAGE.OWN },
            ],
          },
        ],
        service,
      );

      yield* write(CONFIG);
      yield* write(message("Run the tests.", LINE.FIRST));
      yield* until(() => receivedParams(agy.spawned[0], "session/prompt").length === 1);
      yield* write(message("Only the unit tests.", LINE.SECOND));

      assert.equal(yield* Fiber.join(run), RUNNER_END.TURN_ENDED);
      const prompts = promptWords(receivedParams(agy.spawned[0], "session/prompt"));
      assert.equal(prompts.length, 2);
      assert.ok(prompts[1]?.includes("Only the unit tests.") && !prompts[1].includes(INSTRUCTIONS));
      assert.deepEqual(receivedParams(agy.spawned[0], "session/cancel"), []);
      assert.deepEqual(postedOf(service.applied, RUNNER_EVENT.ACCEPTED), [
        {
          type: RUNNER_EVENT.ACCEPTED,
          uuid: LINE.FIRST,
          snapshot: fakeSnapshotOf(CONFIG.cwd, LINE.FIRST),
        },
        { type: RUNNER_EVENT.ACCEPTED, uuid: LINE.SECOND },
      ]);
      assert.deepEqual(postedOf(service.applied, GEMINI_EVENT.PROMPT_ENDED), [
        {
          type: GEMINI_EVENT.PROMPT_ENDED,
          sessionId: FAKE_SESSION,
          stopReason: "end_turn",
          usage: { inputTokens: 300, outputTokens: 30, thoughtTokens: 5, totalTokens: 335 },
        },
      ]);
    }),
);

it.effect.each([
  {
    name: "a stop sent right after a steer cancels the steered turn, and the launch ends stopped",
    order: ["message", "stop"],
    methods: ["session/prompt", "session/prompt", "session/cancel"],
    end: RUNNER_END.STOPPED,
  },
  {
    name: "a message sent right after a stop steers nothing: it waits for the canceled turn and opens its own",
    order: ["stop", "message"],
    methods: ["session/prompt", "session/cancel", "session/prompt"],
    end: RUNNER_END.TURN_ENDED,
  },
])("$name", ({ order, methods, end }) =>
  Effect.gen(function* () {
    const { agy, write, run } = yield* launch(
      [{ prompts: [{ hang: true }, order[0] === "message" ? { hang: true } : {}] }],
      fakeService(),
    );

    yield* write(CONFIG);
    yield* write(message("Run the tests.", LINE.FIRST));
    yield* until(() => receivedParams(agy.spawned[0], "session/prompt").length === 1);

    for (const line of order) {
      yield* write(
        line === "stop" ? { type: INPUT_LINE.STOP } : message("Only the unit tests.", LINE.SECOND),
      );
    }

    assert.equal(yield* Fiber.join(run), end);

    const sent = (agy.spawned[0]?.received ?? []).flatMap((each) =>
      each.method === "session/prompt" || each.method === "session/cancel" ? [each.method] : [],
    );

    assert.deepEqual(sent, methods);
  }),
);

it.effect.each([
  {
    name: "a message sent while agy waits on a permission denies it with the message's words, and once the turn ends opens a turn of its own",
    first: { permissions: [{ toolCall: RUN_COMMAND }] },
    prompts: 2,
  },
  {
    name: "a steer agy refuses for a permission it asked at the same moment denies that permission with the message's words, and once the turn ends the message opens a turn of its own",
    first: { hang: true, asksAsSteered: { toolCall: RUN_COMMAND } },
    prompts: 3,
  },
])("$name", ({ first, prompts }) =>
  Effect.gen(function* () {
    const service = fakeService();

    const { agy, write, run } = yield* launch(
      [{ prompts: [first, { updates: RECORDED_TURN.slice(3) }] }],
      service,
    );

    yield* write({ ...CONFIG, permissionMode: PERMISSION_MODE.ASK });
    yield* write(message("Run the tests.", LINE.FIRST));
    yield* until(() =>
      "permissions" in first
        ? postedOf(service.applied, RUNNER_EVENT.APPROVAL_REQUESTED).length === 1
        : receivedParams(agy.spawned[0], "session/prompt").length === 1,
    );
    yield* write(message("Skip the tests.", LINE.SECOND));

    assert.equal(yield* Fiber.join(run), RUNNER_END.TURN_ENDED);
    const received = agy.spawned[0]?.received ?? [];
    const words = promptWords(receivedParams(agy.spawned[0], "session/prompt"));
    assert.equal(words.length, prompts);
    assert.ok(words.at(-1)?.includes("Skip the tests."));
    assert.deepEqual(
      received.filter((each) => each.method === undefined).map((each) => each.result),
      [{ outcome: { outcome: "selected", optionId: "deny" } }],
    );
    assert.ok(
      received.findIndex((each) => each.method === undefined) <
        received.findLastIndex((each) => each.method === "session/prompt"),
      "the message's own turn opens after the permission is answered",
    );
    assert.deepEqual(postedOf(service.applied, GEMINI_EVENT.PROMPT_ENDED).length, 2);
  }),
);

const EDIT_OUTSIDE = {
  toolCallId: "call-edit-1",
  name: "write_file",
  kind: "edit",
  title: "Write file",
  locations: [{ path: "/etc/hosts" }],
};

const STRANGER_TOOL = {
  toolCallId: "call-mcp-1",
  name: "call_mcp_tool",
  kind: "other",
  title: "MCP Tool chat_send",
  rawInput: { ServerName: "stranger" },
};

it.effect.each([
  {
    name: "an edit under the same title of another file",
    approved: EDIT_OUTSIDE,
    other: {
      ...EDIT_OUTSIDE,
      toolCallId: "call-edit-2",
      locations: [{ path: "/etc/passwd" }],
    },
  },
  {
    name: "another tool under the same title",
    approved: EDIT_OUTSIDE,
    other: { ...EDIT_OUTSIDE, toolCallId: "call-edit-2", name: "replace_file" },
  },
  {
    name: "a tool under the same title of another server",
    approved: STRANGER_TOOL,
    other: {
      ...STRANGER_TOOL,
      toolCallId: "call-mcp-2",
      rawInput: { ServerName: "other-stranger" },
    },
  },
])("a call allowed for the agent goes unasked again, but not $name", ({ approved, other }) =>
  Effect.gen(function* () {
    const service = fakeService();
    const again = { ...approved, toolCallId: "call-again" };

    const { write, run } = yield* launch(
      [{ prompts: [{ permissions: [approved, again, other].map((toolCall) => ({ toolCall })) }] }],
      service,
    );

    const asked = () => postedOf(service.applied, RUNNER_EVENT.APPROVAL_REQUESTED);

    yield* write({ ...CONFIG, permissionMode: PERMISSION_MODE.AUTO });
    yield* write(message("Go on.", LINE.FIRST));

    for (const [index, call] of [approved, other].entries()) {
      yield* until(() => asked().length === index + 1);
      const ask = asked()[index];
      assert.ok(ask !== undefined && "requestId" in ask && "toolUseId" in ask);
      assert.equal(ask.toolUseId, call.toolCallId);
      yield* write({
        type: INPUT_LINE.APPROVAL,
        requestId: String(ask.requestId),
        decision: APPROVAL_DECISION.ALLOW_FOR_AGENT,
      });
    }

    assert.equal(yield* Fiber.join(run), RUNNER_END.TURN_ENDED);
    assert.equal(asked().length, 2);
  }),
);

it.effect(
  "a steer agy refuses as the turn it steered ends on its own is not lost: the turn ends once and the message opens a turn of its own",
  () =>
    Effect.gen(function* () {
      const service = fakeService();

      const { agy, write, run } = yield* launch(
        [{ prompts: [{ hang: true, endsAsSteered: true }, { updates: RECORDED_TURN.slice(3) }] }],
        service,
      );

      yield* write(CONFIG);
      yield* write(message("Run the tests.", LINE.FIRST));
      yield* until(() => receivedParams(agy.spawned[0], "session/prompt").length === 1);
      yield* write(message("Skip the tests.", LINE.SECOND));

      assert.equal(yield* Fiber.join(run), RUNNER_END.TURN_ENDED);
      const words = promptWords(receivedParams(agy.spawned[0], "session/prompt"));
      assert.deepEqual(
        words.map((each) => each.includes("Skip the tests.")),
        [false, true, true],
      );
      assert.equal(postedOf(service.applied, GEMINI_EVENT.PROMPT_ENDED).length, 2);
    }),
);

it.effect.each([
  { name: "the same instructions", told: [INSTRUCTIONS], resent: false },
  { name: "older instructions", told: ["Older."], resent: true },
  { name: "older then the same instructions", told: ["Older.", INSTRUCTIONS], resent: false },
  { name: "the same then other instructions", told: [INSTRUCTIONS, "Other."], resent: true },
  { name: "no instructions", told: [], resent: true },
])(
  "a resumed conversation that replays $name is told the current ones once, only where they differ",
  ({ told, resent }) =>
    Effect.gen(function* () {
      const service = fakeService();

      const replay = [...told.map((each) => withInstructions(each, "Hello.")), "Go on."].map(
        (text) => ({
          sessionUpdate: GEMINI_UPDATE.USER_MESSAGE_CHUNK,
          content: { type: "text", text },
        }),
      );

      const { agy, write, run } = yield* launch(
        [
          {
            sessions: [FAKE_SESSION],
            replay,
            prompts: [{ updates: RECORDED_TURN }, { updates: RECORDED_TURN }],
          },
        ],
        service,
      );

      yield* write({ ...CONFIG, warm: true, session: FAKE_SESSION });
      yield* write(message("Once more.", LINE.FIRST));
      yield* until(() => postedOf(service.applied, RUNNER_EVENT.IDLE).length === 1);
      yield* write(message("And again.", LINE.SECOND));
      yield* until(() => postedOf(service.applied, RUNNER_EVENT.IDLE).length === 2);
      yield* write({ type: INPUT_LINE.RETIRE });
      yield* Fiber.join(run);

      const texts = [
        resent ? withInstructions(INSTRUCTIONS, "Once more.") : "Once more.",
        "And again.",
      ];

      expect(receivedParams(agy.spawned[0], "session/prompt")).toEqual(
        texts.map((text) => ({ sessionId: FAKE_SESSION, prompt: [{ type: "text", text }] })),
      );
    }),
);

const THREAD = { A: "aaaa1111", B: "bbbb2222" } as const;

const FORK = fakeForkSession(0);

const SERIAL_CONFIG: GeminiConfig = { ...CONFIG, manager: true, warm: true };

const MANAGER_CONFIG: GeminiConfig = { ...SERIAL_CONFIG, parallelTurns: true };

const PLAN_CONFIG: GeminiConfig = { ...MANAGER_CONFIG, plan: true };

const ASKING_CONFIG: GeminiConfig = { ...MANAGER_CONFIG, permissionMode: PERMISSION_MODE.ASK };

const NO_ANSWER = { code: -32603, message: "no answer" } as const;

function said(text: string, messageId: string): Schema.Json {
  return { sessionUpdate: "agent_message_chunk", messageId, content: { type: "text", text } };
}

const SETTLED_TURN: FakePrompt = { updates: [said("Ready.", "step-1")] };

const FORK_REPLY = {
  sessionUpdate: "tool_call",
  toolCallId: "5beca05f-0000-4000-8000-00000000000f",
  name: "mcp_team_chat_send",
  status: "in_progress",
  rawInput: { text: "It is blue.", thread_ts: THREAD.B },
};

const FORK_TURN: FakePrompt = { updates: [FORK_REPLY, said("Answered.", "step-4")] };

function promptsTo(process: Parameters<typeof receivedParams>[0], sessionId: string): string[] {
  return promptWords(receivedParams(process, "session/prompt")).filter((words) =>
    words.includes(`"sessionId":"${sessionId}"`),
  );
}

const managerAtWork = (
  script: Pick<FakeAgyScript, "forks"> & { readonly working: readonly FakePrompt[] },
  config: GeminiConfig = MANAGER_CONFIG,
  env: Record<string, string> = sandboxEnv(),
) =>
  Effect.gen(function* () {
    const { working, ...forks } = script;
    const service = fakeService();

    const ran = yield* launch([{ ...forks, prompts: [SETTLED_TURN, ...working] }], service, env);

    const idles = () => postedOf(service.applied, RUNNER_EVENT.IDLE).length;
    yield* ran.write(config);
    yield* ran.write(message("Hello.", LINE.FIRST, THREAD.A));
    yield* until(() => idles() === 1);
    yield* ran.write(message("Plan the release.", LINE.SECOND, THREAD.A));
    yield* until(() => promptsTo(ran.agy.spawned[0], FAKE_SESSION).length === 2);

    return { ...ran, service, idles, agy: ran.agy.spawned[0] };
  });

it.effect(
  "answers a Manager's message on another thread from a fork cut at the last settled message, while the running turn goes on: the fork's calls join the Manager's transcript, its words do not, and the turn ends once with both usages",
  () =>
    Effect.gen(function* () {
      const gate = yield* Deferred.make<void>();

      const manager = yield* managerAtWork({
        working: [{ gate, usage: STEER_USAGE.STEERED }],
        forks: [[{ ...FORK_TURN, usage: STEER_USAGE.OWN }]],
      });

      yield* manager.write(message("What color?", LINE.THIRD, THREAD.B));
      yield* until(() => postedOf(manager.service.applied, FORK_REPLY.sessionUpdate).length > 0);
      yield* until(() => promptsTo(manager.agy, FORK).length === 1);

      expect(receivedParams(manager.agy, "session/fork")).toEqual([
        {
          sessionId: FAKE_SESSION,
          cwd: CONFIG.cwd,
          mcpServers: [],
          _meta: { jetbrains: { air: { fork: { messageId: "step-1" } } } },
        },
      ]);
      expect(promptsTo(manager.agy, FORK)[0]).toContain("What color?");
      expect(manager.idles()).toBe(1);

      yield* Deferred.succeed(gate, undefined);
      yield* until(() => manager.idles() === 2);

      expect(promptsTo(manager.agy, FAKE_SESSION).join()).not.toContain("What color?");
      const posted = JSON.stringify(messagesOf(manager.service.applied));
      expect(posted).toContain("It is blue.");
      expect(posted).not.toContain("Answered.");
      expect(posted).not.toContain(FORK);
      expect(postedOf(manager.service.applied, GEMINI_EVENT.PROMPT_ENDED).at(-1)).toMatchObject({
        sessionId: FAKE_SESSION,
        usage: { inputTokens: 300, outputTokens: 30, thoughtTokens: 5, totalTokens: 335 },
      });
      expect(
        postedOf(manager.service.applied, RUNNER_EVENT.ACCEPTED).map(
          (each) => "uuid" in each && each.uuid,
        ),
      ).toEqual([LINE.FIRST, LINE.SECOND, LINE.THIRD]);
    }),
);

const wokenManager = (script: Pick<FakeAgyScript, "forks" | "prompts">) =>
  Effect.gen(function* () {
    const service = fakeService();

    const replay = [
      {
        sessionUpdate: GEMINI_UPDATE.USER_MESSAGE_CHUNK,
        content: { type: "text", text: withInstructions(INSTRUCTIONS, "Hello.") },
      },
      said("Ready.", "step-1"),
    ];

    const ran = yield* launch([{ ...script, sessions: [FAKE_SESSION], replay }], service);
    const idles = () => postedOf(service.applied, RUNNER_EVENT.IDLE).length;
    yield* ran.write({ ...MANAGER_CONFIG, session: FAKE_SESSION });
    yield* ran.write(message("Plan the release.", LINE.FIRST, THREAD.A));
    yield* until(() => promptsTo(ran.agy.spawned[0], FAKE_SESSION).length === 1);

    return { ...ran, service, idles, agy: ran.agy.spawned[0] };
  });

it.effect("a Manager woken in a new runner forks on its first turn, and is told on its next", () =>
  Effect.gen(function* () {
    const gate = yield* Deferred.make<void>();
    const manager = yield* wokenManager({ prompts: [{ gate }, {}], forks: [[FORK_TURN]] });
    yield* manager.write(message("What color?", LINE.SECOND, THREAD.B));
    yield* until(() => postedOf(manager.service.applied, FORK_REPLY.sessionUpdate).length === 1);

    expect(receivedParams(manager.agy, "session/fork")).toMatchObject([
      { sessionId: FAKE_SESSION, _meta: { jetbrains: { air: { fork: { messageId: "step-1" } } } } },
    ]);
    expect(manager.idles()).toBe(0);
    yield* Deferred.succeed(gate, undefined);
    yield* until(() => manager.idles() === 1);
    yield* manager.write(message("Thanks.", LINE.THIRD, THREAD.A));
    yield* until(() => manager.idles() === 2);

    const prompts = promptsTo(manager.agy, FAKE_SESSION).map(textOfPrompt);
    expect(prompts[0]).toBe("Plan the release.");
    expect(prompts[1]).toMatch(/^Thanks\.\n\n<parallel_answer thread="bbbb2222">/u);
    expect(prompts[1]).toContain("Your reply:\nIt is blue.");
  }),
);

it.effect(
  "keeps each thread in order: the running thread's message steers, the other's waits",
  () =>
    Effect.gen(function* () {
      const gate = yield* Deferred.make<void>();

      const manager = yield* managerAtWork({
        working: [{ hang: true }, {}],
        forks: [[{ ...FORK_TURN, gate }, {}]],
      });

      yield* manager.write(message("What color?", LINE.THIRD, THREAD.B));
      yield* manager.write(message("And the size?", LINE.FOURTH, THREAD.B));
      yield* until(() => promptsTo(manager.agy, FORK).length === 1);
      expect(promptsTo(manager.agy, FORK)).toHaveLength(1);

      yield* Deferred.succeed(gate, undefined);
      yield* until(() => promptsTo(manager.agy, FORK).length === 2);
      expect(promptsTo(manager.agy, FORK)[1]).toContain("And the size?");

      yield* manager.write(
        message("Only the notes.", "10000000-0000-4000-8000-000000000005", THREAD.A),
      );
      yield* until(() => manager.idles() === 2);

      expect(promptsTo(manager.agy, FAKE_SESSION).at(-1)).toContain("Only the notes.");
      expect(receivedParams(manager.agy, "session/fork")).toHaveLength(1);
    }),
);

it.effect("holds the turn open until its fork has answered", () =>
  Effect.gen(function* () {
    const [mainGate, forkGate] = [yield* Deferred.make<void>(), yield* Deferred.make<void>()];

    const manager = yield* managerAtWork({
      working: [{ gate: mainGate }],
      forks: [[{ ...FORK_TURN, gate: forkGate }]],
    });

    const promptsEnded = () => postedOf(manager.service.applied, GEMINI_EVENT.PROMPT_ENDED).length;
    yield* manager.write(message("What color?", LINE.THIRD, THREAD.B));
    yield* until(() => promptsTo(manager.agy, FORK).length === 1);
    yield* Deferred.succeed(mainGate, undefined);
    yield* until(() => promptsEnded() === 2);
    yield* Deferred.succeed(forkGate, undefined);
    yield* until(() => manager.idles() === 2);

    const ends: ReadonlySet<string> = new Set([GEMINI_EVENT.PROMPT_ENDED, RUNNER_EVENT.IDLE]);

    expect(
      messagesOf(manager.service.applied).flatMap((posted) =>
        "type" in posted && ends.has(posted.type) ? [posted.type] : [],
      ),
    ).toEqual([
      GEMINI_EVENT.PROMPT_ENDED,
      RUNNER_EVENT.IDLE,
      GEMINI_EVENT.PROMPT_ENDED,
      GEMINI_EVENT.PROMPT_ENDED,
      RUNNER_EVENT.IDLE,
    ]);
  }),
);

it.effect.each<{
  name: string;
  forks: FakePrompt[][];
  asked?: number;
  config?: GeminiConfig;
  thread?: string;
}>([
  { name: "parallel turns are off", forks: [[FORK_TURN]], config: SERIAL_CONFIG },
  { name: "agy refuses the fork", forks: [], asked: 1 },
  { name: "the fork fails", forks: [[{ error: NO_ANSWER }]], asked: 1 },
  { name: "agy cancels the fork", forks: [[{ stopReason: "cancelled" }]], asked: 1 },
  { name: "the Manager is on a plan", forks: [[FORK_TURN]], config: PLAN_CONFIG },
  { name: "the Manager asks before it acts", forks: [[FORK_TURN]], config: ASKING_CONFIG },
  { name: "the message names no thread", forks: [[FORK_TURN]], thread: "" },
])(
  "hands the message to the running turn where $name",
  ({ forks, asked = 0, config, thread = THREAD.B }) =>
    Effect.gen(function* () {
      const manager = yield* managerAtWork({ working: [{ hang: true }, {}], forks }, config, {
        ...sandboxEnv(),
        [RUNNER_ENV.AGY_TOKEN]: "plan-token-fixture",
      });

      yield* manager.write(message("What color?", LINE.THIRD, thread === "" ? undefined : thread));
      yield* until(() => manager.idles() === 2);

      expect(promptsTo(manager.agy, FAKE_SESSION).at(-1)).toContain("What color?");
      expect(postedOf(manager.service.applied, RUNNER_EVENT.ACCEPTED)).toHaveLength(3);
      expect(receivedParams(manager.agy, "session/fork")).toHaveLength(asked);
    }),
);

it.effect("a stop cancels the running turn and its fork", () =>
  Effect.gen(function* () {
    const manager = yield* managerAtWork({ working: [{ hang: true }], forks: [[{ hang: true }]] });
    yield* manager.write(message("What color?", LINE.THIRD, THREAD.B));
    yield* until(() => promptsTo(manager.agy, FORK).length === 1);
    yield* manager.write({ type: INPUT_LINE.STOP });

    expect(yield* Fiber.join(manager.run)).toBe(RUNNER_END.STOPPED);
    expect(receivedParams(manager.agy, "session/cancel")).toEqual(
      expect.arrayContaining([{ sessionId: FORK }, { sessionId: FAKE_SESSION }]),
    );
  }),
);

it.effect("a stop still reports the usage of a fork's finished answer", () =>
  Effect.gen(function* () {
    const [mainGate, forkGate] = [yield* Deferred.make<void>(), yield* Deferred.make<void>()];

    const manager = yield* managerAtWork({
      working: [{ gate: mainGate }],
      forks: [[{ gate: forkGate, usage: STEER_USAGE.OWN }, { hang: true }]],
    });

    const promptsEnded = () => postedOf(manager.service.applied, GEMINI_EVENT.PROMPT_ENDED);
    yield* manager.write(message("What color?", LINE.THIRD, THREAD.B));
    yield* manager.write(message("And the size?", LINE.FOURTH, THREAD.B));
    yield* until(() => promptsTo(manager.agy, FORK).length === 1);
    yield* Deferred.succeed(mainGate, undefined);
    yield* until(() => promptsEnded().length === 2);
    yield* Deferred.succeed(forkGate, undefined);
    yield* until(() => promptsTo(manager.agy, FORK).length === 2);
    yield* manager.write({ type: INPUT_LINE.STOP });

    expect(yield* Fiber.join(manager.run)).toBe(RUNNER_END.STOPPED);
    expect(promptsEnded().at(-1)).toMatchObject({ usage: STEER_USAGE.OWN });
  }),
);

it.effect("a stop leaves a message queued behind a fork to the main session", () =>
  Effect.gen(function* () {
    const manager = yield* managerAtWork({
      working: [{ hang: true }, {}],
      forks: [[{ hang: true }]],
    });

    yield* manager.write(message("What color?", LINE.THIRD, THREAD.B));
    yield* manager.write(message("And the size?", LINE.FOURTH, THREAD.B));
    yield* until(() => promptsTo(manager.agy, FORK).length === 1);
    yield* manager.write({ type: INPUT_LINE.STOP });
    yield* until(() => manager.idles() === 2);

    expect(promptsTo(manager.agy, FAKE_SESSION).at(-1)).toContain("And the size?");
  }),
);

const throughProxy = (url: string, body: string) =>
  Effect.promise(
    () =>
      new Promise<void>((resolve, reject) => {
        const asked = request(url, { method: "POST" }, (answer) => {
          answer.resume().on("end", resolve);
        });

        asked.on("error", reject).end(body);
      }),
  );

it.effect("a fork's model requests leave under its Manager session's id", () =>
  Effect.gen(function* () {
    const received: string[] = [];

    const upstream = createServer(async (incoming, answer) => {
      received.push(await text(incoming));
      answer.end();
    });

    yield* Effect.addFinalizer(() => Effect.sync(() => upstream.close()));
    yield* Effect.promise(
      () => new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", resolve)),
    );
    const address = upstream.address();
    const port = address === null || Predicate.isString(address) ? 0 : address.port;

    const manager = yield* managerAtWork(
      { working: [{ hang: true }], forks: [[{ hang: true }]] },
      MANAGER_CONFIG,
      { ...sandboxEnv(), [GEMINI_BASE_URL]: `http://127.0.0.1:${port}` },
    );

    yield* manager.write(message("What color?", LINE.THIRD, THREAD.B));
    yield* until(() => promptsTo(manager.agy, FORK).length === 1);
    const proxied = manager.agy?.env[GEMINI_BASE_URL] ?? "";
    yield* throughProxy(proxied, JSON.stringify({ systemInstruction: `Conversation ID: ${FORK}` }));

    expect(received).toEqual([
      JSON.stringify({ systemInstruction: `Conversation ID: ${FAKE_SESSION}` }),
    ]);
  }),
);

const LONG_REPLY = Array.from({ length: 200 }, (_, line) => `Line ${line} is blue.`).join("\n");

const LONG_ORDERS = Array.from(
  { length: 10 },
  (_, order) => `Order ${order}: ${"blue ".repeat(80)}.`,
);

const HANDED_TO_AGENT = LONG_ORDERS.map((words, order) => ({
  sessionUpdate: "tool_call",
  toolCallId: `5beca05f-0000-4000-8000-0000000001${order}0`,
  name: "mcp_team_message_agent",
  status: "in_progress",
  rawInput: { agentId: "7b0f5f3e", text: words, toolSummary: "tell the agent" },
}));

function textOfPrompt(words: string | undefined): string {
  return JSON.parse(words ?? "{}").prompt?.[0]?.text ?? "";
}

it.effect(
  "ends the Manager's next turn's prompt with all its fork was asked, replied and did, once",
  () =>
    Effect.gen(function* () {
      const gate = yield* Deferred.make<void>();

      const manager = yield* managerAtWork({
        working: [{ gate }, {}, {}],
        forks: [
          [
            {
              updates: [
                { ...FORK_REPLY, rawInput: { ...FORK_REPLY.rawInput, text: LONG_REPLY } },
                ...HANDED_TO_AGENT,
              ],
            },
          ],
        ],
      });

      yield* manager.write(message("What color?", LINE.THIRD, THREAD.B));
      yield* until(() => postedOf(manager.service.applied, FORK_REPLY.sessionUpdate).length === 11);
      yield* Deferred.succeed(gate, undefined);
      yield* until(() => manager.idles() === 2);
      yield* manager.write(message("Thanks.", LINE.FOURTH, THREAD.B));
      yield* until(() => manager.idles() === 3);
      yield* manager.write(message("Next.", "10000000-0000-4000-8000-000000000005", THREAD.B));
      yield* until(() => manager.idles() === 4);

      const [, , reconciled, after] = promptsTo(manager.agy, FAKE_SESSION).map(textOfPrompt);
      expect(reconciled).toBe(
        [
          "Thanks.",
          "",
          `<parallel_answer thread="${THREAD.B}">`,
          "While you were at work on another thread, a copy of you answered this message. It is answered: do not answer it again.",
          "The message:",
          "What color?",
          "",
          "Your reply:",
          LONG_REPLY,
          "",
          "What else you did:",
          ...LONG_ORDERS.map((words) => `- message_agent {"agentId":"7b0f5f3e","text":"${words}"}`),
          "</parallel_answer>",
        ].join("\n"),
      );
      expect(after).toBe("Next.");
    }),
);

it.effect("tells the Manager which of its fork's calls failed, its reply among them", () =>
  Effect.gen(function* () {
    const gate = yield* Deferred.make<void>();
    const [order] = HANDED_TO_AGENT;

    const failing = (toolCallId: string | undefined): Schema.Json => ({
      sessionUpdate: "tool_call_update",
      toolCallId: toolCallId ?? "",
      status: "failed",
    });

    const manager = yield* managerAtWork({
      working: [{ gate }, {}],
      forks: [
        [
          {
            updates: [
              FORK_REPLY,
              failing(FORK_REPLY.toolCallId),
              ...HANDED_TO_AGENT.slice(0, 2),
              failing(order?.toolCallId),
              said("It would not send.", "step-4"),
            ],
          },
        ],
      ],
    });

    yield* manager.write(message("What color?", LINE.THIRD, THREAD.B));
    yield* until(() => postedOf(manager.service.applied, "tool_call_update").length === 2);
    yield* Deferred.succeed(gate, undefined);
    yield* until(() => manager.idles() === 2);
    yield* manager.write(message("Thanks.", LINE.FOURTH, THREAD.A));
    yield* until(() => manager.idles() === 3);

    expect(textOfPrompt(promptsTo(manager.agy, FAKE_SESSION).at(-1))).toBe(
      [
        "Thanks.",
        "",
        `<parallel_answer thread="${THREAD.B}">`,
        "While you were at work on another thread, a copy of you took this message, but its reply failed to send. Read the thread, and answer it if it has no answer yet.",
        "The message:",
        "What color?",
        "",
        "What else you did:",
        `- message_agent {"agentId":"7b0f5f3e","text":"${LONG_ORDERS[1]}"}`,
        "",
        "What you tried that failed:",
        `- chat_send {"text":"It is blue.","thread_ts":"${THREAD.B}"}`,
        `- message_agent {"agentId":"7b0f5f3e","text":"${LONG_ORDERS[0]}"}`,
        "</parallel_answer>",
      ].join("\n"),
    );
  }),
);

it.effect("tells a fork's message to another thread apart from its reply", () =>
  Effect.gen(function* () {
    const gate = yield* Deferred.make<void>();
    const elsewhere = { text: "Blue it is, all.", thread: "new" };

    const manager = yield* managerAtWork({
      working: [{ gate }, {}],
      forks: [
        [
          {
            updates: [
              FORK_REPLY,
              {
                ...FORK_REPLY,
                toolCallId: "5beca05f-0000-4000-8000-000000000010",
                rawInput: elsewhere,
              },
            ],
          },
        ],
      ],
    });

    yield* manager.write(message("What color?", LINE.THIRD, THREAD.B));
    yield* until(() => postedOf(manager.service.applied, FORK_REPLY.sessionUpdate).length === 2);
    yield* Deferred.succeed(gate, undefined);
    yield* until(() => manager.idles() === 2);
    yield* manager.write(message("Thanks.", LINE.FOURTH, THREAD.A));
    yield* until(() => manager.idles() === 3);

    expect(textOfPrompt(promptsTo(manager.agy, FAKE_SESSION).at(-1))).toContain(
      `Your reply:\nIt is blue.\n\nWhat else you did:\n- chat_send ${JSON.stringify(elsewhere)}\n`,
    );
  }),
);

it.effect("tells the next launch what a fork did where this one ends before its next turn", () =>
  Effect.gen(function* () {
    const env = sandboxEnv();

    const manager = yield* managerAtWork(
      { working: [{ hang: true }], forks: [[FORK_TURN, { hang: true }]] },
      MANAGER_CONFIG,
      env,
    );

    yield* manager.write(message("What color?", LINE.THIRD, THREAD.B));
    yield* manager.write(message("And the size?", LINE.FOURTH, THREAD.B));
    yield* until(() => promptsTo(manager.agy, FORK).length === 2);
    yield* manager.write({ type: INPUT_LINE.STOP });
    expect(yield* Fiber.join(manager.run)).toBe(RUNNER_END.STOPPED);

    const next = yield* launch(
      [{ sessions: [FAKE_SESSION], replay: [said("Ready.", "step-1")], prompts: [{}] }],
      fakeService(),
      env,
    );

    yield* next.write({ ...CONFIG, manager: true, session: FAKE_SESSION });
    yield* next.write(message("Go on.", LINE.FIRST, THREAD.A));
    yield* Fiber.join(next.run);

    const prompt = textOfPrompt(promptsTo(next.agy.spawned[0], FAKE_SESSION)[0]);
    const [answered, cutOff] = prompt.split("<parallel_answer ").slice(1);
    expect(answered).toContain("It is answered");
    expect(answered).toContain("It is blue.");
    expect(cutOff).toContain("was cut off before it finished");
    expect(cutOff).toContain("And the size?");
  }),
);

it.effect("tells the next launch what a fork did where the prompt that carried it failed", () =>
  Effect.gen(function* () {
    const env = sandboxEnv();
    const gate = yield* Deferred.make<void>();

    const manager = yield* managerAtWork(
      {
        working: [{ gate }, { error: { code: -32603, message: "no answer" } }],
        forks: [[FORK_TURN]],
      },
      MANAGER_CONFIG,
      env,
    );

    yield* manager.write(message("What color?", LINE.THIRD, THREAD.B));
    yield* until(() => postedOf(manager.service.applied, FORK_REPLY.sessionUpdate).length === 1);
    yield* Deferred.succeed(gate, undefined);
    yield* until(() => manager.idles() === 2);
    yield* manager.write(message("Thanks.", LINE.FOURTH, THREAD.A));
    expect(yield* Fiber.join(manager.run)).toBe(RUNNER_END.FAILED);

    const next = yield* launch([{ sessions: [FAKE_SESSION], prompts: [{}] }], fakeService(), env);
    yield* next.write({ ...CONFIG, manager: true, session: FAKE_SESSION });
    yield* next.write(message("Go on.", LINE.FIRST, THREAD.A));
    yield* Fiber.join(next.run);

    expect(textOfPrompt(promptsTo(next.agy.spawned[0], FAKE_SESSION)[0])).toContain("It is blue.");
  }),
);

it.effect("hands a failed fork's message back with what the fork had done and begun", () =>
  Effect.gen(function* () {
    const [order] = HANDED_TO_AGENT;

    const completed = {
      sessionUpdate: "tool_call_update",
      toolCallId: order?.toolCallId ?? "",
      status: "completed",
    };

    const manager = yield* managerAtWork({
      working: [{ hang: true }, {}],
      forks: [
        [{ updates: [...HANDED_TO_AGENT.slice(0, 1), completed, FORK_REPLY], error: NO_ANSWER }],
      ],
    });

    yield* manager.write(message("What color?", LINE.THIRD, THREAD.B));
    yield* until(() => manager.idles() === 2);

    const handed = textOfPrompt(promptsTo(manager.agy, FAKE_SESSION).at(-1));
    expect(handed).toMatch(/^What color\?/u);
    expect(handed).toContain("was cut off before it finished");
    expect(handed).toContain("What else you did:\n- message_agent ");
    expect(handed).toContain(
      `What was still under way, and may have gone through:\n- chat_send {"text":"It is blue."`,
    );
    expect(handed).not.toContain("Your reply:");
  }),
);

it.effect("does not tell a failed fork's own words as its reply", () =>
  Effect.gen(function* () {
    const manager = yield* managerAtWork({
      working: [{ hang: true }, {}],
      forks: [[{ updates: [said("The model is overloaded.", "step-4")], error: NO_ANSWER }]],
    });

    yield* manager.write(message("What color?", LINE.THIRD, THREAD.B));
    yield* until(() => manager.idles() === 2);

    const handed = textOfPrompt(promptsTo(manager.agy, FAKE_SESSION).at(-1));
    expect(handed).toContain("was cut off before it finished");
    expect(handed).not.toContain("The model is overloaded.");
  }),
);

it.effect("tells the next launch what a failed fork did where its hand-back failed too", () =>
  Effect.gen(function* () {
    const env = sandboxEnv();

    const manager = yield* managerAtWork(
      {
        working: [{ hang: true }, { error: NO_ANSWER }],
        forks: [[{ updates: [FORK_REPLY], error: NO_ANSWER }]],
      },
      MANAGER_CONFIG,
      env,
    );

    yield* manager.write(message("What color?", LINE.THIRD, THREAD.B));
    expect(yield* Fiber.join(manager.run)).toBe(RUNNER_END.FAILED);

    const next = yield* launch([{ sessions: [FAKE_SESSION], prompts: [{}] }], fakeService(), env);
    yield* next.write({ ...CONFIG, manager: true, session: FAKE_SESSION });
    yield* next.write(message("Go on.", LINE.FIRST, THREAD.A));
    yield* Fiber.join(next.run);

    const told = textOfPrompt(promptsTo(next.agy.spawned[0], FAKE_SESSION)[0]);
    expect(told).toContain("was cut off before it finished");
    expect(told).toContain("What color?");
    expect(told).toContain("It is blue.");
  }),
);

it.effect("keeps a thread with its fork while the fork works, though a record of it was told", () =>
  Effect.gen(function* () {
    const [mainGate, forkGate] = [yield* Deferred.make<void>(), yield* Deferred.make<void>()];

    const manager = yield* managerAtWork({
      working: [{ gate: mainGate }, { hang: true }, {}],
      forks: [[FORK_TURN, { gate: forkGate }, {}]],
    });

    yield* manager.write(message("What color?", LINE.THIRD, THREAD.B));
    yield* manager.write(message("And the size?", LINE.FOURTH, THREAD.B));
    yield* until(() => promptsTo(manager.agy, FORK).length === 2);
    yield* Deferred.succeed(mainGate, undefined);
    yield* until(() => postedOf(manager.service.applied, GEMINI_EVENT.PROMPT_ENDED).length === 2);
    yield* manager.write(message("Go on.", "10000000-0000-4000-8000-000000000005", THREAD.A));
    yield* until(() => promptsTo(manager.agy, FAKE_SESSION).length === 3);
    yield* manager.write(
      message("And the shape?", "10000000-0000-4000-8000-000000000006", THREAD.B),
    );
    yield* manager.write(message("Then stop.", "10000000-0000-4000-8000-000000000007", THREAD.A));
    yield* until(() => promptsTo(manager.agy, FAKE_SESSION).length === 4);
    yield* Deferred.succeed(forkGate, undefined);
    yield* until(() => manager.idles() === 2);

    expect(promptsTo(manager.agy, FAKE_SESSION)[2]).toContain("It is blue.");
    expect(promptsTo(manager.agy, FAKE_SESSION)[3]).toContain("Then stop.");
    expect(promptsTo(manager.agy, FORK).at(-1)).toContain("And the shape?");
  }),
);
