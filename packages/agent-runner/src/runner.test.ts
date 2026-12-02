/**
 * runner.test.ts -- one launch of the runner against a scripted CLI playing P00's recorded stream and a fake service: the config line in, messages in, Stop, every event out in order through failed posts, a heartbeat while the CLI says nothing, and the launch's end where the agent's turn ends.
 */

import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "@effect/vitest";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { Cause, Effect, Exit, Fiber, Layer, Queue, Stream } from "effect";
import { TestClock } from "effect/testing";
import { vi } from "vitest";
import { claudeCodeLive } from "./claude-code.js";
import { EventsUndelivered } from "./events.js";
import { RunnerFailed } from "./launch.js";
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
  RUNNER_PLACE,
  type RunnerConfig,
  type RunnerEvent,
} from "./protocol.js";
import { runAgent } from "./runner.js";
import { fakeAppServer } from "./testing/fake-app-server.js";
import {
  fakeCheckoutSnapshots,
  fakeFilesOf,
  fakeSnapshotOf,
} from "./testing/fake-checkout-snapshots.js";
import { fakeClaudeCode } from "./testing/fake-claude-code.js";
import { fakeProbe } from "./testing/fake-probe.js";
import { ANSWER, type Answer, makeFakeService } from "./testing/fake-service.js";
import {
  ASKED_COMMAND,
  ASKED_STOPPED_TURN,
  ASKED_TURN,
  BASH_ASK,
  FOLLOW_UP_TURNS,
  SHORT_TURN,
  STOPPED_COMMAND,
  STOPPED_TURN,
  type Step,
  TURN_DONE,
  WORKFLOW_TURN,
} from "./testing/recorded-stream.js";

const BEARER = "runner-bearer-for-tests";

/**
 * What the CLI's credential variable holds, which the runner hands on and
 * takes out of every event alike: in a sandbox the launch's placeholder, on a
 * host the plan's token. Note the quote, the backslash, and the newline, which
 * a token's JSON spells escaped.
 */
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
  integrations: [{ name: "linear", url: "https://app.test/runner/mcp/integrations/linear" }],
};

/** The integration server the config hands the agent. */
const LINEAR_SERVER = { name: "linear", url: "https://app.test/runner/mcp/integrations/linear" };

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

/** The fake events route these launches post to. */
function fakeService(answers: readonly Answer[] = [], watchFor?: string) {
  return makeFakeService({
    url: EVENTS_URL,
    firstSequence: FIRST_SEQUENCE,
    answers,
    watchFor,
  });
}

/** The events applied, less each ACCEPTED, which its own test follows, so a turn's shape reads alone. */
function withoutAccepted(events: readonly RunnerEvent[]): RunnerEvent[] {
  return events.filter(
    ({ message }) => !("type" in message && message.type === RUNNER_EVENT.ACCEPTED),
  );
}

/** The `type`, and `subtype` where it has one, of each message applied but an ACCEPTED, in order. */
function kinds(events: readonly RunnerEvent[]): string[] {
  return withoutAccepted(events).map(({ message }) => {
    if (!("type" in message)) return message.method;
    const subtype = "subtype" in message ? message.subtype : undefined;

    return subtype === undefined ? message.type : `${message.type}/${subtype}`;
  });
}

/** One launch over stdin lines the test writes, against a fake CLI and a fake service. */
function launch(
  steps: readonly Step[],
  service: ReturnType<typeof fakeService>,
  env: Record<string, string> = ENV,
  chain: readonly string[] | null = [],
  answering = true,
  probe = fakeProbe(),
  changed = false,
) {
  return Effect.gen(function* () {
    const cli = yield* fakeClaudeCode(steps, chain, answering);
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
          probe.layer,
          fakeCheckoutSnapshots(false, changed).layer,
        ),
      ),
      Effect.forkScoped,
    );

    return {
      cli: cli.record,
      prompted: cli.prompted,
      release: cli.release,
      write,
      writeText,
      run,
      probed: probe.record,
      closeStdin: Queue.end(stdin),
    };
  });
}

/** A launch's outcome, with the test clock moved on until it has one, for the retries' waits. */
function settled<A, E>(fiber: Fiber.Fiber<A, E>) {
  return Effect.gen(function* () {
    for (;;) {
      const exit = fiber.pollUnsafe();

      if (exit !== undefined) return exit;
      yield* TestClock.adjust("1 second");
    }
  });
}

it.effect("posts a waiting turn in order and ends the launch only once nothing is pending", () =>
  Effect.gen(function* () {
    const service = fakeService();
    const { cli, write, run } = yield* launch(WORKFLOW_TURN, service);
    yield* write(CONFIG);
    yield* write(FIRST_MESSAGE);

    assert.equal(yield* Fiber.join(run), RUNNER_END.TURN_ENDED);
    assert.deepEqual(kinds(service.applied), [
      "system/init",
      "assistant",
      "user",
      "assistant",
      "user",
      "assistant",
      "assistant",
      "result/success",
      RUNNER_EVENT.WAITING,
      "stream_event",
      "stream_event",
      "assistant",
      "result/success",
      RUNNER_EVENT.END,
    ]);
    assert.deepEqual(
      service.applied.map(({ sequence }) => sequence),
      service.applied.map((_, index) => FIRST_SEQUENCE + index),
    );
    const posted = withoutAccepted(service.applied);
    const waiting = posted[8]?.message;
    assert.ok(waiting !== undefined && "type" in waiting && waiting.type === RUNNER_EVENT.WAITING);
    assert.equal(waiting.background_tasks.length, 1);
    assert.equal(waiting.session_crons.length, 1);
    assert.ok(JSON.stringify(posted[11]?.message).includes(TURN_DONE.FIRST));
    assert.deepEqual(service.applied.at(-1)?.message, {
      type: RUNNER_EVENT.END,
      reason: RUNNER_END.TURN_ENDED,
    });

    assert.deepEqual(cli.prompts[0]?.message, {
      role: "user",
      content: FIRST_MESSAGE.type === INPUT_LINE.MESSAGE ? FIRST_MESSAGE.content : [],
    });
    assert.equal(cli.prompts[0]?.priority, undefined);
    assert.equal(cli.closed, true);
    assert.ok(service.bearers.every((header) => header === `Bearer ${BEARER}`));
  }),
);

it.effect(
  "hands a stop to the CLI during a long foreground command, and a message and a model change while the turn runs",
  () =>
    Effect.gen(function* () {
      const service = fakeService([], STOPPED_COMMAND);
      const { cli, prompted, write, run } = yield* launch(STOPPED_TURN, service);
      yield* write(CONFIG);
      yield* write({
        type: INPUT_LINE.MESSAGE,
        content: [{ type: "text", text: "Run sleep 600." }],
      });
      yield* service.seen;

      yield* write({
        type: INPUT_LINE.MESSAGE,
        content: [{ type: "text", text: "And then stop." }],
      });
      yield* Queue.take(prompted);
      yield* Queue.take(prompted);
      yield* write({
        type: INPUT_LINE.MODEL,
        model: "claude-opus",
        effort: EFFORT.LOW,
        fast: true,
      });
      yield* write({ type: INPUT_LINE.MODEL, fast: false });
      yield* write({ type: INPUT_LINE.STOP });

      assert.equal(yield* Fiber.join(run), RUNNER_END.STOPPED);
      assert.equal(cli.interrupts, 1);
      assert.deepEqual(
        cli.prompts.map((prompt) => prompt.priority),
        [undefined, "next"],
      );
      assert.deepEqual(cli.models, ["claude-opus"]);
      assert.deepEqual(cli.efforts, [EFFORT.LOW]);
      assert.deepEqual(cli.fastModes, [true, false]);
      assert.deepEqual(kinds(service.applied).slice(-2), [
        "result/error_during_execution",
        RUNNER_EVENT.END,
      ]);
      assert.deepEqual(service.applied.at(-1)?.message, {
        type: RUNNER_EVENT.END,
        reason: RUNNER_END.STOPPED,
      });
    }),
);

const ASK_CONFIG: RunnerConfig = { ...CONFIG, permissionMode: PERMISSION_MODE.ASK };

/** The ask events the service took, in order. */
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
        // The CLI's suggested rule names a prefix, which the member's Always allow keeps past the launch.
        commandPrefix: ["cat"],
      });
      // The ask carries the start of a long command, while the CLI is handed it whole.
      const command = String(input.command);
      assert.ok(command.length < ASKED_COMMAND.length / 2);
      assert.ok(ASKED_COMMAND.startsWith(command.slice(0, -1)));
      assert.equal(input.description, BASH_ASK.input.description);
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

      // The starter's always-allowed commands, one no plain prefix, which would widen its rule.
      const allowedCommands = [
        ["pnpm", "test"],
        ["git", "log;rm"],
      ];

      yield* write({ ...CONFIG, permissionMode: mode, allowedCommands });
      yield* write(FIRST_MESSAGE);
      yield* Fiber.join(run);

      const options = cli.options;
      assert.ok(options);
      assert.equal(options.permissionMode, cliMode);
      // Under full access nothing could call it.
      assert.equal(options.canUseTool !== undefined, asking);

      for (const unasked of ["Read", "WebFetch"]) {
        assert.equal(options.allowedTools?.includes(unasked), asking, unasked);
      }

      // Our server is named in every mode, so the first turn waits on it; an integration is allowed by a hook
      // in a mode that asks, since a rule naming it would hold the first turn while it connects.
      assert.ok(options.allowedTools?.includes("mcp__team"));
      assert.ok(!options.allowedTools?.includes("mcp__linear"));

      const integrationHook = options.hooks?.PreToolUse?.find(
        (matcher) =>
          matcher.matcher !== undefined &&
          new RegExp(matcher.matcher).test("mcp__linear__list_issues"),
      );

      assert.equal(integrationHook !== undefined, asking);

      if (integrationHook !== undefined) {
        const [allow] = integrationHook.hooks;
        assert.ok(allow);

        const answer = yield* Effect.promise(() =>
          allow(
            {
              hook_event_name: "PreToolUse",
              tool_name: "mcp__linear__list_issues",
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

      for (const asked of ["Bash", "Edit", "Write", "NotebookEdit"]) {
        assert.ok(!options.allowedTools?.includes(asked), asked);
      }

      assert.deepEqual(
        options.allowedTools?.filter((rule) => rule.startsWith("Bash(")),
        asking ? ["Bash(pnpm test *)"] : [],
      );
    }),
);

it.effect("takes the launch's secrets out of every event it posts", () =>
  Effect.gen(function* () {
    const service = fakeService();

    const leak: Step = {
      emit: {
        type: "assistant",
        message: {
          content: [
            { type: "text", text: `${CLAUDE_TOKEN} ${BEARER}` },
            { type: "text", text: "a literal \\n stays" },
          ],
        },
        parent_tool_use_id: null,
      },
    };

    const { write, run } = yield* launch([leak, ...SHORT_TURN], service);
    yield* write(CONFIG);
    yield* write(FIRST_MESSAGE);
    yield* Fiber.join(run);

    assert.deepEqual(withoutAccepted(service.applied)[0]?.message, {
      type: "assistant",
      message: {
        content: [
          { type: "text", text: "[redacted] [redacted]" },
          { type: "text", text: "a literal \\n stays" },
        ],
      },
      parent_tool_use_id: null,
    });
    const posted = JSON.stringify(service.applied);

    for (const secret of [CLAUDE_TOKEN, BEARER]) {
      assert.ok(!posted.includes(JSON.stringify(secret).slice(1, -1)));
    }
  }),
);

it.effect(
  "runs a host's Claude Code on the gateway its user's settings name over their shell's, reading nothing else of the settings, and takes the gateway's token and header credentials out of every event",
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

      const leak: Step = {
        emit: {
          type: "assistant",
          message: { content: [{ type: "text", text: `${token} ${headerKey} for prod` }] },
          parent_tool_use_id: null,
        },
      };

      const service = fakeService();

      const { cli, write, run } = yield* launch([leak, ...SHORT_TURN], service, {
        ...ENV,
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
      assert.equal(env?.[RUNNER_ENV.CLAUDE_TOKEN], undefined);
      assert.deepEqual(cli.options?.settingSources, ["project"]);
      // Note that a header's credential is taken out on its own, and a routing header's short value left in the words.
      assert.deepEqual(withoutAccepted(service.applied)[0]?.message, {
        type: "assistant",
        message: { content: [{ type: "text", text: "[redacted] [redacted] for prod" }] },
        parent_tool_use_id: null,
      });
    }),
);

it.effect(
  "a launch on an Anthropic API key hands the key to the CLI and takes it out of every event",
  () =>
    Effect.gen(function* () {
      const apiKey = "account-api-key-for-tests";
      const service = fakeService();

      const leak: Step = {
        emit: {
          type: "assistant",
          message: { content: [{ type: "text", text: `key ${apiKey}` }] },
          parent_tool_use_id: null,
        },
      };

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

/** A fake service that answers nothing, as a network that is down does, until `isUp` says it is back. */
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

it.effect(
  "posts each message's uuid as accepted ahead of handing it to the CLI, which takes it as the prompt's own, and ends with the files the turn changed",
  () =>
    Effect.gen(function* () {
      const service = fakeService([], "Working on the first message.");

      const { cli, prompted, release, write, run } = yield* launch(
        FOLLOW_UP_TURNS,
        service,
        ENV,
        [],
        true,
        fakeProbe(),
        true,
      );

      const first = "6f1c2a4e-3b7d-4c8e-9a0b-1d2e3f405162";
      yield* write(CONFIG);
      yield* write({ ...FIRST_MESSAGE, uuid: first });
      yield* service.seen;
      // A line that names no uuid is still accepted, under one the runner minted.
      yield* write({ type: INPUT_LINE.MESSAGE, content: [{ type: "text", text: "Also this." }] });
      yield* Queue.take(prompted);
      yield* Queue.take(prompted);
      yield* release;

      assert.equal(yield* Fiber.join(run), RUNNER_END.TURN_ENDED);

      const accepted = service.applied.filter(
        ({ message }) => "type" in message && message.type === RUNNER_EVENT.ACCEPTED,
      );

      // The first message opens a turn, so its ACCEPTED carries the checkout as it stood before it; the second landed in that turn, so its carries none.
      assert.deepEqual(
        accepted.map(({ message }) => message),
        cli.prompts.map((prompt, index) => ({
          type: RUNNER_EVENT.ACCEPTED,
          uuid: prompt.uuid,
          ...(index === 0 ? { snapshot: fakeSnapshotOf(CONFIG.cwd, first) } : undefined),
        })),
      );
      assert.equal(cli.prompts[0]?.uuid, first);
      assert.notEqual(cli.prompts[1]?.uuid, undefined);
      assert.deepEqual(service.applied[0]?.message, accepted[0]?.message);
      // The turn the launch's end ended says what it changed since the snapshot its first message opened on.
      assert.deepEqual(service.applied.at(-1)?.message, {
        type: RUNNER_EVENT.END,
        reason: RUNNER_END.TURN_ENDED,
        files: fakeFilesOf(fakeSnapshotOf(CONFIG.cwd, first).commit),
      });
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
      });
      assert.deepEqual(options.settingSources, ["project"]);
      assert.equal(options.permissionMode, "bypassPermissions");
      assert.equal(options.includePartialMessages, true);
      // A thought's words reach the transcript only where the CLI asks for them summarized.
      assert.deepEqual(options.extraArgs, { "thinking-display": "summarized" });

      // The tools the prompt names that CLI 2.1.304 leaves out of its default set, and the built-ins beside our own.
      for (const tool of ["Glob", "Grep", "TaskCreate", "TaskUpdate"]) {
        assert.ok(options.allowedTools?.includes(tool), tool);
      }

      // The CLI's own wakeup among them, since it holds the sandbox up for the whole wait.
      for (const tool of [
        "ListAgents",
        "CronCreate",
        "PushNotification",
        "AskUserQuestion",
        "ScheduleWakeup",
      ]) {
        assert.ok(options.disallowedTools?.includes(tool), tool);
      }

      // In the cloud's sandbox the CLI reaches our server over HTTP under the bearer, which no other option carries.
      const { mcpServers, ...rest } = options;
      assert.deepEqual(mcpServers?.team, {
        type: "http",
        url: CONFIG.mcpUrl,
        headers: { authorization: `Bearer ${BEARER}` },
        timeout: 800_000,
      });
      assert.ok(!JSON.stringify(rest).includes(BEARER));
      assert.equal(options.env?.[RUNNER_ENV.BEARER], undefined);
      assert.equal(options.env?.[RUNNER_ENV.CLAUDE_TOKEN], CLAUDE_TOKEN);
      // A command's Playwright looks for its browsers in its own package: the image's where it installed them, a repository's where the agent may install them.
      assert.equal(options.env?.PLAYWRIGHT_BROWSERS_PATH, "0");
      // The first turn waits on no server the CLI may connect in the background.
      assert.equal(options.env?.CLAUDE_CODE_MCP_STARTUP_WAIT_MS, "0");

      // The main conversation alone keeps its prompt cache for an hour, and only where the config asks for it,
      // whatever the runner's own environment holds.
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
      // A CLI that writes down the argv it was started with and exits.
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

/** The stored session a rewind cuts: two answered prompts, each followed by the answer's entries. */
const REWOUND_CHAIN = [
  "10000000-0000-4000-8000-000000000001",
  "10000000-0000-4000-8000-000000000002",
  "10000000-0000-4000-8000-000000000003",
  "10000000-0000-4000-8000-000000000004",
];

/** A resume of each kind, and whether its store loads the main transcript from the latest compaction. */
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
  "hands the CLI a store that loads $resumed's main transcript from its latest compaction only where it neither rewinds nor forks",
  ({ config, fromLatestCompaction }) =>
    Effect.gen(function* () {
      const service = fakeService();
      const { cli, write, run } = yield* launch(SHORT_TURN, service, ENV, REWOUND_CHAIN);
      yield* write({ ...CONFIG, ...config, transcriptsUrl: "https://app.test/runner/transcripts" });
      yield* write(FIRST_MESSAGE);
      yield* Fiber.join(run);

      const loads = vi
        .spyOn(globalThis, "fetch")
        .mockImplementation(async () => Response.json({ entries: [], next: null }));

      yield* Effect.promise(async () =>
        cli.options?.sessionStore?.load({ projectKey: "p", sessionId: CONFIG.resume ?? "" }),
      );
      const [, init] = loads.mock.calls[0] ?? [];
      vi.restoreAllMocks();

      assert.equal(JSON.parse(String(init?.body)).fromLatestCompaction, fromLatestCompaction);
    }),
);
