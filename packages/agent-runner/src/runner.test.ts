import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HookCallbackMatcher } from "@anthropic-ai/claude-agent-sdk";
import { expect, it } from "@effect/vitest";
import { RUNNER_PROTOCOL } from "@repo/wire";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { Cause, Effect, Exit, Fiber, Layer, Queue, Stream } from "effect";
import { TestClock } from "effect/testing";
import { vi } from "vitest";
import { EventsUndelivered } from "./events.js";
import { claudeCodeLive } from "./harness/claude-code-adapter.js";
import { RunnerFailed } from "./launch.js";
import { CLAUDE_CODE_PIN } from "./pins.js";
import {
  APPROVAL_BY,
  APPROVAL_DECISION,
  type ClaudeCodeConfig,
  EFFORT,
  IMAGE_MEDIA_TYPE,
  INPUT_LINE,
  type InputLine,
  PERMISSION_MODE,
  RUNNER_END,
  RUNNER_ENV,
  RUNNER_EVENT,
  RUNNER_FAILURE,
  RUNNER_GATEWAY,
  RUNNER_PLACE,
  RUNNER_TRANSCRIPTS,
  type RunnerConfig,
  type RunnerEvent,
} from "./protocol.js";
import { runAgent } from "./runner.js";
import {
  RECORDED_LAUNCH,
  recordedLine,
  recordedMessages,
  recordedSteps,
} from "./testing/claude-code-recording.js";
import { fakeAppServer } from "./testing/fake-app-server.js";
import { fakeCheckoutSnapshots } from "./testing/fake-checkout-snapshots.js";
import { fakeClaudeCode } from "./testing/fake-claude-code.js";
import { fakeProbe } from "./testing/fake-probe.js";
import { fakeSentry, SENTRY_TRACE, sentSpan } from "./testing/fake-sentry.js";
import {
  ANSWER,
  type Answer,
  canonicalToolsOf,
  makeFakeService,
  nativeEvents,
} from "./testing/fake-service.js";
import {
  ASKED_COMMAND,
  ASKED_STOPPED_TURN,
  ASKED_TURN,
  BASH_ASK,
  SHORT_TURN,
  STOPPED_TURN,
  STREAMED_TURN,
  type Step,
  type StopReport,
} from "./testing/recorded-stream.js";
import { RUNNER_SPAN } from "./trace.js";

const BEARER = "runner-bearer-for-tests";

const CLAUDE_TOKEN = 'plan-token-"for\\tests\n';
const EVENTS_URL = "https://app.test/runner/events";
const FIRST_SEQUENCE = 7;

const ENV = {
  [RUNNER_ENV.BEARER]: BEARER,
  [RUNNER_ENV.CLAUDE_TOKEN]: CLAUDE_TOKEN,
  PATH: "/usr/bin",
};

const CONFIG: RunnerConfig = {
  cwd: "/workspace/repository",
  agentId: "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10",
  executable: "/opt/claude/bin/claude",
  model: "claude-sonnet",
  effort: EFFORT.HIGH,
  append: "You are a Vespin coding agent.",
  resume: "00000000-0000-4000-8000-000000000001",
  firstSequence: FIRST_SEQUENCE,
  eventsUrl: EVENTS_URL,
  mcpUrl: "https://app.test/runner/mcp",
  mcpToolTimeoutSeconds: 800,
  integrations: [{ name: "linear", url: "https://app.test/runner/mcp/integrations/linear" }],
};

const LINEAR_SERVER = { name: "linear", url: "https://app.test/runner/mcp/integrations/linear" };

const CONNECTIONS_GATEWAY = { name: "connections", url: "https://app.test/runner/mcp/connections" };

const FIRST_MESSAGE: InputLine = {
  type: INPUT_LINE.MESSAGE,
  content: [
    { type: "text", text: "Run Vespin's probe." },
    {
      type: "image",
      source: { type: "base64", media_type: IMAGE_MEDIA_TYPE.PNG, data: "iVBORw0K" },
    },
  ],
};

function compactionFailed(words: string) {
  return { type: "system", subtype: "status", compact_result: "failed", compact_error: words };
}

function fakeService(answers: readonly Answer[] = [], watchFor?: string) {
  return makeFakeService({
    url: EVENTS_URL,
    firstSequence: FIRST_SEQUENCE,
    answers,
    watchFor,
  });
}

function withoutAccepted(events: readonly RunnerEvent[]): RunnerEvent[] {
  return events.filter(
    ({ message }) => !("type" in message && message.type === RUNNER_EVENT.ACCEPTED),
  );
}

function kinds(events: readonly RunnerEvent[]): string[] {
  return withoutAccepted(events).map(({ message }) => {
    if (!("type" in message)) return message.method;
    const subtype = "subtype" in message ? message.subtype : undefined;

    return subtype === undefined ? message.type : `${message.type}/${subtype}`;
  });
}

function launch(
  steps: readonly Step[],
  service: ReturnType<typeof fakeService>,
  env: Record<string, string> = ENV,
  chain: readonly string[] | null = [],
) {
  return Effect.gen(function* () {
    const cli = yield* fakeClaudeCode(steps, chain);
    const stdin = yield* Queue.unbounded<string, Cause.Done>();
    const writeText = (text: string) => Queue.offer(stdin, text);
    const write = (line: RunnerConfig | InputLine) => writeText(JSON.stringify(line));

    const run = yield* runAgent({ lines: Stream.fromQueue(stdin), env }).pipe(
      Effect.scoped,
      Effect.provide(
        Layer.mergeAll(
          cli.layer,
          service.layer,
          fakeAppServer([]).layer,
          fakeProbe().layer,
          fakeCheckoutSnapshots().layer,
        ),
      ),
      Effect.forkScoped,
    );

    return {
      cli: cli.record,
      write,
      writeText,
      run,
    };
  });
}

function settled<A, E>(fiber: Fiber.Fiber<A, E>) {
  return Effect.gen(function* () {
    for (;;) {
      const exit = fiber.pollUnsafe();

      if (exit !== undefined) return exit;
      yield* TestClock.adjust("1 second");
    }
  });
}

const ASK_CONFIG: RunnerConfig = { ...CONFIG, permissionMode: PERMISSION_MODE.ASK };

it.effect.each([RECORDED_LAUNCH.FRESH, RECORDED_LAUNCH.RESUMED])(
  "posts a recorded Claude Code session's events as they were recorded: %s",
  (recorded) =>
    Effect.gen(function* () {
      const messages = recordedMessages(recorded);
      const service = fakeService();
      const { cli, write, run } = yield* launch(recordedSteps(messages), service);
      const { resume, agentId: _unsnapshotted, ...fresh } = CONFIG;

      yield* write({
        ...fresh,
        permissionMode: PERMISSION_MODE.ASK,
        warm: true,
        ...(recorded === RECORDED_LAUNCH.RESUMED ? { resume } : undefined),
      });

      for (const [index, message] of messages.entries()) {
        const line = recordedLine(message);

        if (line === undefined) continue;

        while (service.applied.length < index) yield* Effect.yieldNow;
        yield* write(line);
      }

      assert.equal(yield* Fiber.join(run), RUNNER_END.IDLED);
      assert.deepEqual(
        nativeEvents(service.applied),
        messages.map((message, index) => ({ sequence: FIRST_SEQUENCE + index, message })),
      );
      assert.deepEqual(
        canonicalToolsOf(service.applied),
        recorded === "fresh" ? ["bash running", "bash answered"] : [],
      );
      assert.equal(cli.options?.resume, recorded === RECORDED_LAUNCH.RESUMED ? resume : undefined);
    }),
);

function asks(events: readonly RunnerEvent[]) {
  return events.flatMap(({ message }) =>
    "type" in message &&
    (message.type === RUNNER_EVENT.APPROVAL_REQUESTED ||
      message.type === RUNNER_EVENT.APPROVAL_RESOLVED)
      ? [message]
      : [],
  );
}

it.effect.each([
  {
    decision: APPROVAL_DECISION.ALLOW,
    answer: { behavior: "allow", updatedInput: BASH_ASK.input },
  },
  {
    decision: APPROVAL_DECISION.ALLOW_FOR_AGENT,
    answer: {
      behavior: "allow",
      updatedInput: BASH_ASK.input,
      updatedPermissions: [
        {
          type: "addRules",
          rules: [{ toolName: "Bash", ruleContent: "cat:*" }],
          behavior: "allow",
          destination: "session",
        },
      ],
    },
  },
  {
    decision: APPROVAL_DECISION.DENY,
    answer: { behavior: "deny", message: "The member denied this." },
  },
])(
  "holds a shell command in a mode that asks until the member answers $decision, posting the ask and its answer",
  ({ decision, answer }) =>
    Effect.gen(function* () {
      const service = fakeService([], BASH_ASK.requestId);
      const { cli, write, run } = yield* launch(ASKED_TURN, service);
      yield* write(ASK_CONFIG);
      yield* write(FIRST_MESSAGE);
      yield* service.seen;

      for (let step = 0; step < 50; step += 1) yield* Effect.yieldNow;
      assert.deepEqual(cli.permissions, [], "the call waits on the member");
      assert.equal(run.pollUnsafe(), undefined);

      yield* write({ type: INPUT_LINE.APPROVAL, requestId: BASH_ASK.requestId, decision });

      assert.equal(yield* Fiber.join(run), RUNNER_END.TURN_ENDED);
      assert.deepEqual(cli.permissions, [answer]);
      const [requested, resolved, ...more] = asks(service.applied);
      assert.deepEqual(more, []);
      assert.deepEqual(resolved, {
        type: RUNNER_EVENT.APPROVAL_RESOLVED,
        requestId: BASH_ASK.requestId,
        decision,
        by: APPROVAL_BY.MEMBER,
      });
      assert.ok(requested?.type === RUNNER_EVENT.APPROVAL_REQUESTED);
      const { input, ...ask } = requested;
      assert.deepEqual(ask, {
        type: RUNNER_EVENT.APPROVAL_REQUESTED,
        requestId: BASH_ASK.requestId,
        toolUseId: "toolu_Bash",
        toolName: "Bash",
        title: BASH_ASK.title,
        commandPrefix: ["cat"],
      });
      const command = String(input.command);
      assert.ok(command.length < ASKED_COMMAND.length / 2);
      assert.ok(ASKED_COMMAND.startsWith(command.slice(0, -1)));
      assert.equal(input.description, BASH_ASK.input.description);
    }),
);

it.effect("says a Stop's end before its session's file is uploaded, and exits after", () =>
  Effect.gen(function* () {
    const service = fakeService([], BASH_ASK.requestId);
    const { cli, write, run } = yield* launch(ASKED_STOPPED_TURN, service);
    let uploading = false;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const { call } = JSON.parse(String(init?.body));

      if (call === RUNNER_TRANSCRIPTS.CALL.LOAD_PAGE) {
        return Response.json({ entries: [], next: null });
      }

      if (call !== RUNNER_TRANSCRIPTS.CALL.UPLOAD_FILE) return Response.json({});
      uploading = true;

      return new Promise<Response>(() => undefined);
    });
    yield* write({ ...ASK_CONFIG, transcriptsUrl: "https://app.test/runner/transcripts" });
    yield* write(FIRST_MESSAGE);
    yield* service.seen;
    yield* Effect.promise(async () =>
      cli.options?.sessionStore?.append({ projectKey: "p", sessionId: "s" }, [{ type: "user" }]),
    );
    yield* write({ type: INPUT_LINE.STOP });

    const said = () => kinds(service.applied).at(-1) === RUNNER_EVENT.END;

    for (let step = 0; step < 2000 && !(said() && uploading); step += 1) {
      yield* Effect.promise(() => new Promise((next) => setImmediate(next)));
    }

    assert.deepEqual([said(), uploading, run.pollUnsafe()], [true, true, undefined]);

    assert.equal(yield* Effect.flatten(settled(run)), RUNNER_END.STOPPED);
    vi.restoreAllMocks();
  }),
);

it.effect("applies the first of two answers to one ask, and skips the second", () =>
  Effect.gen(function* () {
    const service = fakeService([], BASH_ASK.requestId);
    const { cli, write, run } = yield* launch(ASKED_STOPPED_TURN, service);
    const { requestId } = BASH_ASK;
    yield* write(ASK_CONFIG);
    yield* write(FIRST_MESSAGE);
    yield* service.seen;
    yield* write({ type: INPUT_LINE.APPROVAL, requestId, decision: APPROVAL_DECISION.ALLOW });
    yield* write({ type: INPUT_LINE.APPROVAL, requestId, decision: APPROVAL_DECISION.DENY });
    yield* write({ type: INPUT_LINE.STOP });

    assert.equal(yield* Fiber.join(run), RUNNER_END.STOPPED);
    assert.deepEqual(cli.permissions, [{ behavior: "allow", updatedInput: BASH_ASK.input }]);
    assert.deepEqual(asks(service.applied).slice(1), [
      {
        type: RUNNER_EVENT.APPROVAL_RESOLVED,
        requestId,
        decision: APPROVAL_DECISION.ALLOW,
        by: APPROVAL_BY.MEMBER,
      },
    ]);
  }),
);

it.effect("denies a call waiting on the member when Vespin's stop withdraws its ask", () =>
  Effect.gen(function* () {
    const service = fakeService([], BASH_ASK.requestId);
    const { cli, write, run } = yield* launch(ASKED_STOPPED_TURN, service);
    yield* write(ASK_CONFIG);
    yield* write(FIRST_MESSAGE);
    yield* service.seen;
    yield* write({ type: INPUT_LINE.STOP });

    assert.equal(yield* Fiber.join(run), RUNNER_END.STOPPED);
    assert.equal(cli.interrupts, 1);
    assert.deepEqual(cli.permissions, [{ behavior: "deny", message: "The member denied this." }]);
    assert.deepEqual(asks(service.applied)[1], {
      type: RUNNER_EVENT.APPROVAL_RESOLVED,
      requestId: BASH_ASK.requestId,
      decision: APPROVAL_DECISION.DENY,
      by: APPROVAL_BY.ABORTED,
    });
    assert.deepEqual(kinds(service.applied).slice(-4), [
      RUNNER_EVENT.APPROVAL_REQUESTED,
      RUNNER_EVENT.APPROVAL_RESOLVED,
      "result/error_during_execution",
      RUNNER_EVENT.END,
    ]);
  }),
);

it.effect.each([
  { mode: PERMISSION_MODE.FULL_ACCESS, cliMode: "bypassPermissions", asking: false },
  { mode: PERMISSION_MODE.ASK, cliMode: "default", asking: true },
  { mode: PERMISSION_MODE.AUTO, cliMode: "auto", asking: true },
])(
  "starts the CLI in $cliMode for $mode, asking the member only where the mode does, and never of a read, an MCP tool, or an always-allowed command",
  ({ mode, cliMode, asking }) =>
    Effect.gen(function* () {
      const { cli, write, run } = yield* launch(SHORT_TURN, fakeService());

      const allowedCommands = [
        ["pnpm", "test"],
        ["git", "log;rm"],
      ];

      yield* write({
        ...CONFIG,
        integrations: [LINEAR_SERVER, CONNECTIONS_GATEWAY],
        permissionMode: mode,
        allowedCommands,
      });
      yield* write(FIRST_MESSAGE);
      yield* Fiber.join(run);

      const options = cli.options;
      assert.ok(options);
      assert.equal(options.permissionMode, cliMode);
      assert.equal(options.canUseTool !== undefined, asking);

      for (const unasked of ["Read", "WebFetch"]) {
        assert.equal(options.allowedTools?.includes(unasked), asking, unasked);
      }

      assert.ok(options.allowedTools?.includes("mcp__team"));
      assert.ok(!options.allowedTools?.includes("mcp__linear"));
      assert.ok(!options.allowedTools?.includes("mcp__connections"));

      const preToolUse: readonly HookCallbackMatcher[] = options.hooks?.PreToolUse ?? [];

      for (const handed of ["mcp__linear__list_issues", "mcp__connections__call_tool"]) {
        const integrationHook: HookCallbackMatcher | undefined = preToolUse.find(
          (matcher) => matcher.matcher !== undefined && new RegExp(matcher.matcher).test(handed),
        );

        assert.equal(integrationHook !== undefined, asking, handed);

        if (integrationHook !== undefined) {
          const [allow] = integrationHook.hooks;
          assert.ok(allow);

          const answer = yield* Effect.promise(() =>
            allow(
              {
                hook_event_name: "PreToolUse",
                tool_name: handed,
                tool_input: {},
                tool_use_id: "toolu_1",
                session_id: "session",
                transcript_path: "",
                cwd: "",
              },
              "toolu_1",
              { signal: new AbortController().signal },
            ),
          );

          assert.deepEqual(answer, {
            hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow" },
          });
        }
      }

      for (const asked of ["Bash", "Edit", "Write", "NotebookEdit"]) {
        assert.ok(!options.allowedTools?.includes(asked), asked);
      }

      assert.deepEqual(
        options.allowedTools?.filter((rule) => rule.startsWith("Bash(")),
        asking ? ["Bash(pnpm test *)"] : [],
      );
    }),
);

it.effect("takes the launch's secrets out of what the service logs, never out of a reply", () =>
  Effect.gen(function* () {
    const service = fakeService();
    const planToken = "agy-plan-token-fixture";
    const proxyBearer = "git-proxy-bearer-fixture";
    const workspaceSecret = "workspace-secret-variable-fixture";
    const longerSecret = `${workspaceSecret}-and-more`;

    const words = [
      `${CLAUDE_TOKEN} ${BEARER}`,
      `${planToken} Authorization: Bearer ${proxyBearer}`,
      `deploy with ${workspaceSecret} to production`,
      `then ${longerSecret}`,
      "a literal \\n stays",
    ].join("; ");

    const reply: Step = {
      emit: {
        type: "assistant",
        message: { content: [{ type: "text", text: words }] },
        parent_tool_use_id: null,
      },
    };

    const failure: Step = { emit: compactionFailed(words) };

    const { write, run } = yield* launch([reply, failure, ...SHORT_TURN], service, {
      ...ENV,
      [RUNNER_ENV.AGY_TOKEN]: planToken,
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: "http.https://app.test/api/sandbox/git-proxy/.extraHeader",
      GIT_CONFIG_VALUE_0: `Authorization: Bearer ${proxyBearer}`,
      CLOUDFLARE_API_TOKEN: workspaceSecret,
      CLOUDFLARE_API_TOKEN_LONGER: longerSecret,
      DEPLOY_TARGET: "production",
      WORD_SECRET: "assistant",
      [RUNNER_ENV.SECRET_NAMES]: "CLOUDFLARE_API_TOKEN,CLOUDFLARE_API_TOKEN_LONGER,WORD_SECRET",
    });

    yield* write(CONFIG);
    yield* write(FIRST_MESSAGE);
    yield* Fiber.join(run);

    const [said, failed] = withoutAccepted(service.applied).map(({ message }) => message);
    assert.deepEqual(said, reply.emit);
    assert.deepEqual(
      failed,
      compactionFailed(
        "[redacted] [redacted]; [redacted] Authorization: Bearer [redacted]; deploy with [redacted] to production; then [redacted]; a literal \\n stays",
      ),
    );
  }),
);

it.effect(
  "runs a host's Claude Code on the gateway its user's settings name over their shell's, reading nothing else of the settings, and takes the gateway's token and header credentials out of what the service logs",
  () =>
    Effect.gen(function* () {
      const home = mkdtempSync(join(tmpdir(), "agent-runner-home-"));
      yield* Effect.addFinalizer(() => Effect.sync(() => rmSync(home, { recursive: true })));
      const token = "gateway-token-from-settings";
      const headerKey = "gateway-header-credential";
      mkdirSync(join(home, ".claude"));

      writeFileSync(
        join(home, ".claude", "settings.json"),
        JSON.stringify({
          env: {
            ANTHROPIC_BASE_URL: "http://127.0.0.1:8317",
            ANTHROPIC_AUTH_TOKEN: token,
            ANTHROPIC_CUSTOM_HEADERS: `X-Gateway-Key: ${headerKey}\nX-Org-Route: prod`,
            CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: "1",
          },
          hooks: { Stop: [] },
        }),
      );

      const leak: Step = { emit: compactionFailed(`${token} ${headerKey} for prod`) };

      const service = fakeService();

      const { cli, write, run } = yield* launch([leak, ...SHORT_TURN], service, {
        [RUNNER_ENV.BEARER]: BEARER,
        PATH: "/usr/bin",
        [RUNNER_ENV.PLACE]: RUNNER_PLACE.HOST,
        HOME: home,
        ANTHROPIC_BASE_URL: "http://shell.gateway.test",
      });

      yield* write(CONFIG);
      yield* write(FIRST_MESSAGE);
      yield* Fiber.join(run);

      const env = cli.options?.env;
      assert.equal(env?.ANTHROPIC_BASE_URL, "http://127.0.0.1:8317");
      assert.equal(env?.ANTHROPIC_AUTH_TOKEN, token);
      assert.equal(env?.CLAUDE_CODE_SUBPROCESS_ENV_SCRUB, undefined);
      assert.deepEqual(cli.options?.settingSources, ["project"]);
      assert.deepEqual(
        withoutAccepted(service.applied)[0]?.message,
        compactionFailed("[redacted] [redacted] for prod"),
      );
    }),
);

it.effect(
  "runs a host's Claude Code on the credential its launch was handed, past the gateway its user's shell and settings name, still in full access",
  () =>
    Effect.gen(function* () {
      const home = mkdtempSync(join(tmpdir(), "agent-runner-home-"));
      yield* Effect.addFinalizer(() => Effect.sync(() => rmSync(home, { recursive: true })));
      mkdirSync(join(home, ".claude"));

      writeFileSync(
        join(home, ".claude", "settings.json"),
        JSON.stringify({ env: { ANTHROPIC_BASE_URL: "http://127.0.0.1:8317" } }),
      );

      const { cli, write, run } = yield* launch(SHORT_TURN, fakeService(), {
        ...ENV,
        [RUNNER_ENV.PLACE]: RUNNER_PLACE.HOST,
        HOME: home,
        ANTHROPIC_BASE_URL: "http://shell.gateway.test",
        ANTHROPIC_AUTH_TOKEN: "shell-gateway-token",
      });

      yield* write(CONFIG);
      yield* write(FIRST_MESSAGE);
      yield* Fiber.join(run);

      const env = cli.options?.env;
      assert.equal(env?.[RUNNER_ENV.CLAUDE_TOKEN], CLAUDE_TOKEN);
      assert.equal(env?.ANTHROPIC_BASE_URL, undefined);
      assert.equal(env?.ANTHROPIC_AUTH_TOKEN, undefined);
      assert.equal(env?.CLAUDE_CODE_SUBPROCESS_ENV_SCRUB, undefined);
      assert.equal(cli.options?.permissionMode, "bypassPermissions");
    }),
);

it.effect(
  "runs a host's Claude Code on the gateway its launch was handed for the key, past the gateway its user's settings name and the headers its shell names",
  () =>
    Effect.gen(function* () {
      const home = mkdtempSync(join(tmpdir(), "agent-runner-home-"));
      yield* Effect.addFinalizer(() => Effect.sync(() => rmSync(home, { recursive: true })));
      mkdirSync(join(home, ".claude"));

      writeFileSync(
        join(home, ".claude", "settings.json"),
        JSON.stringify({ env: { ANTHROPIC_BASE_URL: "http://127.0.0.1:8317" } }),
      );

      const { cli, write, run } = yield* launch(SHORT_TURN, fakeService(), {
        [RUNNER_ENV.BEARER]: BEARER,
        PATH: "/usr/bin",
        [RUNNER_ENV.PLACE]: RUNNER_PLACE.HOST,
        [RUNNER_ENV.GATEWAY]: RUNNER_GATEWAY.HANDED,
        HOME: home,
        ANTHROPIC_BASE_URL: "http://192.168.1.20:8317",
        ANTHROPIC_AUTH_TOKEN: "handed-gateway-token",
        ANTHROPIC_CUSTOM_HEADERS: "X-Shell-Route: prod",
      });

      yield* write(CONFIG);
      yield* write(FIRST_MESSAGE);
      yield* Fiber.join(run);

      const env = cli.options?.env;
      assert.equal(env?.ANTHROPIC_BASE_URL, "http://192.168.1.20:8317");
      assert.equal(env?.ANTHROPIC_AUTH_TOKEN, "handed-gateway-token");
      assert.equal(env?.ANTHROPIC_CUSTOM_HEADERS, undefined);
    }),
);

it.effect(
  "a launch on an Anthropic API key hands the key to the CLI and takes it out of what the service logs",
  () =>
    Effect.gen(function* () {
      const apiKey = "account-api-key-for-tests";
      const service = fakeService();

      const leak: Step = { emit: compactionFailed(`key ${apiKey}`) };

      const { cli, write, run } = yield* launch([leak, ...SHORT_TURN], service, {
        [RUNNER_ENV.BEARER]: BEARER,
        [RUNNER_ENV.API_KEY]: apiKey,
        PATH: "/usr/bin",
      });

      yield* write(CONFIG);
      yield* write(FIRST_MESSAGE);
      yield* Fiber.join(run);

      assert.equal(cli.options?.env?.[RUNNER_ENV.API_KEY], apiKey);
      assert.ok(!JSON.stringify(service.applied).includes(apiKey));
    }),
);

it.effect("posts each event once and in order through posts Vespin failed or never answered", () =>
  Effect.gen(function* () {
    const service = fakeService([ANSWER.SERVER_ERROR, ANSWER.UNREACHABLE, ANSWER.TAKE_THEN_FAIL]);
    const { write, run } = yield* launch(SHORT_TURN, service);
    yield* write(CONFIG);
    yield* write(FIRST_MESSAGE);

    const exit = yield* settled(run);
    assert.ok(Exit.isSuccess(exit));
    assert.equal(exit.value, RUNNER_END.TURN_ENDED);
    assert.ok(service.posts() > 3);
    assert.deepEqual(kinds(service.applied), [
      "system/init",
      "assistant",
      "result/success",
      RUNNER_EVENT.END,
    ]);
    assert.deepEqual(
      service.applied.map(({ sequence }) => sequence),
      service.applied.map((_, index) => FIRST_SEQUENCE + index),
    );
    assert.equal(service.applied.length, 5);
  }),
);

function downUntil(service: ReturnType<typeof fakeService>, isUp: () => boolean): typeof service {
  return {
    ...service,
    layer: fakeHttpClientLayer((url, init) => {
      if (!isUp()) return Promise.reject(new Error("network is down"));

      return service.respond(url, init);
    }),
  };
}

it.effect(
  "posts every event in order once Vespin is back from an outage far longer than ten minutes",
  () =>
    Effect.gen(function* () {
      let up = false;
      const service = fakeService();

      const { write, run } = yield* launch(
        SHORT_TURN,
        downUntil(service, () => up),
      );

      yield* write(CONFIG);
      yield* write(FIRST_MESSAGE);

      for (let second = 0; second < 30 * 60; second += 1) yield* TestClock.adjust("1 second");
      assert.equal(run.pollUnsafe(), undefined, "the launch holds its run through the outage");
      assert.equal(service.applied.length, 0);
      up = true;

      const exit = yield* settled(run);
      assert.ok(Exit.isSuccess(exit));
      assert.equal(exit.value, RUNNER_END.TURN_ENDED);
      assert.deepEqual(kinds(service.applied), [
        "system/init",
        "assistant",
        "result/success",
        RUNNER_EVENT.END,
      ]);
      assert.deepEqual(
        service.applied.map(({ sequence }) => sequence),
        service.applied.map((_, index) => FIRST_SEQUENCE + index),
      );
    }),
);

const SERVER_RUNNING: StopReport = {
  background_tasks: [
    { id: "b1", type: "shell", status: "running", description: "Dev server", command: "serve" },
  ],
  session_crons: [],
};

const PARKED_ANSWER = SHORT_TURN.map(
  (step): Step => ("stopHook" in step ? { stopHook: SERVER_RUNNING } : step),
);

it.effect(
  "ends a turn as done once the background work it waits on has been quiet for an hour, counted anew from each answer",
  () =>
    Effect.gen(function* () {
      const service = fakeService();

      const { cli, write, run } = yield* launch(
        [...PARKED_ANSWER, { awaitPrompt: true }, ...PARKED_ANSWER],
        service,
      );

      const waits = () =>
        kinds(service.applied).filter((kind) => kind === RUNNER_EVENT.WAITING).length;

      yield* write({ ...CONFIG, warm: true });
      yield* write(FIRST_MESSAGE);

      while (waits() < 1) yield* TestClock.adjust("1 second");
      yield* TestClock.adjust("40 minutes");
      yield* write(FIRST_MESSAGE);

      while (waits() < 2) yield* TestClock.adjust("1 second");
      yield* TestClock.adjust("59 minutes");
      assert.equal(run.pollUnsafe(), undefined, "the turn still waits on its background work");

      for (let second = 0; second < 90; second += 1) yield* TestClock.adjust("1 second");
      const exit = run.pollUnsafe();
      assert.ok(exit !== undefined && Exit.isSuccess(exit), "the quiet hour ends the turn");
      assert.equal(exit.value, RUNNER_END.TURN_ENDED);
      assert.equal(kinds(service.applied).at(-1), RUNNER_EVENT.END);
      assert.equal(cli.closed, true);
    }),
);

it.effect("ends the launch, closing the CLI, when Vespin refuses its bearer", () =>
  Effect.gen(function* () {
    const service = fakeService([ANSWER.REFUSE]);
    const { cli, write, run } = yield* launch(STOPPED_TURN, service);
    yield* write(CONFIG);
    yield* write(FIRST_MESSAGE);

    const exit = yield* Fiber.await(run);
    assert.ok(Exit.isFailure(exit));
    const error = Cause.squash(exit.cause);
    assert.ok(error instanceof EventsUndelivered);
    assert.equal(error.transient, false);
    assert.equal(service.posts(), 1);
    assert.equal(cli.closed, true);
  }),
);

it.effect("denies Claude Code's workflows to a Manager and keeps them for a coder", () =>
  Effect.gen(function* () {
    const optionsOf = (config: RunnerConfig) =>
      Effect.gen(function* () {
        const { cli, write, run } = yield* launch(SHORT_TURN, fakeService());
        yield* write(config);
        yield* write(FIRST_MESSAGE);
        yield* Fiber.join(run);

        return cli.options;
      });

    const skillOff = { skillOverrides: { "workflow-authoring": "off" } };
    const coder = yield* optionsOf(CONFIG);
    expect(coder?.disallowedTools).not.toContain("Workflow");
    expect(coder?.settings).not.toMatchObject(skillOff);

    const manager = yield* optionsOf({ ...CONFIG, manager: true });
    expect(manager?.disallowedTools).toContain("Workflow");
    expect(manager?.settings).toMatchObject(skillOff);
  }),
);

it.effect(
  "hands Claude Code the compact window its launch names, and none where it names none",
  () =>
    Effect.gen(function* () {
      const settingsOf = (config: RunnerConfig) =>
        Effect.gen(function* () {
          const { cli, write, run } = yield* launch(SHORT_TURN, fakeService());
          yield* write(config);
          yield* write(FIRST_MESSAGE);
          yield* Fiber.join(run);

          return cli.options?.settings;
        });

      expect(yield* settingsOf(CONFIG)).not.toHaveProperty("autoCompactWindow");
      expect(yield* settingsOf({ ...CONFIG, autoCompactWindow: 200_000 })).toMatchObject({
        autoCompactWindow: 200_000,
      });
    }),
);

it.effect(
  "starts the CLI with the plan's options, Vespin's MCP server in process with no secret, and the bearer kept from the CLI and its commands",
  () =>
    Effect.gen(function* () {
      const service = fakeService();
      const { cli, write, run } = yield* launch(SHORT_TURN, service);
      yield* write(CONFIG);
      yield* write(FIRST_MESSAGE);
      yield* Fiber.join(run);

      const options = cli.options;
      assert.ok(options);
      assert.equal(options.cwd, CONFIG.cwd);
      assert.equal(options.pathToClaudeCodeExecutable, CONFIG.executable);
      assert.equal(options.model, CONFIG.model);
      assert.equal(options.effort, CONFIG.effort);
      assert.equal(options.resume, CONFIG.resume);
      assert.deepEqual(options.systemPrompt, {
        type: "preset",
        preset: "claude_code",
        append: CONFIG.append,
        snapshot: false,
      });
      assert.deepEqual(options.settingSources, ["project"]);
      assert.equal(options.permissionMode, "bypassPermissions");
      assert.equal(options.includePartialMessages, true);
      assert.deepEqual(options.extraArgs, { "thinking-display": "summarized" });

      for (const tool of ["Glob", "Grep", "TaskCreate", "TaskUpdate"]) {
        assert.ok(options.allowedTools?.includes(tool), tool);
      }

      for (const tool of [
        "ListAgents",
        "CronCreate",
        "PushNotification",
        "AskUserQuestion",
        "ScheduleWakeup",
        "ReportFindings",
      ]) {
        assert.ok(options.disallowedTools?.includes(tool), tool);
      }

      expect(options.settings).toMatchObject({
        skillOverrides: {
          loop: "off",
          schedule: "off",
          "update-config": "user-invocable-only",
        },
      });

      const { mcpServers, ...rest } = options;
      assert.deepEqual(mcpServers?.team, {
        type: "http",
        url: CONFIG.mcpUrl,
        headers: { authorization: `Bearer ${BEARER}`, connection: "close" },
        timeout: 800_000,
      });
      assert.ok(!JSON.stringify(rest).includes(BEARER));
      assert.equal(options.env?.[RUNNER_ENV.BEARER], undefined);
      assert.equal(options.env?.[RUNNER_ENV.CLAUDE_TOKEN], CLAUDE_TOKEN);
      assert.equal(options.env?.CLAUDE_CODE_MCP_STARTUP_WAIT_MS, "0");

      const inheritedEnv = {
        ...ENV,
        CLAUDE_CODE_PROMPT_CACHE_TTL: "1h",
        ENABLE_PROMPT_CACHING_1H: "1",
        FORCE_PROMPT_CACHING_5M: "1",
      };

      const cacheEnvOf = (config: RunnerConfig) =>
        Effect.gen(function* () {
          const launched = yield* launch(SHORT_TURN, fakeService(), inheritedEnv);
          yield* launched.write(config);
          yield* launched.write(FIRST_MESSAGE);
          yield* Fiber.join(launched.run);
          const env = launched.cli.options?.env;

          return [
            env?.CLAUDE_CODE_PROMPT_CACHE_TTL,
            env?.ENABLE_PROMPT_CACHING_1H,
            env?.FORCE_PROMPT_CACHING_5M,
          ];
        });

      assert.deepEqual(yield* cacheEnvOf(CONFIG), [undefined, undefined, "1"]);
      assert.deepEqual(yield* cacheEnvOf({ ...CONFIG, promptCacheHour: true }), [
        "1h",
        undefined,
        undefined,
      ]);
    }),
);

it.effect(
  "starts a host's claude process with no bearer or MCP address in its argv, listens on no port, and ends failed where it exits before it initializes",
  () =>
    Effect.gen(function* () {
      const directory = mkdtempSync(join(tmpdir(), "agent-runner-argv-"));
      const argvFile = join(directory, "argv");
      const executable = join(directory, "claude");
      writeFileSync(executable, `#!/bin/sh\nprintf '%s\\0' "$@" > '${argvFile}'\n`);
      chmodSync(executable, 0o755);
      const listen = vi.spyOn(Server.prototype, "listen");
      const service = fakeService();
      const stdin = yield* Queue.unbounded<string, Cause.Done>();

      const run = yield* runAgent({
        lines: Stream.fromQueue(stdin),
        env: { ...ENV, [RUNNER_ENV.PLACE]: RUNNER_PLACE.HOST },
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            claudeCodeLive,
            service.layer,
            fakeAppServer([]).layer,
            fakeProbe().layer,
            fakeCheckoutSnapshots().layer,
          ),
        ),
        Effect.forkScoped,
      );

      yield* Queue.offer(stdin, JSON.stringify({ ...CONFIG, executable, cwd: directory }));
      const ended = yield* Fiber.join(run);
      const listened = listen.mock.calls.length;
      vi.restoreAllMocks();

      const argv = readFileSync(argvFile, "utf8").split("\0");
      rmSync(directory, { recursive: true });
      assert.ok(argv.includes("--input-format"), "the stub CLI was started");
      assert.ok(argv.every((argument) => !argument.includes(BEARER)));
      assert.ok(argv.every((argument) => !argument.includes(CONFIG.mcpUrl)));
      assert.ok(argv.every((argument) => !argument.includes(LINEAR_SERVER.url)));
      assert.ok(!argv.includes("--mcp-config"));
      assert.equal(listened, 0, "the launch opened no listening socket");
      assert.equal(ended, RUNNER_END.FAILED);
      const last = service.applied.at(-1)?.message;
      assert.ok(last !== undefined && "reason" in last);
      assert.equal(last.reason, RUNNER_END.FAILED);
    }),
);

it.effect(
  "pulls its config from the service where its env names the lines, handing a line an earlier launch left ahead of it after the config",
  () =>
    Effect.gen(function* () {
      const service = fakeService();
      const linesUrl = "https://app.test/runner/lines?launch=7";
      const pulls: { readonly after: string | null; readonly bearer: string | null }[] = [];

      const pulled = [
        { seq: 3, text: JSON.stringify(FIRST_MESSAGE) },
        { seq: 4, text: JSON.stringify(CONFIG) },
      ];

      const layer = fakeHttpClientLayer(async (url, init) => {
        if (!url.startsWith("https://app.test/runner/lines")) return service.respond(url, init);
        const asked = new URL(url);
        assert.equal(asked.searchParams.get("launch"), "7");
        const after = Number(asked.searchParams.get("after"));
        pulls.push({
          after: asked.searchParams.get("after"),
          bearer: new Headers(init.headers).get("authorization"),
        });

        const lines = pulled.filter((line) => line.seq > after);

        return lines.length === 0 ? new Promise<Response>(() => {}) : Response.json({ lines });
      });

      const { cli, run } = yield* launch(
        SHORT_TURN,
        { ...service, layer },
        { ...ENV, [RUNNER_ENV.LINES_URL]: linesUrl },
      );

      const exit = yield* settled(run);
      assert.ok(Exit.isSuccess(exit));
      assert.equal(exit.value, RUNNER_END.TURN_ENDED);
      assert.deepEqual(
        cli.prompts.map((prompt) => prompt.message.content),
        [FIRST_MESSAGE.type === INPUT_LINE.MESSAGE ? FIRST_MESSAGE.content : []],
      );
      assert.deepEqual(pulls.slice(0, 2), [
        { after: "0", bearer: `Bearer ${BEARER}` },
        { after: "4", bearer: `Bearer ${BEARER}` },
      ]);
    }),
);

it.effect("shakes hands with the service once a launch, and marks its events", () =>
  Effect.gen(function* () {
    const service = fakeService();
    const { write, run } = yield* launch(SHORT_TURN, service);
    yield* write(CONFIG);
    yield* write(FIRST_MESSAGE);

    assert.equal(yield* Fiber.join(run), RUNNER_END.TURN_ENDED);
    const handshake = { protocol: RUNNER_PROTOCOL, harnessVersion: CLAUDE_CODE_PIN.VERSION };
    assert.deepEqual(service.handshakes, [handshake]);
    assert.deepEqual(JSON.parse(service.bodies[0] ?? "").handshake, handshake);
  }),
);

it.effect("ends its launch on the service's words when its protocol is refused", () =>
  Effect.gen(function* () {
    const protocolRefused = "Rebuild the sandbox image, then send a message to try again.";

    const service = makeFakeService({
      url: EVENTS_URL,
      firstSequence: FIRST_SEQUENCE,
      protocolRefused,
    });

    const { write, run } = yield* launch(SHORT_TURN, service);
    yield* write(CONFIG);

    assert.equal(yield* Fiber.join(run), RUNNER_END.FAILED);
    assert.deepEqual(
      service.applied.map(({ message }) => message),
      [
        {
          type: RUNNER_EVENT.END,
          reason: RUNNER_END.FAILED,
          failure: RUNNER_FAILURE.REFUSED,
          detail: protocolRefused,
        },
      ],
    );
  }),
);

it.effect("takes a stop while the service does not answer its handshake", () =>
  Effect.gen(function* () {
    const service = fakeService();

    const layer = fakeHttpClientLayer(async (url, init) =>
      JSON.parse(String(init.body)).events.length === 0
        ? new Response(null, { status: 503 })
        : service.respond(url, init),
    );

    const { write, run } = yield* launch(SHORT_TURN, { ...service, layer });
    yield* write(CONFIG);
    yield* write({ type: INPUT_LINE.STOP });

    assert.equal(yield* Fiber.join(run), RUNNER_END.STOPPED);
  }),
);

it.effect(
  "never starts the CLI without its bearer or a config line it can read, sequence numbers safe",
  () =>
    Effect.gen(function* () {
      const unsigned = yield* launch(SHORT_TURN, fakeService(), { PATH: "/usr/bin" });
      yield* unsigned.write(CONFIG);
      const withoutBearer = yield* Fiber.await(unsigned.run);

      const unreadable = yield* launch(SHORT_TURN, fakeService());
      yield* unreadable.writeText(JSON.stringify({ ...CONFIG, eventsUrl: undefined }));
      const withoutConfig = yield* Fiber.await(unreadable.run);

      const unsafe = yield* launch(SHORT_TURN, fakeService());
      yield* unsafe.write({ ...CONFIG, firstSequence: 2 ** 53 });
      const unsafeSequence = yield* Fiber.await(unsafe.run);

      for (const [exit, cli] of [
        [withoutBearer, unsigned.cli],
        [withoutConfig, unreadable.cli],
        [unsafeSequence, unsafe.cli],
      ] as const) {
        assert.ok(Exit.isFailure(exit));
        assert.ok(Cause.squash(exit.cause) instanceof RunnerFailed);
        assert.equal(cli.options, undefined);
      }
    }),
);

const REWOUND_CHAIN = [
  "10000000-0000-4000-8000-000000000001",
  "10000000-0000-4000-8000-000000000002",
  "10000000-0000-4000-8000-000000000003",
  "10000000-0000-4000-8000-000000000004",
];

const RESUMES: ReadonlyArray<{
  readonly resumed: string;
  readonly config: Pick<ClaudeCodeConfig, "rewindBefore" | "fork">;
  readonly fromLatestCompaction: true | undefined;
}> = [
  { resumed: "a resume", config: {}, fromLatestCompaction: true },
  {
    resumed: "a rewind",
    config: { rewindBefore: "10000000-0000-4000-8000-000000000003" },
    fromLatestCompaction: undefined,
  },
  { resumed: "a fork", config: { fork: true }, fromLatestCompaction: undefined },
];

it.effect.each(RESUMES)(
  "hands the CLI a store that loads $resumed's main transcript from its latest compaction only where it neither rewinds nor forks, and reads its subagents' once they are listed",
  ({ config, fromLatestCompaction }) =>
    Effect.gen(function* () {
      const service = fakeService();
      const { cli, write, run } = yield* launch(SHORT_TURN, service, ENV, REWOUND_CHAIN);
      yield* write({ ...CONFIG, ...config, transcriptsUrl: "https://app.test/runner/transcripts" });
      yield* write(FIRST_MESSAGE);
      yield* Fiber.join(run);

      const loads = vi
        .spyOn(globalThis, "fetch")
        .mockImplementation(async () =>
          Response.json({ url: null, entries: [], next: null, subkeys: ["subagents/agent-1"] }),
        );

      const key = { projectKey: "p", sessionId: CONFIG.resume ?? "" };

      yield* Effect.promise(async () => {
        await cli.options?.sessionStore?.load(key);
        await cli.options?.sessionStore?.listSubkeys?.(key);
      });

      const asked = loads.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
      const main = asked.find(({ call }) => call === RUNNER_TRANSCRIPTS.CALL.LOAD_PAGE);
      const subagent = asked.at(-1);
      vi.restoreAllMocks();

      assert.equal(main.fromLatestCompaction, fromLatestCompaction);
      assert.equal(subagent?.key.subpath, "subagents/agent-1");
    }),
);

it.effect(
  "times Claude's first streamed block from the prompt it was handed, the span carrying the request's input tokens",
  () =>
    Effect.gen(function* () {
      const sentry = yield* fakeSentry;
      const { write, run } = yield* launch(STREAMED_TURN, fakeService());

      yield* write({
        ...CONFIG,
        trace: { dsn: sentry.dsn, environment: "test", sentryTrace: SENTRY_TRACE },
      });
      yield* write(FIRST_MESSAGE);
      yield* Fiber.join(run);

      const chunk = sentSpan(sentry.spans, RUNNER_SPAN.FIRST_CHUNK);

      assert.deepEqual([chunk?.status, chunk?.attributes.input_tokens], ["ok", 152_000]);
    }),
);

it.effect(
  "hydrates file-backed image blocks from disk as base64 vision inputs and degrades missing files to text",
  () =>
    Effect.gen(function* () {
      const folder = mkdtempSync(join(tmpdir(), "vespin-runner-images-"));

      try {
        const imagePath = join(folder, "shot.png");
        const bytes = Buffer.from("iVBORw0KGgo=", "base64");
        writeFileSync(imagePath, bytes);
        const missingPath = join(folder, "missing.png");
        const { cli, write, run } = yield* launch(SHORT_TURN, fakeService());
        yield* write(CONFIG);
        yield* write({
          type: INPUT_LINE.MESSAGE,
          content: [
            { type: "text", text: "Check both screenshots." },
            {
              type: "image",
              source: { type: "file", media_type: IMAGE_MEDIA_TYPE.PNG, path: imagePath },
            },
            {
              type: "image",
              source: { type: "file", media_type: IMAGE_MEDIA_TYPE.PNG, path: missingPath },
            },
          ],
        });
        yield* Fiber.join(run);

        expect(cli.prompts[0]?.message.content).toStrictEqual([
          { type: "text", text: "Check both screenshots." },
          {
            type: "image",
            source: {
              type: "base64",
              media_type: IMAGE_MEDIA_TYPE.PNG,
              data: bytes.toString("base64"),
            },
          },
          {
            type: "text",
            text: `[an image (${IMAGE_MEDIA_TYPE.PNG}) at ${missingPath} could not be read]`,
          },
        ]);
      } finally {
        rmSync(folder, { recursive: true, force: true });
      }
    }),
);
