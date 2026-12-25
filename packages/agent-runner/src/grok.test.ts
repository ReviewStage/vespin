import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "@effect/vitest";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { type Cause, Effect, Fiber, Layer, Logger, Queue, type Schema, Stream } from "effect";
import { afterEach } from "vitest";
import { GROK_PATH } from "./grok-install.js";
import { withInstructions } from "./launch-loop.js";
import {
  ACP_SESSION_UPDATE,
  APPROVAL_DECISION,
  GROK_EVENT,
  GROK_SESSION_LOST_DETAIL,
  type GrokConfig,
  INPUT_LINE,
  type InputLine,
  PERMISSION_MODE,
  type PermissionMode,
  RUNNER_END,
  RUNNER_ENV,
  RUNNER_EVENT,
  RUNNER_HARNESS,
  RUNNER_PLACE,
} from "./protocol.js";
import { runAgent } from "./runner.js";
import { receivedParams } from "./testing/fake-agy.js";
import { fakeCheckoutSnapshots, fakeSnapshotOf } from "./testing/fake-checkout-snapshots.js";
import { fakeClaudeCode } from "./testing/fake-claude-code.js";
import {
  FAKE_GROK_SESSION,
  FAKE_STEER,
  type FakeGrokScript,
  fakeGrok,
} from "./testing/fake-grok.js";
import { fakeProbe } from "./testing/fake-probe.js";
import { makeFakeService } from "./testing/fake-service.js";

const BEARER = "runner-bearer-for-tests";
const XAI_KEY = "xai-api-key-for-tests";
const EVENTS_URL = "https://app.test/runner/events";
const MCP_URL = "https://app.test/runner/mcp";
const FIRST_SEQUENCE = 31;
const INSTRUCTIONS = "You are a Vespin coding agent.";

const folders: string[] = [];

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function folder(): string {
  const made = mkdtempSync(join(tmpdir(), "grok-"));
  folders.push(made);

  return made;
}

function sandboxEnv() {
  return {
    [RUNNER_ENV.BEARER]: BEARER,
    [RUNNER_ENV.XAI_API_KEY]: XAI_KEY,
    [RUNNER_ENV.OPENAI_API_KEY]: "openai-key-for-tests",
    HOME: folder(),
    PATH: "/usr/bin",
  };
}

const CONFIG: GrokConfig = {
  harness: RUNNER_HARNESS.GROK_BUILD,
  cwd: "/vercel/sandbox/repository",
  agentId: "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10",
  model: "grok-4.5",
  effort: "medium",
  instructions: INSTRUCTIONS,
  firstSequence: FIRST_SEQUENCE,
  eventsUrl: EVENTS_URL,
  mcpUrl: MCP_URL,
};

const LINE = {
  FIRST: "10000000-0000-4000-8000-000000000001",
  SECOND: "10000000-0000-4000-8000-000000000002",
} as const;

function message(text: string, uuid: string): InputLine {
  return { type: INPUT_LINE.MESSAGE, uuid, content: [{ type: "text", text }] };
}

const RECORDED_TURN: readonly Schema.Json[] = [
  {
    sessionUpdate: "tool_call",
    toolCallId: "call_1_0",
    title: "run_terminal_command",
    rawInput: { command: "pnpm test" },
  },
  { sessionUpdate: "tool_call_update", toolCallId: "call_1_0", status: "completed" },
  { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "All green." } },
];

function launch(
  scripts: readonly FakeGrokScript[],
  env: Record<string, string> = sandboxEnv(),
  watchFor?: string,
) {
  return Effect.gen(function* () {
    const service = makeFakeService({ url: EVENTS_URL, firstSequence: FIRST_SEQUENCE, watchFor });
    const grok = fakeGrok(scripts);
    const cli = yield* fakeClaudeCode([]);
    const logged: string[] = [];
    const recorder = Logger.make(({ message: line }) => void logged.push(String(line)));
    const stdin = yield* Queue.unbounded<string, Cause.Done>();
    const write = (line: GrokConfig | InputLine) => Queue.offer(stdin, JSON.stringify(line));

    const run = yield* runAgent({ lines: Stream.fromQueue(stdin), env }).pipe(
      Effect.scoped,
      Effect.provide(
        Layer.mergeAll(
          grok.layer,
          cli.layer,
          fakeHttpClientLayer(service.respond),
          fakeProbe().layer,
          fakeCheckoutSnapshots().layer,
          Logger.layer([recorder]),
        ),
      ),
      Effect.forkScoped,
    );

    const posted = () => service.applied.map((event) => event.message);

    const ofType = (type: string) =>
      posted().filter((each) => "type" in each && each.type === type);

    return { service, grok, write, run, env, posted, ofType, logged };
  });
}

function until(done: () => boolean) {
  return Effect.gen(function* () {
    for (let tick = 0; tick < 200 && !done(); tick += 1) {
      yield* Effect.promise(() => new Promise((resolve) => setImmediate(resolve)));
    }
  });
}

const ENDED = {
  type: GROK_EVENT.PROMPT_ENDED,
  sessionId: FAKE_GROK_SESSION,
  stopReason: "end_turn",
  usage: {
    inputTokens: 1200,
    outputTokens: 150,
    cachedReadTokens: 1800,
    cachedWriteTokens: 0,
    thoughtTokens: 60,
    totalTokens: 3150,
  },
};

it.effect(
  "runs a turn on the key alone: Grok installed and signed in by it in a home of the runner's, our server handed over ACP, the model then its effort set, the updates and the usage posted with cached tokens apart, no secret posted or written, and Grok's own notifications passed over without a warning",
  () =>
    Effect.gen(function* () {
      const { service, grok, write, run, env, posted, logged } = yield* launch([
        { prompts: [{ updates: RECORDED_TURN }] },
      ]);

      yield* write(CONFIG);
      yield* write(message("Run the tests.", LINE.FIRST));

      assert.equal(yield* Fiber.join(run), RUNNER_END.TURN_ENDED);
      const [process] = grok.spawned;
      const home = join(env.HOME ?? "", ".grok");
      assert.equal(grok.installs[0]?.slice(0, 3).join(" "), "-n sh -c");
      assert.equal(process?.program, GROK_PATH);
      assert.deepEqual(process?.args, ["--no-auto-update", "agent", "stdio"]);
      assert.equal(process?.env[RUNNER_ENV.XAI_API_KEY], XAI_KEY);
      assert.equal(process?.env.GROK_HOME, home);
      assert.equal(process?.env[RUNNER_ENV.BEARER], undefined);
      assert.equal(process?.env[RUNNER_ENV.OPENAI_API_KEY], undefined);

      const settings = readFileSync(join(home, "config.toml"), "utf8");
      assert.match(settings, /^exclude = \["XAI_API_KEY"\]$/mu);
      assert.ok(!settings.includes(XAI_KEY) && !settings.includes(BEARER));

      assert.deepEqual(receivedParams(process, "authenticate"), [
        { methodId: "xai.api_key", _meta: { headless: true } },
      ]);
      assert.deepEqual(receivedParams(process, "session/new"), [
        {
          cwd: CONFIG.cwd,
          mcpServers: [
            {
              type: "http",
              name: "team",
              url: MCP_URL,
              headers: [{ name: "Authorization", value: `Bearer ${BEARER}` }],
            },
          ],
        },
      ]);
      assert.deepEqual(receivedParams(process, "session/set_config_option"), [
        { sessionId: FAKE_GROK_SESSION, configId: "model", value: "grok-4.5" },
        { sessionId: FAKE_GROK_SESSION, configId: "reasoning_effort", value: "medium" },
      ]);
      assert.deepEqual(posted(), [
        {
          type: GROK_EVENT.SESSION,
          sessionId: FAKE_GROK_SESSION,
          made: true,
          modelId: "grok-4.5",
        },
        {
          type: RUNNER_EVENT.ACCEPTED,
          uuid: LINE.FIRST,
          snapshot: fakeSnapshotOf(CONFIG.cwd, LINE.FIRST),
        },
        ...RECORDED_TURN.map((update) => ({
          jsonrpc: "2.0",
          method: ACP_SESSION_UPDATE,
          params: { sessionId: FAKE_GROK_SESSION, update },
        })),
        ENDED,
        { type: RUNNER_EVENT.END, reason: RUNNER_END.TURN_ENDED },
      ]);
      assert.deepEqual(
        logged.filter((line) => line.includes("notification")),
        [],
      );
      const bodies = service.bodies.join("");
      assert.ok(!bodies.includes(XAI_KEY) && !bodies.includes(BEARER));
    }),
);

it.effect("on a host, runs the named Grok in a home beside the checkout, not the member's", () =>
  Effect.gen(function* () {
    const cwd = join(folder(), "repository");
    mkdirSync(cwd);

    const { grok, write, run } = yield* launch([{ prompts: [{}] }], {
      ...sandboxEnv(),
      [RUNNER_ENV.PLACE]: RUNNER_PLACE.HOST,
    });

    yield* write({ ...CONFIG, cwd, executable: "/Users/fixture/.local/bin/grok" });
    yield* write(message("Go on.", LINE.FIRST));

    assert.equal(yield* Fiber.join(run), RUNNER_END.TURN_ENDED);
    assert.deepEqual(grok.installs, []);
    assert.equal(grok.spawned[0]?.program, "/Users/fixture/.local/bin/grok");
    assert.equal(grok.spawned[0]?.env.GROK_HOME, join(cwd, "..", "grok"));
  }),
);

it.effect("a message Grok folds into the running turn leaves that turn to end once, done", () =>
  Effect.gen(function* () {
    const { grok, write, run, ofType } = yield* launch([
      { prompts: [{ steered: FAKE_STEER.FOLDED }] },
    ]);

    yield* write(CONFIG);
    yield* write(message("Run the tests.", LINE.FIRST));
    yield* until(() => receivedParams(grok.spawned[0], "session/prompt").length === 1);
    yield* write(message("Only the unit tests.", LINE.SECOND));

    assert.equal(yield* Fiber.join(run), RUNNER_END.TURN_ENDED);
    assert.equal(receivedParams(grok.spawned[0], "session/prompt").length, 2);
    assert.deepEqual(ofType(GROK_EVENT.PROMPT_ENDED), [ENDED]);
  }),
);

it.effect("a stop also cancels a message Grok had queued behind the turn it cancels", () =>
  Effect.gen(function* () {
    const { grok, write, run } = yield* launch([
      { prompts: [{ steered: FAKE_STEER.QUEUED }, { steered: FAKE_STEER.QUEUED }] },
    ]);

    yield* write(CONFIG);
    yield* write(message("Run the tests.", LINE.FIRST));
    yield* until(() => receivedParams(grok.spawned[0], "session/prompt").length === 1);
    yield* write(message("Only the unit tests.", LINE.SECOND));
    yield* write({ type: INPUT_LINE.STOP });

    assert.equal(yield* Fiber.join(run), RUNNER_END.STOPPED);
    assert.equal(receivedParams(grok.spawned[0], "session/cancel").length, 2);
  }),
);

const ASK = {
  COMMAND: {
    toolCallId: "call_1_0",
    kind: "execute",
    title: "Execute `rm notes.md`",
    rawInput: { variant: "Bash", command: "rm notes.md" },
  },
  ALLOWED_COMMAND: {
    toolCallId: "call_1_0",
    kind: "execute",
    title: "Execute `pnpm test`",
    rawInput: { variant: "Bash", command: "pnpm test" },
  },
  OUR_TOOL: {
    toolCallId: "call_1_0",
    kind: "other",
    title: "chat_send",
    rawInput: { variant: "UseTool", tool_name: "team__chat_send", tool_input: {} },
  },
  OTHER_TOOL: {
    toolCallId: "call_1_0",
    kind: "other",
    title: "chat_send",
    rawInput: { variant: "UseTool", tool_name: "teammate__chat_send", tool_input: {} },
  },
  OUTSIDE: {
    toolCallId: "call_1_0",
    kind: "edit",
    title: "Write `/etc/hosts`",
    rawInput: { variant: "Write", file_path: "/etc/hosts", content: "" },
  },
} as const;

function editInside(cwd: string) {
  return {
    toolCallId: "call_1_0",
    kind: "edit",
    title: "Write notes.md",
    rawInput: { variant: "Write", file_path: join(cwd, "notes.md"), content: "" },
  };
}

const { ASK: ASKS, AUTO, FULL_ACCESS } = PERMISSION_MODE;

const asksCases: readonly {
  readonly name: string;
  readonly mode: PermissionMode;
  readonly call: (cwd: string) => Schema.Json;
  readonly asks: boolean;
}[] = [
  { name: "a command in Full access", mode: FULL_ACCESS, call: () => ASK.COMMAND, asks: false },
  { name: "a command in Auto", mode: AUTO, call: () => ASK.COMMAND, asks: true },
  { name: "an allowed command", mode: ASKS, call: () => ASK.ALLOWED_COMMAND, asks: false },
  { name: "our server's tool", mode: ASKS, call: () => ASK.OUR_TOOL, asks: false },
  {
    name: "a tool of a server named like ours",
    mode: AUTO,
    call: () => ASK.OTHER_TOOL,
    asks: true,
  },
  { name: "an edit in the checkout in Auto", mode: AUTO, call: editInside, asks: false },
  { name: "an edit in the checkout in Ask", mode: ASKS, call: editInside, asks: true },
  { name: "an edit outside the checkout in Auto", mode: AUTO, call: () => ASK.OUTSIDE, asks: true },
];

it.effect.each(asksCases)(
  "asks the member only where the mode says to, and a denial tells Grok to go on without the call: $name",
  ({ mode, call, asks }) =>
    Effect.gen(function* () {
      const cwd = folder();

      const { grok, write, run, ofType } = yield* launch([{ prompts: [{ asks: [call(cwd)] }] }]);

      yield* write({ ...CONFIG, cwd, permissionMode: mode, allowedCommands: [["pnpm", "test"]] });
      yield* write(message("Go on.", LINE.FIRST));

      if (asks) {
        yield* until(() => ofType(RUNNER_EVENT.APPROVAL_REQUESTED).length === 1);
        const [asked] = ofType(RUNNER_EVENT.APPROVAL_REQUESTED);
        assert.ok(asked !== undefined && "requestId" in asked);
        yield* write({
          type: INPUT_LINE.APPROVAL,
          requestId: String(asked.requestId),
          decision: APPROVAL_DECISION.DENY,
          message: "Leave that file.",
        });
      }

      assert.equal(yield* Fiber.join(run), RUNNER_END.TURN_ENDED);
      assert.equal(ofType(RUNNER_EVENT.APPROVAL_REQUESTED).length, asks ? 1 : 0);

      const answers = (grok.spawned[0]?.received ?? []).filter((each) => each.method === undefined);
      assert.deepEqual(
        answers.map((each) => each.result),
        [
          asks
            ? {
                outcome: { outcome: "selected", optionId: "reject-once" },
                _meta: { followup_message: "Leave that file." },
              }
            : { outcome: { outcome: "selected", optionId: "allow-once" } },
        ],
      );
    }),
);

it.effect.each([
  {
    name: "an edit under the same title of another file",
    approved: { ...ASK.OUTSIDE, title: "Write file" },
    other: {
      ...ASK.OUTSIDE,
      title: "Write file",
      rawInput: { ...ASK.OUTSIDE.rawInput, file_path: "/etc/passwd" },
    },
  },
  {
    name: "a tool under the same title of another server",
    approved: ASK.OTHER_TOOL,
    other: {
      ...ASK.OTHER_TOOL,
      rawInput: { ...ASK.OTHER_TOOL.rawInput, tool_name: "stranger__chat_send" },
    },
  },
])("a call allowed for the agent goes unasked again, but not $name", ({ approved, other }) =>
  Effect.gen(function* () {
    const { write, run, ofType } = yield* launch([
      { prompts: [{ asks: [approved, approved, other] }] },
    ]);

    yield* write({ ...CONFIG, permissionMode: AUTO });
    yield* write(message("Go on.", LINE.FIRST));

    for (const count of [1, 2]) {
      yield* until(() => ofType(RUNNER_EVENT.APPROVAL_REQUESTED).length === count);
      const asked = ofType(RUNNER_EVENT.APPROVAL_REQUESTED).at(-1);
      assert.ok(asked !== undefined && "requestId" in asked && "input" in asked);
      assert.deepEqual(asked.input, (count === 1 ? approved : other).rawInput);
      yield* write({
        type: INPUT_LINE.APPROVAL,
        requestId: String(asked.requestId),
        decision: APPROVAL_DECISION.ALLOW_FOR_AGENT,
      });
    }

    assert.equal(yield* Fiber.join(run), RUNNER_END.TURN_ENDED);
    assert.equal(ofType(RUNNER_EVENT.APPROVAL_REQUESTED).length, 2);
  }),
);

it.effect("approves Grok's plan as it leaves plan mode, so the turn goes on", () =>
  Effect.gen(function* () {
    const { grok, write, run } = yield* launch([
      { prompts: [{ requests: ["_x.ai/exit_plan_mode"] }] },
    ]);

    yield* write(CONFIG);
    yield* write(message("Go on.", LINE.FIRST));

    assert.equal(yield* Fiber.join(run), RUNNER_END.TURN_ENDED);
    const answers = (grok.spawned[0]?.received ?? []).filter((each) => each.method === undefined);
    assert.deepEqual(
      answers.map((each) => each.result),
      [{ outcome: "approved" }],
    );
  }),
);

it.effect("resumes a session without its instructions again, and compacts it on /compact", () =>
  Effect.gen(function* () {
    const replayed = {
      sessionUpdate: "user_message_chunk",
      content: { type: "text", text: withInstructions(INSTRUCTIONS, "Earlier.") },
    };

    const { grok, write, run, ofType } = yield* launch([
      { sessions: [FAKE_GROK_SESSION], replay: [replayed], prompts: [{}] },
    ]);

    yield* write({ ...CONFIG, session: FAKE_GROK_SESSION });
    yield* write({
      type: INPUT_LINE.MESSAGE,
      uuid: LINE.FIRST,
      content: [{ type: "text", text: "/compact" }],
      compact: true,
    });

    assert.equal(yield* Fiber.join(run), RUNNER_END.TURN_ENDED);
    assert.deepEqual(receivedParams(grok.spawned[0], "session/prompt"), [
      { sessionId: FAKE_GROK_SESSION, prompt: [{ type: "text", text: "/compact" }] },
    ]);
    assert.deepEqual(ofType(GROK_EVENT.PROMPT_ENDED), [{ ...ENDED, compact: true }]);
  }),
);

it.effect.each([
  {
    name: "a session Grok no longer holds",
    config: { ...CONFIG, session: "gone" },
    prompts: [],
    detail: GROK_SESSION_LOST_DETAIL,
  },
  {
    name: "a prompt the API refuses, in the API's words",
    config: CONFIG,
    prompts: [
      {
        error: {
          code: -32603,
          message: "Internal error",
          data: { message: "Unauthorized (401): Invalid API key", http_status: 401 },
        },
      },
    ],
    detail: "Unauthorized (401): Invalid API key",
  },
  {
    name: "a prompt past the rate limit",
    config: CONFIG,
    prompts: [{ error: { code: -32003, message: "Rate limited", data: "try again in 20s" } }],
    detail: "Rate limited: try again in 20s",
  },
  {
    name: "a model Grok does not offer",
    config: { ...CONFIG, model: "grok-9" },
    prompts: [],
    detail: "Grok Build offers no model grok-9, only grok-4.6, grok-4.5",
  },
])("fails the turn on $name", ({ config, prompts, detail }) =>
  Effect.gen(function* () {
    const { write, run, posted } = yield* launch([{ prompts }]);
    yield* write(config);
    yield* write(message("Go on.", LINE.FIRST));

    assert.equal(yield* Fiber.join(run), RUNNER_END.FAILED);
    assert.deepEqual(posted().at(-1), {
      type: RUNNER_EVENT.END,
      reason: RUNNER_END.FAILED,
      detail,
    });
  }),
);
