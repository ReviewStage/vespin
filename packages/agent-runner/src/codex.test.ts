import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "@effect/vitest";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { type Cause, Deferred, Effect, Fiber, Layer, Logger, Match, Queue, Stream } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { TestClock } from "effect/testing";
import { vi } from "vitest";
import { CODEX_BUNDLED_MODELS_JSON } from "./codex-protocol/bundled-models.js";
import {
  APPROVAL_DECISION,
  CODEX_EFFORT,
  type CodexConfig,
  GATEWAY_ENV,
  INPUT_LINE,
  type InputLine,
  PERMISSION_MODE,
  RUNNER_END,
  RUNNER_ENV,
  RUNNER_EVENT,
  RUNNER_GATEWAY,
  RUNNER_HARNESS,
  RUNNER_PLACE,
  RUNNER_TOKEN_QUERY,
  RUNNER_TRANSCRIPTS,
} from "./protocol.js";
import { runAgent } from "./runner.js";
import {
  type Exchange,
  fakeAppServer,
  type RecordedMessage,
  received,
  recordedCodexSession,
  recordedExchanges,
  type Script,
  type Spawned,
} from "./testing/fake-app-server.js";
import { fakeCheckoutSnapshots } from "./testing/fake-checkout-snapshots.js";
import { fakeClaudeCode } from "./testing/fake-claude-code.js";
import { fakeProbe } from "./testing/fake-probe.js";
import { ANSWER, canonicalToolsOf, makeFakeService, nativeEvents } from "./testing/fake-service.js";

const BEARER = "runner-bearer-for-tests";
const EVENTS_URL = "https://app.test/runner/events";
const FIRST_SEQUENCE = 11;
const THREAD = "00000000-0000-4000-8000-000000000002";
const OPENAI_API = "https://api.openai.com/v1";
const HANDED_GATEWAY = "http://192.168.1.20:8317/v1";
const WORKSPACE_URL = "https://elsewhere.example.test/v1";

it.effect.each([
  {
    place: "in a sandbox whose workspace names a base URL of its own",
    env: () => ({ ...SANDBOX_ENV, [GATEWAY_ENV.OPENAI_BASE_URL]: WORKSPACE_URL }),
    baseUrl: OPENAI_API,
    kept: WORKSPACE_URL,
  },
  {
    place: "on a host past its gateway",
    env: () => ({ ...ENV, [GATEWAY_ENV.OPENAI_BASE_URL]: "http://gateway.test/v1" }),
    baseUrl: OPENAI_API,
    kept: undefined,
  },
  {
    place: "on a host handed the key's own gateway",
    env: () => ({
      ...ENV,
      [GATEWAY_ENV.OPENAI_BASE_URL]: HANDED_GATEWAY,
      [GATEWAY_ENV.ANTHROPIC_AUTH_TOKEN]: "shell-anthropic-gateway-token",
      [RUNNER_ENV.GATEWAY]: RUNNER_GATEWAY.HANDED,
    }),
    baseUrl: HANDED_GATEWAY,
    kept: HANDED_GATEWAY,
  },
])(
  "on an OpenAI API key, app-server reads it through the provider's env_key at the key's own gateway or OpenAI, never a shell's, takes no shell gateway's token, no command inherits it, no event carries it, and a model line moving to an Ultrafast version runs the next turn on the ultrafast tier its own catalog lists: $place",
  ({ env, baseUrl, kept }) =>
    Effect.gen(function* () {
      const apiKey = "openai-api-key-for-tests";
      const service = fakeService("sleep 600");

      const { spawned, write, run } = yield* launch([STOPPED], service, {
        ...env(),
        [RUNNER_ENV.OPENAI_API_KEY]: apiKey,
      });

      yield* write({ ...CONFIG, model: "gpt-6.1-sol", fast: true });
      yield* write({ type: INPUT_LINE.MODEL, fast: true, ultrafast: true });
      yield* write(message("Run sleep 600.", LINE.FIRST));
      yield* service.seen;
      const catalogPath = JSON.parse(override(spawned[0], "model_catalog_json") ?? '""');
      const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
      const bundled = JSON.parse(CODEX_BUNDLED_MODELS_JSON);
      assert.deepEqual(
        catalog.models.map((model: { slug: string }) => model.slug),
        bundled.models.map((model: { slug: string }) => model.slug),
      );
      const sol = catalog.models.find((model: { slug: string }) => model.slug === "gpt-6.1-sol");
      assert.ok(sol.service_tiers.some((tier: { id: string }) => tier.id === "ultrafast"));
      yield* write({ type: INPUT_LINE.STOP });

      assert.equal(yield* Fiber.join(run), RUNNER_END.STOPPED);
      assert.ok(!existsSync(catalogPath), "the launch removes its catalog as it ends");
      const [process] = spawned;
      const overrides = (process?.args ?? []).filter((_, index, args) => args[index - 1] === "-c");
      assert.deepEqual(
        overrides.filter((each) => each.startsWith("model_provider")),
        [
          'model_provider="openai_api_key"',
          'model_providers.openai_api_key.name="OpenAI API key"',
          `model_providers.openai_api_key.base_url="${baseUrl}"`,
          'model_providers.openai_api_key.env_key="OPENAI_API_KEY"',
          'model_providers.openai_api_key.wire_api="responses"',
          "model_providers.openai_api_key.requires_openai_auth=false",
          "model_providers.openai_api_key.supports_websockets=false",
        ],
      );
      assert.ok(
        overrides.includes(
          'shell_environment_policy.exclude=["APP_RUNNER_TOKEN", "OPENAI_API_KEY"]',
        ),
      );
      assert.ok(overrides.every((each) => !each.startsWith("openai_base_url")));
      assert.equal(process?.env[GATEWAY_ENV.OPENAI_BASE_URL], kept);
      assert.equal(process?.env[GATEWAY_ENV.ANTHROPIC_AUTH_TOKEN], undefined);
      assert.ok(overrides.includes("features.fast_mode=true"));
      assert.ok(overrides.includes("features.ultrafast_mode=true"));
      assert.equal(received(process, "turn/start")[0]?.serviceTier, "ultrafast");
      assert.equal(process?.env[RUNNER_ENV.OPENAI_API_KEY], apiKey);
      assert.equal(
        process?.env[RUNNER_ENV.BEARER],
        BEARER,
        "codex's MCP servers read the bearer here",
      );
      assert.ok(!(process?.args ?? []).join(" ").includes(apiKey));
      assert.ok(!JSON.stringify(service.applied).includes(apiKey));
    }),
);

const TOKEN_URL = "https://app.test/api/agents/runner-token";

const ENV = {
  [RUNNER_ENV.BEARER]: BEARER,
  [RUNNER_ENV.PLACE]: RUNNER_PLACE.HOST,
  CODEX_HOME: "/home/agent/.codex",
  PATH: "/usr/bin",
};

const SANDBOX_ENV = {
  [RUNNER_ENV.BEARER]: BEARER,
  CODEX_HOME: "/home/agent/.codex",
  PATH: "/usr/bin",
};

const CONFIG: CodexConfig = {
  harness: RUNNER_HARNESS.CODEX,
  cwd: "/srv/agent-probe-repo",
  agentId: "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10",
  executable: "/opt/agent-codex/bin/codex",
  model: "gpt-5.5",
  effort: CODEX_EFFORT.HIGH,
  developerInstructions: "You are a Vespin coding agent.",
  firstSequence: FIRST_SEQUENCE,
  eventsUrl: EVENTS_URL,
  mcpUrl: "https://app.test/runner/mcp",
  mcpToolTimeoutSeconds: 800,
  integrations: [{ name: "linear", url: "https://app.test/runner/mcp/integrations/linear" }],
  tokenUrl: TOKEN_URL,
};

function message(text: string, uuid?: string): InputLine {
  const line = { type: INPUT_LINE.MESSAGE, content: [{ type: "text" as const, text }] };

  return uuid === undefined ? line : { ...line, uuid };
}

const FIRST = recordedExchanges("first");

const RESUMED = recordedExchanges("resumed");

function exchange(exchanges: readonly Exchange[], index: number): Exchange {
  const found = exchanges[index];

  if (found === undefined) throw new Error(`the recording has no exchange ${index}`);

  return found;
}

const OPEN = [exchange(FIRST, 0), exchange(FIRST, 1), exchange(FIRST, 2)];
const RESUME = [exchange(RESUMED, 0), exchange(RESUMED, 1), exchange(RESUMED, 2)];

const STOPPED: Script = { exchanges: [...OPEN, exchange(FIRST, 5), exchange(FIRST, 6)] };

const RESUMED_TURN = exchange(RESUMED, 3);

const LINE = {
  FIRST: "6b1f5d0c-3a51-4c56-9d0e-2f1c4b7a8e01",
  STEERED: "6b1f5d0c-3a51-4c56-9d0e-2f1c4b7a8e02",
} as const;

function launch(
  scripts: readonly Script[],
  service: ReturnType<typeof makeFakeService>,
  env: Record<string, string> = ENV,
  extra: {
    readonly http?: Layer.Layer<HttpClient.HttpClient>;
    readonly probe?: ReturnType<typeof fakeProbe>;
    readonly changed?: boolean;
  } = {},
) {
  return Effect.gen(function* () {
    const server = fakeAppServer(scripts);
    const claude = yield* fakeClaudeCode([]);
    const probe = extra.probe ?? fakeProbe();
    const logged: string[] = [];

    const recorder = Logger.make(({ message: logMessage }) => {
      logged.push(JSON.stringify(logMessage));
    });

    const stdin = yield* Queue.unbounded<string, Cause.Done>();
    const write = (line: CodexConfig | InputLine) => Queue.offer(stdin, JSON.stringify(line));

    const run = yield* runAgent({ lines: Stream.fromQueue(stdin), env }).pipe(
      Effect.scoped,
      Effect.provide(
        Layer.mergeAll(
          server.layer,
          extra.http ?? service.layer,
          claude.layer,
          probe.layer,
          fakeCheckoutSnapshots(false, extra.changed === true).layer,
          Logger.layer([recorder]),
        ),
      ),
      Effect.forkScoped,
    );

    return {
      spawned: server.spawned,
      write,
      closeStdin: Queue.end(stdin),
      run,
      logged,
      probed: probe.record,
    };
  });
}

function fakeService(watchFor?: string) {
  return makeFakeService({
    url: EVENTS_URL,
    firstSequence: FIRST_SEQUENCE,
    watchFor,
  });
}

const RECORDED_REQUEST_ID = "00000000-0000-4000-8000-000000000006";

it.effect.each([
  { recorded: "fresh", asks: true, opened: {} },
  { recorded: "resumed", asks: false, opened: { threadId: THREAD } },
])(
  "sends app-server what a recorded Codex session sent it, and posts that session's events as they were recorded: $recorded",
  ({ recorded, asks, opened }) =>
    Effect.gen(function* () {
      const { exchanges, sent, posted } = recordedCodexSession(recorded);
      const service = fakeService(RUNNER_EVENT.IDLE);
      const { spawned, write, run } = yield* launch([{ exchanges }], service);
      const { agentId: _unsnapshotted, ...config } = CONFIG;

      yield* write({
        ...config,
        ...opened,
        cwd: "/workspace/repository",
        effort: CODEX_EFFORT.LOW,
        permissionMode: PERMISSION_MODE.ASK,
        warm: true,
      });

      for (const turn of received({ received: sent }, "turn/start")) {
        const content = turn.input.flatMap((block) =>
          block.type === "text" ? [{ type: block.type, text: block.text }] : [],
        );

        const uuid = turn.clientUserMessageId ?? undefined;
        yield* write({ type: INPUT_LINE.MESSAGE, content, ...(uuid && { uuid }) });
      }

      let requestId: string | undefined;

      while (asks && requestId === undefined) {
        yield* Effect.yieldNow;
        requestId = service.applied.flatMap(({ message }) =>
          "type" in message && message.type === RUNNER_EVENT.APPROVAL_REQUESTED
            ? [message.requestId]
            : [],
        )[0];
      }

      if (requestId !== undefined) {
        const decision = APPROVAL_DECISION.ALLOW;
        yield* write({ type: INPUT_LINE.APPROVAL, requestId, decision });
      }

      yield* service.seen;
      yield* write({ type: INPUT_LINE.RETIRE });

      assert.equal(yield* Fiber.join(run), RUNNER_END.IDLED);
      assert.deepEqual(spawned[0]?.received, sent);
      assert.deepEqual(
        nativeEvents(service.applied).map(({ sequence, message: event }) => ({
          sequence,
          message: "requestId" in event ? { ...event, requestId: RECORDED_REQUEST_ID } : event,
        })),
        posted.map((event, index) => ({ sequence: FIRST_SEQUENCE + index, message: event })),
      );
      assert.deepEqual(
        canonicalToolsOf(service.applied),
        recorded === "fresh" ? ["bash running", "bash answered"] : [],
      );
    }),
);

const forbids = (allowed: string) =>
  "invalid thread settings override: invalid value for `sandbox_mode`: `DangerFullAccess` is not " +
  `in the allowed set [${allowed}] (set by enterprise-managed requirements Baseline)`;

const refusedTurn = (allowed: string): Exchange => ({
  method: "turn/start",
  reply: [{ id: 0, error: { code: -32600, message: forbids(allowed) } }],
});

const AUTO_TURN = {
  approvalPolicy: "on-request",
  approvalsReviewer: "auto_review",
  sandboxPolicy: { type: "workspaceWrite" },
};

const FULL_ACCESS_TURN = {
  approvalPolicy: "never",
  sandboxPolicy: { type: "dangerFullAccess" },
};

it.effect(
  "a full access launch whose plan's policy allows only workspace-write runs its turns in Auto, is refused once, and hands on what Codex asks",
  () =>
    Effect.gen(function* () {
      const { exchanges, sent } = recordedCodexSession("fresh");
      const later = recordedCodexSession("resumed");
      const opens = exchanges.findIndex(({ method }) => method === "turn/start");

      const [first, second] = [sent, later.sent].map(
        (messages) => received({ received: messages }, "turn/start")[0]?.clientUserMessageId ?? "",
      );

      const service = fakeService(RUNNER_EVENT.IDLE);

      const { spawned, write, run } = yield* launch(
        [
          {
            exchanges: [
              ...exchanges.slice(0, opens),
              refusedTurn("ReadOnly, WorkspaceWrite"),
              ...exchanges.slice(opens),
              exchange(later.exchanges, opens),
            ],
          },
        ],
        service,
      );

      yield* write({ ...CONFIG, warm: true });
      yield* write(message("Run the probe.", first));

      let requestId: string | undefined;

      while (requestId === undefined) {
        yield* Effect.yieldNow;
        requestId = service.applied.flatMap(({ message }) =>
          "type" in message && message.type === RUNNER_EVENT.APPROVAL_REQUESTED
            ? [message.requestId]
            : [],
        )[0];
      }

      yield* write({
        type: INPUT_LINE.APPROVAL,
        requestId,
        decision: APPROVAL_DECISION.ALLOW,
      });
      yield* service.seen;
      yield* write(message("And again.", second));

      while (received(spawned[0], "turn/start").length < 3) yield* Effect.yieldNow;
      yield* write({ type: INPUT_LINE.RETIRE });

      expect(yield* Fiber.join(run)).toBe(RUNNER_END.IDLED);
      expect(received(spawned[0], "turn/start")).toMatchObject([
        { ...FULL_ACCESS_TURN, clientUserMessageId: first },
        { ...AUTO_TURN, clientUserMessageId: first },
        { ...AUTO_TURN, clientUserMessageId: second },
      ]);
    }),
);

it.effect.each([
  { policy: "allows only read-only", refusals: ["ReadOnly"], turns: [FULL_ACCESS_TURN] },
  {
    policy: "refuses Auto too",
    refusals: ["ReadOnly, WorkspaceWrite", "ReadOnly, WorkspaceWrite"],
    turns: [FULL_ACCESS_TURN, AUTO_TURN],
  },
])(
  "a full access launch fails with Codex's words, without another try, when the plan's policy $policy",
  ({ refusals, turns }) =>
    Effect.gen(function* () {
      const service = fakeService();

      const { spawned, write, run } = yield* launch(
        [{ exchanges: [...OPEN, ...refusals.map(refusedTurn)] }],
        service,
      );

      yield* write(CONFIG);
      yield* write(message("Run the probe.", LINE.FIRST));

      expect(yield* Fiber.join(run)).toBe(RUNNER_END.FAILED);
      expect(received(spawned[0], "turn/start")).toMatchObject(turns);
      expect(service.applied.at(-1)?.message).toEqual({
        type: RUNNER_EVENT.END,
        reason: RUNNER_END.FAILED,
        detail: `turn/start: ${forbids(refusals.at(-1) ?? "")}`,
      });
    }),
);

it.effect(
  "a thread resumed in a sandbox that no longer holds its rollout has every file of it written back whole from the service's store first, across its pages, a revert's segment among them, and none whose subpath escapes its home",
  () =>
    Effect.gen(function* () {
      const home = mkdtempSync(join(tmpdir(), "codex-home-"));
      const subpath = `sessions/2026/11/06/rollout-2026-11-06T18-00-00-${THREAD}.jsonl`;
      const segment = subpath.replace(".jsonl", "_01a1c22e-c54f-77b3-8748-7037accf178c.jsonl");
      const escaping = "../escaped.jsonl";

      const kept = [
        { type: "session_meta", payload: { id: THREAD } },
        { type: "response_item", payload: { type: "message", role: "user" } },
      ];

      const segmentKept = [
        {
          type: "session_meta",
          payload: { id: THREAD, history_base: { end_ordinal_exclusive: 1 } },
        },
      ];

      vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
        const call = JSON.parse(String(init?.body));

        const answer = Match.value(call.call).pipe(
          Match.when("listSubkeys", () => ({ subkeys: [subpath, segment, escaping] })),
          Match.when("loadPage", () =>
            call.key.subpath === segment
              ? { entries: segmentKept, next: null }
              : call.after === null
                ? { entries: kept.slice(0, 1), next: 1 }
                : { entries: kept.slice(1), next: null },
          ),
          Match.orElse(() => ({})),
        );

        return new Response(JSON.stringify(answer));
      });
      const service = fakeService("What exact line");

      const { write, run } = yield* launch([{ exchanges: [...RESUME, RESUMED_TURN] }], service, {
        ...ENV,
        CODEX_HOME: home,
      });

      yield* write({
        ...CONFIG,
        threadId: THREAD,
        transcriptsUrl: "https://app.test/api/agents/runner-transcripts",
      });
      yield* write(message("What exact line did you first write to PROBE.md?", LINE.FIRST));

      assert.equal(yield* Fiber.join(run), RUNNER_END.TURN_ENDED);

      const lines = (entries: readonly unknown[]) =>
        entries.map((entry) => `${JSON.stringify(entry)}\n`).join("");

      assert.deepEqual(
        [readFileSync(join(home, subpath), "utf8"), readFileSync(join(home, segment), "utf8")],
        [lines(kept), lines(segmentKept)],
      );
      assert.equal(existsSync(join(home, escaping)), false, "a rollout written outside the home");
      vi.restoreAllMocks();
      rmSync(home, { recursive: true, force: true });
    }),
);

const LIMITS_READ = "account/rateLimits/read";

const SPENT = {
  primary: { usedPercent: 100, windowDurationMins: 300, resetsAt: 1_792_538_700 },
  secondary: null,
};

it.effect.each([
  { on: "its Mac's sign-in", env: ENV, answer: { result: { rateLimits: SPENT } }, said: [SPENT] },
  {
    on: "a sign-in Codex cannot read limits for",
    env: ENV,
    answer: { error: { code: -32600, message: "no usage" } },
    said: [],
  },
  { on: "an API key", env: { ...ENV, [RUNNER_ENV.OPENAI_API_KEY]: "sk-fixture" }, said: [] },
])(
  "a turn a usage limit fails says when the limit resets before it ends, where Codex knows: on $on",
  ({ env, answer, said }) =>
    Effect.gen(function* () {
      const service = fakeService();

      const limited: Exchange = {
        ...RESUMED_TURN,
        reply: [
          ...RESUMED_TURN.reply.filter(
            ({ method }) => method !== "turn/completed" && method !== "account/rateLimits/updated",
          ),
          {
            method: "turn/completed",
            params: {
              threadId: THREAD,
              turn: {
                id: "00000000-0000-4000-8000-000000000008",
                status: "failed",
                error: {
                  message: "You’ve hit your usage limit.",
                  codexErrorInfo: "usageLimitExceeded",
                },
              },
            },
          },
        ],
      };

      const reads =
        answer === undefined ? [] : [{ method: LIMITS_READ, reply: [{ id: 0, ...answer }] }];

      const { spawned, write, run } = yield* launch(
        [{ exchanges: [...RESUME, limited, ...reads] }],
        service,
        env,
      );

      yield* write({ ...CONFIG, threadId: THREAD });
      yield* write(message("What exact line did you first write to PROBE.md?", LINE.FIRST));
      expect(yield* Fiber.join(run)).toBe(RUNNER_END.FAILED);
      expect(spawned[0]?.unexpected).toEqual([]);
      expect(received(spawned[0], LIMITS_READ)).toHaveLength(reads.length);

      const posted = service.applied.map((each) => each.message);
      expect(posted.at(-1)).toMatchObject({ type: RUNNER_EVENT.END, reason: RUNNER_END.FAILED });
      expect(
        posted.flatMap((each) =>
          "method" in each && each.method === "account/rateLimits/updated"
            ? [each.params.rateLimits]
            : [],
        ),
      ).toEqual(said);
    }),
);

it.effect(
  "ends the launch failed where the service never takes the finished turn's rollout, so a turn the next sandbox cannot resume is never said kept",
  () =>
    Effect.gen(function* () {
      const home = mkdtempSync(join(tmpdir(), "codex-home-"));
      const path = join(home, "rollout.jsonl");
      const refused = Deferred.makeUnsafe<void>();

      const fetching = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
        const { call } = JSON.parse(String(init?.body));

        if (call !== RUNNER_TRANSCRIPTS.CALL.APPEND) return Response.json({ subkeys: [] });
        Deferred.doneUnsafe(refused, Effect.void);

        return new Response(null, { status: 503 });
      });

      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          fetching.mockRestore();
          rmSync(home, { recursive: true, force: true });
        }),
      );

      const resumed: Exchange = {
        ...exchange(RESUMED, 2),
        reply: [{ id: 0, result: { thread: { id: THREAD, path } } }],
      };

      const turn: Exchange = {
        ...RESUMED_TURN,
        beforeReply: () =>
          Effect.sync(() => appendFileSync(path, `${JSON.stringify({ type: "response_item" })}\n`)),
      };

      const service = fakeService();

      const { write, run, logged } = yield* launch(
        [{ exchanges: [exchange(RESUMED, 0), exchange(RESUMED, 1), resumed, turn] }],
        service,
        { ...ENV, CODEX_HOME: home },
      );

      yield* write({
        ...CONFIG,
        threadId: THREAD,
        transcriptsUrl: "https://app.test/api/agents/runner-transcripts",
      });
      yield* write(message("What exact line did you first write to PROBE.md?", LINE.FIRST));
      yield* Deferred.await(refused);

      while (run.pollUnsafe() === undefined) {
        yield* TestClock.adjust("1 second");
        yield* Effect.promise(() => new Promise((resolve) => setImmediate(resolve)));
      }

      expect(yield* Fiber.join(run)).toBe(RUNNER_END.FAILED);
      expect(service.applied.at(-1)?.message).toEqual({
        type: RUNNER_EVENT.END,
        reason: RUNNER_END.FAILED,
        detail: "the thread's rollout could not be kept at the service",
      });
      expect(logged.join("\n")).toContain("The transcript store answered 503");
    }),
);

it.effect(
  "ends the launch failed before any turn where Codex refuses the rewind, so the agent never goes on with the removed message in its context",
  () =>
    Effect.gen(function* () {
      const service = fakeService();

      const refusing: Exchange = {
        method: "thread/turns/list",
        reply: [{ id: 0, error: { code: -32600, message: "the turns are unavailable" } }],
      };

      const { spawned, write, run } = yield* launch(
        [{ exchanges: [...RESUME, refusing, RESUMED_TURN] }],
        service,
      );

      yield* write({ ...CONFIG, threadId: THREAD, rewindBefore: LINE.STEERED });
      yield* write(message("What exact line did you first write to PROBE.md?", LINE.FIRST));

      expect(yield* Fiber.join(run)).toBe(RUNNER_END.FAILED);
      expect(received(spawned[0], "turn/start")).toEqual([]);
      expect(spawned[0]?.ended).toBe(true);
      expect(service.applied.at(-1)?.message).toEqual({
        type: RUNNER_EVENT.END,
        reason: RUNNER_END.FAILED,
        detail: "thread/turns/list: the turns are unavailable",
      });
    }),
);

const SLEEPING_TURN_ID = "00000000-0000-4000-8000-000000000006";

const SLEEPING: Exchange = {
  ...exchange(FIRST, 5),
  reply: [
    ...exchange(FIRST, 5).reply.slice(0, -1),
    {
      method: "item/started",
      params: {
        item: { type: "sleep", id: "sleep_1", durationMs: 43_200_000 },
        threadId: THREAD,
        turnId: SLEEPING_TURN_ID,
        startedAtMs: 1_792_520_831_000,
      },
    },
  ],
};

it.effect(
  "a Stop ends a persistent turn while Codex sleeps on clock.sleep: the runner interrupts that turn and the launch ends stopped",
  () =>
    Effect.gen(function* () {
      const service = fakeService("sleep_1");

      const { spawned, write, run } = yield* launch(
        [{ exchanges: [...OPEN, SLEEPING, exchange(FIRST, 6)] }],
        service,
      );

      yield* write({ ...CONFIG, model: "gpt-6.3-astra", effort: CODEX_EFFORT.PERSISTENT });
      yield* write(message("Keep improving the probe until I stop you.", LINE.FIRST));
      yield* service.seen;
      yield* write({ type: INPUT_LINE.STOP });

      expect(yield* Fiber.join(run)).toBe(RUNNER_END.STOPPED);
      expect(received(spawned[0], "turn/start").map((turn) => turn.effort)).toEqual([
        CODEX_EFFORT.PERSISTENT,
      ]);
      expect(received(spawned[0], "turn/interrupt")).toEqual([
        { threadId: THREAD, turnId: SLEEPING_TURN_ID },
      ]);
    }),
);

it.effect("skips an item app-server tells without its item and still ends the turn", () =>
  Effect.gen(function* () {
    const service = fakeService("What exact line");
    const malformed = { method: "item/started", params: { threadId: THREAD } };

    const turn: Exchange = { ...RESUMED_TURN, reply: [malformed, ...RESUMED_TURN.reply] };
    const { write, run, logged } = yield* launch([{ exchanges: [...RESUME, turn] }], service);

    yield* write({ ...CONFIG, threadId: THREAD });
    yield* write(message("What exact line did you first write to PROBE.md?", LINE.FIRST));

    expect(yield* Fiber.join(run)).toBe(RUNNER_END.TURN_ENDED);
    expect(
      logged.filter((line) => line.includes("skipped app-server's item/started")),
    ).toHaveLength(1);
    expect(service.applied.map((each) => each.message)).not.toContainEqual(malformed);
  }),
);

it.effect("ends the launch as failed when app-server exits, its secrets taken out of why", () =>
  Effect.gen(function* () {
    const service = fakeService();

    const { write, run } = yield* launch(
      [{ exchanges: [...OPEN, exchange(FIRST, 3)], exitWith: `panic: bad token ${BEARER}` }],
      service,
    );

    yield* write(CONFIG);
    yield* write(message("The probe's first turn."));

    assert.equal(yield* Fiber.join(run), RUNNER_END.FAILED);
    assert.deepEqual(service.applied.at(-1)?.message, {
      type: RUNNER_EVENT.END,
      reason: RUNNER_END.FAILED,
      detail: "app-server exited: panic: bad token [redacted]",
    });
  }),
);

const TURNS_A_SECOND = 5;

const passed = Effect.fn(function* (seconds: number, run: Fiber.Fiber<unknown, unknown>) {
  for (let second = 0; second < seconds && run.pollUnsafe() === undefined; second += 1) {
    for (let turn = 0; turn < TURNS_A_SECOND; turn += 1) {
      yield* Effect.promise(() => new Promise((done) => setImmediate(done)));
    }

    yield* TestClock.adjust("1 second");
  }
});

it.effect("runs the turn when a cold sandbox takes a minute to load app-server", () =>
  Effect.gen(function* () {
    const service = fakeService("What exact line");
    const cold: Exchange = { ...exchange(RESUMED, 0), holdAnswer: Effect.sleep("1 minute") };

    const { write, run } = yield* launch(
      [{ exchanges: [cold, ...RESUME.slice(1), RESUMED_TURN] }],
      service,
    );

    yield* write({ ...CONFIG, threadId: THREAD });
    yield* write(message("What exact line did you first write to PROBE.md?", LINE.FIRST));
    yield* passed(90, run);

    expect(yield* Fiber.join(run)).toBe(RUNNER_END.TURN_ENDED);
  }),
);

it.effect.each([
  {
    ending: "never answers initialize",
    script: { stderr: "waiting on the state database" },
    detail: "initialize: app-server did not answer in time: waiting on the state database",
  },
  {
    ending: "exits before it answers initialize",
    script: { exitWith: "panic: config.toml is unreadable" },
    detail: "initialize: app-server exited: panic: config.toml is unreadable",
  },
])("says what app-server wrote to stderr when it $ending", ({ script, detail }) =>
  Effect.gen(function* () {
    const service = fakeService();

    const { write, run } = yield* launch(
      [{ exchanges: [{ method: "initialize", reply: [] }], ...script }],
      service,
    );

    yield* write(CONFIG);
    yield* passed(150, run);

    expect(yield* Fiber.join(run)).toBe(RUNNER_END.FAILED);
    expect(service.applied.at(-1)?.message).toEqual({
      type: RUNNER_EVENT.END,
      reason: RUNNER_END.FAILED,
      detail,
    });
  }),
);

function override(process: Spawned | undefined, key: string): string | undefined {
  const prefix = `${key}=`;

  return process?.args.find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
}

function fakeTokenRoute(chatgptAccountId?: string) {
  const bearers: (string | null)[] = [];
  const renewals: boolean[] = [];
  let issued = 0;

  const respond = async (url: string, init: RequestInit) => {
    bearers.push(new Headers(init.headers).get("authorization"));
    renewals.push(new URL(url).searchParams.has(RUNNER_TOKEN_QUERY.RENEW));
    issued += 1;

    return Response.json({ accessToken: `plan-token-${issued}`, chatgptAccountId });
  };

  return { bearers, renewals, respond };
}

const WORKSPACE = "chatgpt-workspace-fixture";

const REFRESH_REQUEST: RecordedMessage = {
  id: "refresh-1",
  method: "account/chatgptAuthTokens/refresh",
  params: { reason: "unauthorized", previousAccountId: WORKSPACE },
};

it.effect("a plan token app-server writes to stderr is taken out of why its launch failed", () =>
  Effect.gen(function* () {
    const service = fakeService();
    const route = fakeTokenRoute(WORKSPACE);

    const http = fakeHttpClientLayer((url, init) =>
      url === TOKEN_URL ? route.respond(url, init) : service.respond(url, init),
    );

    const { write, run } = yield* launch(
      [
        {
          exchanges: [...OPEN.slice(0, 2), { method: "account/login/start", reply: [] }],
          stderr: "signing in with plan-token-1",
        },
      ],
      service,
      SANDBOX_ENV,
      { http },
    );

    yield* write(CONFIG);
    yield* passed(60, run);

    expect(yield* Fiber.join(run)).toBe(RUNNER_END.FAILED);
    expect(service.applied.at(-1)?.message).toEqual({
      type: RUNNER_EVENT.END,
      reason: RUNNER_END.FAILED,
      detail: "account/login/start: app-server did not answer in time: signing in with [redacted]",
    });
  }),
);

it.effect(
  "in a sandbox, app-server is signed in on the service's host-supplied tokens before the thread opens, its ask after a 401 is answered with fresh ones, and no token reaches argv, its environment, an event, or a log",
  () =>
    Effect.gen(function* () {
      const service = fakeService();
      const route = fakeTokenRoute(WORKSPACE);

      const http = fakeHttpClientLayer((url, init) =>
        url.startsWith(TOKEN_URL) ? route.respond(url, init) : service.respond(url, init),
      );

      const login: Exchange = {
        method: "account/login/start",
        reply: [{ id: 0, result: { type: "chatgptAuthTokens" } }],
      };

      const resumed: Exchange = {
        ...exchange(RESUMED, 2),
        reply: [REFRESH_REQUEST, ...exchange(RESUMED, 2).reply],
      };

      const answered: RecordedMessage[] = [];

      const turn: Exchange = {
        ...RESUMED_TURN,
        beforeReply: (process) =>
          Effect.map(Queue.take(process.answers), (answer) => {
            answered.push(answer);
          }),
      };

      const { spawned, write, run, logged } = yield* launch(
        [{ exchanges: [exchange(RESUMED, 0), exchange(RESUMED, 1), login, resumed, turn] }],
        service,
        SANDBOX_ENV,
        { http },
      );

      yield* write({ ...CONFIG, threadId: THREAD });
      yield* write(message("What exact line did you first write to PROBE.md?"));

      assert.equal(yield* Fiber.join(run), RUNNER_END.TURN_ENDED);
      const [process] = spawned;
      assert.deepEqual(process?.unexpected, []);
      assert.equal(received(process, "initialize")[0]?.capabilities?.experimentalApi, true);
      assert.deepEqual(received(process, "account/login/start"), [
        {
          type: "chatgptAuthTokens",
          accessToken: "plan-token-1",
          chatgptAccountId: WORKSPACE,
          chatgptPlanType: null,
        },
      ]);
      assert.deepEqual(answered, [
        {
          id: "refresh-1",
          result: {
            accessToken: "plan-token-2",
            chatgptAccountId: WORKSPACE,
            chatgptPlanType: null,
          },
        },
      ]);
      assert.deepEqual(route.bearers, [`Bearer ${BEARER}`, `Bearer ${BEARER}`]);
      assert.deepEqual(route.renewals, [false, true]);
      assert.equal(override(process, "model_provider"), undefined);

      const posted = service.bodies.join("\n");

      for (const secret of ["plan-token-1", "plan-token-2"]) {
        assert.ok(!posted.includes(secret));
        assert.ok(!logged.some((line) => line.includes(secret)));
        assert.ok(!process?.args.some((arg) => arg.includes(secret)));
        assert.ok(!Object.values(process?.env ?? {}).some((value) => value?.includes(secret)));
      }
    }),
);

it.effect("starts no turn when the service refuses the launch while app-server opens", () =>
  Effect.gen(function* () {
    const service = makeFakeService({
      url: EVENTS_URL,
      firstSequence: FIRST_SEQUENCE,
      answers: [ANSWER.REFUSE],
    });

    const initialize = exchange(FIRST, 0);

    const opening: Exchange = {
      ...initialize,
      reply: [
        { method: "configWarning", params: { summary: "A warning.", details: null } },
        ...initialize.reply,
      ],
      holdAnswer: Effect.sleep("5 seconds"),
    };

    const { spawned, write, run } = yield* launch(
      [{ exchanges: [opening, ...OPEN.slice(1), exchange(FIRST, 5)] }],
      service,
    );

    yield* write(CONFIG);
    yield* write(message("Run sleep 600.", LINE.FIRST));
    yield* passed(20, run);
    yield* Fiber.await(run);

    expect(received(spawned[0], "thread/start")).toHaveLength(1);
    expect(received(spawned[0], "turn/start")).toEqual([]);
  }),
);
