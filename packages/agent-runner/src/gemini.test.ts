/**
 * gemini.test.ts -- one Gemini launch of the runner against a scripted `agy acp` (`testing/fake-agy.ts`) and a fake service: `agy` installed and spawned on the launch's key with no other credential, or on the plan's sign-in with no key at all, a conversation made on the agent's model or loaded from `agy`'s own, messages as prompts with a tool call and usage, a message mid-turn as the next prompt, compactions asked mid-turn as one, a warm launch's stdin closed mid-turn, an ask held for the member, Stop as a cancel, and silence.
 */

import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "@effect/vitest";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { type Cause, Effect, Fiber, Layer, Queue, type Schema, Stream } from "effect";
import { TestClock } from "effect/testing";
import { afterEach } from "vitest";
import { agyPath } from "./agy-install.js";
import {
  APPROVAL_BY,
  APPROVAL_DECISION,
  GEMINI_EVENT,
  GEMINI_PLAN_SIGNED_OUT_DETAIL,
  GEMINI_SESSION_LOST_DETAIL,
  GEMINI_SESSION_UPDATE,
  GEMINI_SILENT_DETAIL,
  GEMINI_UNANSWERED,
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

/** In the cloud's sandbox this is the launch's placeholder, the key itself set at its firewall, which the runner reads alike. */
const GEMINI_KEY = "gemini-api-key-for-tests";
const EVENTS_URL = "https://app.test/runner/events";
const MCP_URL = "https://app.test/runner/mcp";
const FIRST_SEQUENCE = 31;
const INSTRUCTIONS = "You are a Vespin coding agent.";

const homes: string[] = [];

afterEach(() => {
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
});

/** A launch in the cloud's sandbox, which names no place, in a home of the test's own. */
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
};

const LINE = {
  FIRST: "10000000-0000-4000-8000-000000000001",
  SECOND: "10000000-0000-4000-8000-000000000002",
  THIRD: "10000000-0000-4000-8000-000000000003",
} as const;

/** A message line as the service writes it. */
function message(text: string, uuid: string): InputLine {
  return { type: INPUT_LINE.MESSAGE, uuid, content: [{ type: "text", text }] };
}

/** A shell call as `agy` 1.5.21 described one in STAG-7965. */
const RUN_COMMAND = {
  toolCallId: "5beca05f-0000-4000-8000-000000000001",
  name: "run_command",
  kind: "execute",
  status: "pending",
  title: "pnpm test",
  rawInput: { CommandLine: "pnpm test", WaitMsBeforeAsync: 2000, toolSummary: "run tests" },
};

/** A turn as `agy` streams one: a thought, the shell call run and ended, and words. */
const RECORDED_TURN: readonly Schema.Json[] = [
  { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Run the tests." } },
  { sessionUpdate: "tool_call", ...RUN_COMMAND, status: "in_progress" },
  { sessionUpdate: "tool_call_update", toolCallId: RUN_COMMAND.toolCallId, status: "completed" },
  { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "All green." } },
];

/**
 * Google's 429 as `agy` would fail a prompt on it: the Gemini API's
 * `RESOURCE_EXHAUSTED` in the words its Go SDK gives an API error, under
 * JSON-RPC's internal error. Unverified against `agy` on a real key
 * (STAG-7965 deferred its 429s); read from Google's documentation.
 */
const QUOTA_REFUSAL = {
  code: -32603,
  message:
    "Error 429, Message: You exceeded your current quota, please check your plan and billing details., Status: RESOURCE_EXHAUSTED, Details: []",
} as const;

/** The fake events route these launches post to, which settles `seen` once a message applied holds `watchFor`. */
function fakeService(watchFor?: string) {
  return makeFakeService({ url: EVENTS_URL, firstSequence: FIRST_SEQUENCE, watchFor });
}

/** One launch over stdin lines the test writes, against a fake `agy` and a fake service. */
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

/** Each message applied, in order. */
function messagesOf(events: readonly RunnerEvent[]) {
  return events.map(({ message: posted }) => posted);
}

/** The words of each prompt `agy` was sent, in order. */
function promptWords(prompts: readonly Schema.Json[]): string[] {
  return prompts.map((params) => JSON.stringify(params));
}

it.effect(
  "runs a multi-turn conversation on the key alone: agy installed and spawned without the bearer or another key, the agent's model set, instructions leading the first prompt only, every update and each prompt's usage posted, and the key never posted",
  () =>
    Effect.gen(function* () {
      const service = fakeService(RUNNER_EVENT.IDLE);

      const { agy, write, run, env } = yield* launch(
        [{ prompts: [{ updates: RECORDED_TURN }, { updates: RECORDED_TURN }] }],
        service,
      );

      yield* write({ ...CONFIG, warm: true });
      yield* write(message("Run the tests.", LINE.FIRST));
      // The second message comes while the first prompt goes, so it goes as the next prompt, and the turn is over after it.
      yield* write(message("Again.", LINE.SECOND));
      yield* service.seen;
      // Each of `agy`'s commands runs with the key taken out of its environment.
      assert.match(
        readFileSync(agy.spawned[0]?.env.BASH_ENV ?? "", "utf8"),
        /^unset GEMINI_API_KEY BASH_ENV$/m,
      );
      yield* write({ type: INPUT_LINE.RETIRE });

      assert.equal(yield* Fiber.join(run), RUNNER_END.IDLED);
      const [process] = agy.spawned;
      assert.ok(!existsSync(process?.env.BASH_ENV ?? ""), "the launch removes its file as it ends");
      // The pinned build is kept by its script, as root, and `agy` run from where it keeps it.
      assert.equal(agy.installs[0]?.slice(0, 3).join(" "), "-n sh -c");
      assert.equal(process?.program, agyPath());
      assert.deepEqual(process?.args, ["acp", "--disable-telemetry"]);
      assert.equal(process?.cwd, CONFIG.cwd);
      assert.equal(process?.env[RUNNER_ENV.GEMINI_API_KEY], GEMINI_KEY);
      assert.equal(process?.env[RUNNER_ENV.BEARER], undefined);
      assert.equal(process?.env[RUNNER_ENV.OPENAI_API_KEY], undefined);
      assert.equal(process?.env.AGY_CLI_DISABLE_AUTO_UPDATE, "1");

      const settings = JSON.parse(
        readFileSync(join(env.HOME ?? "", ".gemini/antigravity-cli/settings.json"), "utf8"),
      );

      assert.equal(settings.modelProvider, "gemini");
      // Our MCP server is handed `agy` over HTTP under the bearer.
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
      assert.deepEqual(receivedParams(process, "session/set_model"), [
        { sessionId: FAKE_SESSION, modelId: "gemini-4-neon-high" },
      ]);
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

      // Every update of each turn is posted as `agy` wrote it, then the prompt's answer with its usage; the turn is over at IDLE.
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
      // A launch on the key in the same home left its provider in agy's settings.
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

      // Where agy reads no sign-in it can use, at its session's open or at a prompt, the launch asks for a new one.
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
  "loads agy's own session, posting none of its replayed history, sets the model again after the load, and leads with no instructions the history already holds",
  () =>
    Effect.gen(function* () {
      const service = fakeService();

      const replay = {
        sessionUpdate: "user_message_chunk",
        content: { type: "text", text: "Earlier words." },
      };

      const { agy, write, run } = yield* launch(
        [{ sessions: ["earlier-session"], replay: [replay], prompts: [{}] }],
        service,
      );

      yield* write({ ...CONFIG, session: "earlier-session" });
      yield* write(message("Go on.", LINE.FIRST));

      assert.equal(yield* Fiber.join(run), RUNNER_END.TURN_ENDED);
      const [process] = agy.spawned;
      const methods = (process?.received ?? []).flatMap((each) => each.method ?? []);
      assert.deepEqual(methods.slice(0, 4), [
        "initialize",
        "session/load",
        "session/set_model",
        "session/prompt",
      ]);
      assert.ok(!promptWords(receivedParams(process, "session/prompt"))[0]?.includes(INSTRUCTIONS));
      assert.ok(!JSON.stringify(service.applied).includes("Earlier words."));
      assert.deepEqual(messagesOf(service.applied)[0], {
        type: GEMINI_EVENT.SESSION,
        sessionId: "earlier-session",
        made: false,
        modelId: "gemini-4-neon-high",
      });
    }),
);

it.effect(
  "takes its first message and ends failed as the session lost, recording no session and sending no prompt, where agy no longer holds the one named",
  () =>
    Effect.gen(function* () {
      const service = fakeService();
      const { agy, write, run } = yield* launch([{ prompts: [{}] }], service);

      yield* write({ ...CONFIG, session: "lost-session" });
      yield* write(message("Go on.", LINE.FIRST));

      assert.equal(yield* Fiber.join(run), RUNNER_END.FAILED);
      const [process] = agy.spawned;
      assert.deepEqual(receivedParams(process, "session/prompt"), []);
      assert.deepEqual(messagesOf(service.applied), [
        {
          type: RUNNER_EVENT.ACCEPTED,
          uuid: LINE.FIRST,
          snapshot: fakeSnapshotOf(CONFIG.cwd, LINE.FIRST),
        },
        {
          type: RUNNER_EVENT.END,
          reason: RUNNER_END.FAILED,
          detail: GEMINI_SESSION_LOST_DETAIL,
        },
      ]);
    }),
);

it.effect(
  "sends messages that came while a prompt went, merged, as the next prompt, on the model a model line named meanwhile",
  () =>
    Effect.gen(function* () {
      const service = fakeService(RUNNER_EVENT.APPROVAL_REQUESTED);

      // Note that the first prompt waits on the member, so the messages come while it goes.
      const { agy, write, run } = yield* launch(
        [{ prompts: [{ permissions: [{ toolCall: RUN_COMMAND }] }, {}] }],
        service,
      );

      yield* write({ ...CONFIG, permissionMode: PERMISSION_MODE.ASK });
      yield* write(message("Run the tests.", LINE.FIRST));
      yield* service.seen;
      yield* write({ type: INPUT_LINE.MODEL, model: "gemini-4-carbon", effort: "low" });

      const asked = messagesOf(service.applied).find(
        (each) => "type" in each && each.type === RUNNER_EVENT.APPROVAL_REQUESTED,
      );

      assert.ok(asked !== undefined && "requestId" in asked);
      yield* write({
        type: INPUT_LINE.APPROVAL,
        requestId: asked.requestId,
        decision: APPROVAL_DECISION.ALLOW,
      });
      yield* write(message("Then lint.", LINE.SECOND));
      yield* write(message("And format.", LINE.THIRD));

      assert.equal(yield* Fiber.join(run), RUNNER_END.TURN_ENDED);
      const [process] = agy.spawned;
      const prompts = promptWords(receivedParams(process, "session/prompt"));
      assert.equal(prompts.length, 2);
      assert.ok(prompts[1]?.includes("Then lint.\\n\\nAnd format."));
      assert.deepEqual(
        receivedParams(process, "session/set_model").map((params) => JSON.stringify(params)),
        [
          JSON.stringify({ sessionId: FAKE_SESSION, modelId: "gemini-4-neon-high" }),
          JSON.stringify({ sessionId: FAKE_SESSION, modelId: "gemini-4-carbon-low" }),
        ],
      );

      const accepted = messagesOf(service.applied).flatMap((each) =>
        "type" in each && each.type === RUNNER_EVENT.ACCEPTED ? [each.uuid] : [],
      );

      assert.deepEqual(accepted, [LINE.FIRST, LINE.SECOND, LINE.THIRD]);
    }),
);

it.effect(
  "in Ask, runs a read unasked and holds a shell call for the member, answering agy with the option the member chose",
  () =>
    Effect.gen(function* () {
      const service = fakeService(RUNNER_EVENT.APPROVAL_REQUESTED);

      const read = {
        toolCallId: "read-1",
        name: "read_file",
        kind: "read",
        title: "File ../secret/x.txt",
        locations: [{ path: "/vercel/sandbox/secret/x.txt" }],
        rawInput: { Path: "/vercel/sandbox/secret/x.txt" },
      };

      const { agy, write, run } = yield* launch(
        [{ prompts: [{ permissions: [{ toolCall: read }, { toolCall: RUN_COMMAND }] }] }],
        service,
      );

      yield* write({ ...CONFIG, permissionMode: PERMISSION_MODE.ASK });
      yield* write(message("Run the tests.", LINE.FIRST));
      yield* service.seen;

      const asks = messagesOf(service.applied).filter(
        (each) => "type" in each && each.type === RUNNER_EVENT.APPROVAL_REQUESTED,
      );

      assert.equal(asks.length, 1);
      const [ask] = asks;
      assert.ok(ask !== undefined && "requestId" in ask && "input" in ask);
      assert.equal(ask.toolUseId, RUN_COMMAND.toolCallId);
      assert.equal(ask.title, "pnpm test");
      assert.equal(ask.input.CommandLine, "pnpm test");
      yield* write({
        type: INPUT_LINE.APPROVAL,
        requestId: ask.requestId,
        decision: APPROVAL_DECISION.DENY,
      });

      assert.equal(yield* Fiber.join(run), RUNNER_END.TURN_ENDED);
      const [process] = agy.spawned;
      const answers = (process?.received ?? []).filter((each) => each.method === undefined);
      assert.deepEqual(
        answers.map((each) => each.result),
        [
          { outcome: { outcome: "selected", optionId: "allow" } },
          { outcome: { outcome: "selected", optionId: "deny" } },
        ],
      );
      assert.deepEqual(
        messagesOf(service.applied).find(
          (each) => "type" in each && each.type === RUNNER_EVENT.APPROVAL_RESOLVED,
        ),
        {
          type: RUNNER_EVENT.APPROVAL_RESOLVED,
          requestId: ask.requestId,
          decision: APPROVAL_DECISION.DENY,
          by: APPROVAL_BY.MEMBER,
        },
      );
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

it.effect("stops a prompt going by canceling it, its ask withdrawn, and ends as stopped", () =>
  Effect.gen(function* () {
    const service = fakeService(RUNNER_EVENT.APPROVAL_REQUESTED);

    const { agy, write, run } = yield* launch(
      [{ prompts: [{ permissions: [{ toolCall: RUN_COMMAND }] }] }],
      service,
    );

    yield* write({ ...CONFIG, permissionMode: PERMISSION_MODE.ASK });
    yield* write(message("Run the tests.", LINE.FIRST));
    yield* service.seen;
    yield* write({ type: INPUT_LINE.STOP, launch: FIRST_SEQUENCE });

    assert.equal(yield* Fiber.join(run), RUNNER_END.STOPPED);
    const [process] = agy.spawned;
    assert.deepEqual(receivedParams(process, "session/cancel"), [{ sessionId: FAKE_SESSION }]);
    const answers = (process?.received ?? []).filter((each) => each.method === undefined);
    assert.deepEqual(
      answers.map((each) => each.result),
      [{ outcome: { outcome: "cancelled" } }],
    );
  }),
);

it.effect(
  "ends a prompt that hears nothing for Gemini's silence bound as failed, canceling it, and not a moment before",
  () =>
    Effect.gen(function* () {
      const service = fakeService(RUNNER_EVENT.ACCEPTED);
      const { agy, write, run } = yield* launch([{ prompts: [{ hang: true }] }], service);

      yield* write(CONFIG);
      yield* write(message("Run the tests.", LINE.FIRST));
      yield* service.seen;
      // Note that a millisecond short of Gemini's own bound, past every other harness's, the prompt still goes.
      yield* TestClock.adjust(GEMINI_UNANSWERED.SILENCE_MS - 1);
      assert.deepEqual(receivedParams(agy.spawned[0], "session/cancel"), []);
      yield* TestClock.adjust(1);

      assert.equal(yield* Fiber.join(run), RUNNER_END.FAILED);
      const last = messagesOf(service.applied).at(-1);
      assert.deepEqual(last, {
        type: RUNNER_EVENT.END,
        reason: RUNNER_END.FAILED,
        detail: GEMINI_SILENT_DETAIL,
      });
      // The canceled prompt's answer is awaited, so it is posted before the launch's last event.
      assert.deepEqual(messagesOf(service.applied).at(-2), {
        type: GEMINI_EVENT.PROMPT_ENDED,
        sessionId: FAKE_SESSION,
        stopReason: "cancelled",
      });
      assert.equal(receivedParams(agy.spawned[0], "session/cancel").length, 1);
    }),
);

it.effect(
  "ends a prompt agy fails on Google's quota refusal as failed, with agy's words whole, which the service reads as the key's limit",
  () =>
    Effect.gen(function* () {
      const service = fakeService();
      const { write, run } = yield* launch([{ prompts: [{ error: QUOTA_REFUSAL }] }], service);

      yield* write(CONFIG);
      yield* write(message("Run the tests.", LINE.FIRST));

      assert.equal(yield* Fiber.join(run), RUNNER_END.FAILED);
      assert.deepEqual(messagesOf(service.applied).at(-1), {
        type: RUNNER_EVENT.END,
        reason: RUNNER_END.FAILED,
        detail: QUOTA_REFUSAL.message,
      });
    }),
);

it.effect(
  "compacts the conversation with agy's own /compact once the prompt going is answered, a prompt of its own, whose answer is marked a compaction",
  () =>
    Effect.gen(function* () {
      const service = fakeService();
      const { agy, write, run } = yield* launch([{ prompts: [{}, {}] }], service);

      yield* write(CONFIG);
      yield* write(message("Run the tests.", LINE.FIRST));

      // Two compactions asked while the prompt goes are one, each said taken.
      for (const uuid of [LINE.SECOND, LINE.THIRD]) {
        yield* write({
          type: INPUT_LINE.MESSAGE,
          uuid,
          content: [{ type: "text", text: "/compact" }],
          compact: true,
        });
      }

      assert.equal(yield* Fiber.join(run), RUNNER_END.TURN_ENDED);
      const prompts = receivedParams(agy.spawned[0], "session/prompt");
      assert.equal(prompts.length, 2);
      assert.deepEqual(prompts[1], {
        sessionId: FAKE_SESSION,
        prompt: [{ type: "text", text: "/compact" }],
      });

      const marks = messagesOf(service.applied).flatMap((each) =>
        "type" in each && each.type === GEMINI_EVENT.PROMPT_ENDED
          ? ["compact" in each && each.compact === true]
          : [],
      );

      assert.deepEqual(marks, [false, true]);

      const accepted = messagesOf(service.applied).flatMap((each) =>
        "type" in each && each.type === RUNNER_EVENT.ACCEPTED ? [each.uuid] : [],
      );

      assert.deepEqual(accepted, [LINE.FIRST, LINE.SECOND, LINE.THIRD]);
    }),
);

it.effect(
  "ends a warm launch whose stdin closed while its last prompt went once that prompt is answered, posting no IDLE",
  () =>
    Effect.gen(function* () {
      const service = fakeService();
      const { write, close, run } = yield* launch([{ prompts: [{}] }], service);

      yield* write({ ...CONFIG, warm: true });
      yield* write(message("Run the tests.", LINE.FIRST));
      yield* close;

      assert.equal(yield* Fiber.join(run), RUNNER_END.TURN_ENDED);
      assert.ok(
        !messagesOf(service.applied).some(
          (each) => "type" in each && each.type === RUNNER_EVENT.IDLE,
        ),
      );
    }),
);

it.effect.each([
  ["hands a message's picture to agy where it takes pictures", true, 1],
  ["leaves a message's picture out where agy takes none", false, 0],
] as const)("%s", ([_case, images, pictures]) =>
  Effect.gen(function* () {
    const service = fakeService();
    const { agy, write, run } = yield* launch([{ images, prompts: [{}] }], service);

    yield* write(CONFIG);
    yield* write({
      type: INPUT_LINE.MESSAGE,
      uuid: LINE.FIRST,
      content: [
        { type: "text", text: "What is this?" },
        {
          type: "image",
          source: { type: "base64", media_type: "image/png", data: "iVBORw0KGgo=" },
        },
      ],
    });

    assert.equal(yield* Fiber.join(run), RUNNER_END.TURN_ENDED);
    const [params] = receivedParams(agy.spawned[0], "session/prompt");
    const sent = JSON.stringify(params);
    assert.equal(
      sent.includes('{"type":"image","data":"iVBORw0KGgo=","mimeType":"image/png"}'),
      pictures === 1,
    );
  }),
);

it.effect(
  "ends a launch whose install of agy stalls as failed, saying why, rather than holding it",
  () =>
    Effect.gen(function* () {
      const service = fakeService();
      const { agy, write, run } = yield* launch([], service, sandboxEnv(), { stalls: true });

      yield* write(CONFIG);
      yield* write(message("Run the tests.", LINE.FIRST));
      yield* agy.installing;
      yield* TestClock.adjust("5 minutes");

      assert.equal(yield* Fiber.join(run), RUNNER_END.FAILED);
      assert.equal(agy.spawned.length, 0);
      const last = messagesOf(service.applied).at(-1);
      assert.ok(
        last !== undefined &&
          "detail" in last &&
          last.detail?.startsWith("agy could not be installed"),
      );
    }),
);
