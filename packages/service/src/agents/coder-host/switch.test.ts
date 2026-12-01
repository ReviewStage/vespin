import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { INPUT_LINE, RUNNER_END, RUNNER_EVENT, RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import { Database, type DatabaseServices, type StoreFailure } from "@repo/database/core/query";
import {
  type Agent,
  createAgent,
  latestTurnsOfReached,
  readAgent,
  readAgentRouting,
} from "@repo/database/models/agent-store";
import { registerDevice } from "@repo/database/models/device-store";
import { sealProviderKey } from "@repo/database/models/provider-key-seal";
import { saveProviderKey } from "@repo/database/models/provider-key-store";
import { setWorkspaceExperiment } from "@repo/database/models/workspace-experiment-store";
import { storeWriter } from "@repo/database/models/writer";
import { user } from "@repo/database/schemas/auth";
import { messages } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { DEVICE_LAYOUT, getTestDB, startTask } from "@repo/database/testing";
import {
  AGENT_PERMISSION_MODE,
  type AgentPermissionMode,
} from "@repo/features/agent-approval-wire";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import type { ModelChoice } from "@repo/features/models-wire";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  type ProviderKeyProvider,
} from "@repo/features/provider-key-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { fixtureToken } from "@repo/sandbox/vercel/testing";
import { EXPERIMENT } from "@repo/settings";
import { MESSAGE_ROLE, TURN_STATUS, type WireRecord } from "@repo/wire";
import { GOAL_PART, SESSION_CLEARED_PART } from "@repo/wire/ui-messages";
import { MockLanguageModelV4 } from "ai/test";
import { and, asc, eq, sql } from "drizzle-orm";
import { Effect, Layer, Option, Redacted, Result } from "effect";
import { afterEach, vi } from "vitest";
import { HOSTED_API_ERROR, type HostedApiError } from "../../core.js";
import { HostedEnvironment } from "../../environment.js";
import { recordingProductAnalytics, SERVER_EVENT } from "../../events/server-events.js";
import { transcriptRow } from "../../testing/agents-app-support.js";
import { NO_GITHUB } from "../../testing/github-app-fake.js";
import {
  eventsRoute,
  numbered,
  RIG_ENVIRONMENT,
  RIG_ORIGIN,
  rigKeyRing,
  sandboxLaunch,
  sandboxLines,
  writtenLine,
} from "../../testing/runner-rig.js";
import {
  readClaudeCodeConfig,
  readCodexConfig,
  runnerSandboxApi,
  stdinRead,
} from "../../testing/runner-sandbox-fake.js";
import { agentMachinesLayer } from "../machine/agent-machines.js";
import { SESSION_SEND_OUTCOME } from "../sessions/agent-sessions.js";
import { AgentImage } from "./agent-image.js";
import { CODER } from "./bounds.js";
import { claudeCodeSessions } from "./claude-code-sessions.js";
import { codexSessions } from "./codex-sessions.js";
import type { SummaryModelOf } from "./replay-summary.js";
import type { RunnerSessionsOptions } from "./runner-sessions.js";
import { NativeAgentSessions } from "./runtime-sessions.js";
import { switchedAgent } from "./switch.js";
import { crossesSwitch } from "./switch-guard.js";
import { CODER_TOOL_SET } from "./tool-set.js";

/**
 * An agent switched mid-chat to another provider's harness and back, end to
 * end through the service: the switch (`switchedAgent`), each harness's
 * sessions, the events route, and the store are the service's own; only the
 * runner, Vercel, and the summary's model are faked. Synthetic accounts,
 * tokens, and ids throughout.
 */

/** What every case runs over: the store, and sandboxes kept in memory. */
const SUITE = Layer.merge(getTestDB(), memorySandbox().layer);

const CLAUDE = "anthropic/claude-opus-5.5";
const GPT = "openai/gpt-6.1-sol";
const CURSOR = "cursor/composer-2.5";
const SESSION = "00000000-0000-4000-8000-000000000001";
const THREAD = "00000000-0000-4000-8000-000000000002";
const CLAUDE_TOP = { parent_tool_use_id: null, session_id: SESSION };

/** How many steps of the long history are written, and how long each one's words run: together past the fallback window's room, one alone well within it. */
const LONG_STEPS = 4;
const STEP_CHARS = 120_000;

/** A turn the runner finished, as each harness posts it. */
const FINISHED = {
  [RUNNER_HARNESS.CLAUDE_CODE]: (lineId: string): readonly unknown[] => [
    { type: RUNNER_EVENT.ACCEPTED, uuid: lineId },
    { type: "system", subtype: "init", ...CLAUDE_TOP },
    {
      type: "assistant",
      message: { id: `msg-${randomUUID()}`, content: [{ type: "text", text: "Done." }] },
      uuid: randomUUID(),
      ...CLAUDE_TOP,
    },
    { type: "result", subtype: "success", is_error: false, ...CLAUDE_TOP },
    { type: RUNNER_EVENT.END, reason: RUNNER_END.TURN_ENDED },
  ],
  [RUNNER_HARNESS.CODEX]: (lineId: string): readonly unknown[] => [
    { type: RUNNER_EVENT.ACCEPTED, uuid: lineId },
    {
      method: "turn/started",
      params: { threadId: THREAD, turnId: "turn-1", turn: { id: "turn-1" } },
    },
    {
      method: "turn/completed",
      params: { threadId: THREAD, turnId: "turn-1", turn: { id: "turn-1", status: "completed" } },
    },
    { type: RUNNER_EVENT.END, reason: RUNNER_END.TURN_ENDED },
  ],
} as const;

/** The summary's model, answering one recap whatever it is asked. */
const RECAP = "Recap of the oldest steps.";

const recapModel: SummaryModelOf = () =>
  Effect.succeed({
    model: new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [{ type: "text", text: RECAP }],
        finishReason: { unified: "stop", raw: "stop" },
        usage: {
          inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 1, text: 1, reasoning: 0 },
        },
        warnings: [],
      }),
    }),
    providerOptions: {},
  });

/** An API key of the provider's saved for the account, sealed as Settings saves it. */
const savedKey = (userId: string, provider: ProviderKeyProvider) => {
  const owner = { userId, provider, kind: PROVIDER_KEY_KIND.API_KEY };

  return saveProviderKey(
    userId,
    provider,
    owner.kind,
    sealProviderKey(rigKeyRing(), owner, Redacted.make(`sk-fixture-${randomUUID()}`)),
    "sk-…",
    null,
    new Date(0),
  );
};

/** What an account of a case keeps and runs. */
interface AccountAsked {
  readonly keys: readonly ProviderKeyProvider[];
  readonly model: string;
  readonly switchOn: boolean;
  readonly onMac?: boolean;
  readonly permissionMode?: AgentPermissionMode;
}

/** An account keeping an API key of each provider named, its workspace's switch on or off, and one agent on the model given, in no repository. */
const accountWith = (asked: AccountAsked) =>
  Effect.gen(function* () {
    const userId = `user-${randomUUID()}`;
    yield* Effect.flatMap(Database, (db) =>
      db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
    );

    for (const provider of asked.keys) yield* savedKey(userId, provider);
    const deviceId = randomUUID();

    // Note that the Mac registered no Codex, so it runs Claude Code alone.
    if (asked.onMac === true) {
      yield* registerDevice(userId, { id: deviceId, name: "Studio", ...DEVICE_LAYOUT });
    }

    const task = yield* startTask(userId, { name: "Teammate invitations" });

    const started = yield* createAgent(userId, {
      taskId: task.id,
      idempotencyKey: randomUUID(),
      model: asked.model,
      effort: "high",
      descriptionSnapshot: "# Teammate invitations\n",
      prompt: null,
      repository: null,
      runtime: asked.model === GPT ? CONVERSATION_RUNTIME.CODEX : CONVERSATION_RUNTIME.CLAUDE_CODE,
      ...(asked.permissionMode === undefined
        ? undefined
        : { permissionMode: asked.permissionMode }),
      ...(asked.onMac === true ? { machine: AGENT_MACHINE.DEVICE, deviceId } : undefined),
    });

    const agent = Option.getOrThrow(started).agent;

    if (asked.switchOn) {
      yield* setWorkspaceExperiment({
        organizationId: agent.organizationId,
        experiment: EXPERIMENT.HARNESS_SWITCH,
        on: true,
        by: userId,
      });
    }

    return { userId, agent };
  });

/** Each harness's sessions acting for the account, over one sandbox fake, and the layer that reaches them by runtime. */
const harnessesOf = (userId: string) =>
  Effect.gen(function* () {
    const api = runnerSandboxApi();
    const sequence = { next: 1 };

    const options: RunnerSessionsOptions = {
      userId,
      eventsUrl: `${RIG_ORIGIN}/api/agents/runner/events`,
      linesUrl: `${RIG_ORIGIN}/api/agents/runner-lines`,
      mcpUrl: `${RIG_ORIGIN}/api/agents/mcp`,
      transcriptsUrl: `${RIG_ORIGIN}/api/agents/runner-transcripts`,
      picturesUrl: `${RIG_ORIGIN}/api/agents/runner-pictures`,
      tokenUrl: `${RIG_ORIGIN}/api/agents/runner-token`,
      integrations: () => Effect.succeed([]),
      instructions: () => Effect.succeed("You are a Vespin coding agent."),
      nextSequence: () => Effect.sync(() => sequence.next),
    };

    const environment = Layer.succeed(HostedEnvironment, RIG_ENVIRONMENT);

    const built = Layer.mergeAll(
      api.layer,
      agentMachinesLayer({ run: (effect) => Effect.runPromise(effect) }).pipe(
        Layer.provide(Layer.merge(api.layer, environment)),
      ),
      environment,
      NO_GITHUB,
      Layer.succeed(AgentImage, {
        reference: Effect.succeed("agent-image:fixture"),
        runner: Effect.succeed([]),
      }),
    );

    const claude = yield* claudeCodeSessions(options).pipe(Effect.provide(built));
    const codex = yield* codexSessions(options).pipe(Effect.provide(built));

    const reached = Layer.succeed(NativeAgentSessions, {
      sessions: (runtime, account) =>
        account !== userId
          ? Option.none()
          : runtime === CONVERSATION_RUNTIME.CODEX
            ? Option.some(Effect.succeed(codex))
            : runtime === CONVERSATION_RUNTIME.CLAUDE_CODE
              ? Option.some(Effect.succeed(claude))
              : Option.none(),
    });

    const launches = Effect.forEach(api.commands, (command) => sandboxLaunch(api, userId, command));

    return { api, sequence, claude, codex, reached, launches };
  });

/** The agent as its row stands now. */
const agentNow = (agent: Agent) =>
  Effect.map(readAgent(agent.userId, agent.id), (read) => Option.getOrThrow(read));

/** The turn's own words that lead the newest launch's first line: its note and replay among them. */
const openingOf = (userId: string, command: Parameters<typeof sandboxLines>[1] | undefined) =>
  Effect.gen(function* () {
    assert.ok(command !== undefined, "the launch started");
    const [line] = yield* sandboxLines(userId, command);
    assert.ok(line?.type === INPUT_LINE.MESSAGE);
    const [lead] = line.content;

    return lead?.type === "text" ? lead.text : "";
  });

/** The files a switch's oldest steps were written to, as the sandbox was handed them: each path and its text. */
const olderStepsUploaded = (api: ReturnType<typeof runnerSandboxApi>) =>
  api.uploads.flatMap((upload) => [...upload].filter(([path]) => path.endsWith("/older-steps.md")));

/** The ids of the developer's lines of the conversation, oldest first. */
const lineIds = (agent: Agent) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const rows = yield* db
      .select({ id: messages.id })
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, agent.conversationId),
          eq(messages.role, MESSAGE_ROLE.USER),
        ),
      )
      .orderBy(asc(messages.seq));

    return rows.map((row) => row.id);
  });

/** The switch marks of the conversation, oldest first: the harnesses each moved between. */
const switchMarks = (agent: Agent) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const rows = yield* db
      .select({ parts: messages.parts })
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, agent.conversationId),
          sql`${messages.parts} @> ${JSON.stringify([{ type: SESSION_CLEARED_PART }])}::jsonb`,
        ),
      )
      .orderBy(asc(messages.seq));

    return rows.flatMap((row) =>
      row.parts.flatMap((part) => {
        // SAFETY: every part the row holds is a JSON object, which a mark's `data` is a record of.
        const data = (part as { readonly data?: WireRecord }).data;

        return part.type === SESSION_CLEARED_PART && data !== undefined ? [data.switched] : [];
      }),
    );
  });

afterEach(() => {
  vi.unstubAllEnvs();
});

it.layer(SUITE)("an agent switched to another provider's harness", (it) => {
  it.effect(
    "goes on in a fresh session there, handed its history behind the switch's note, its oldest steps in a file and summarized where a key writes one, and back again fresh",
    () =>
      Effect.gen(function* () {
        vi.stubEnv("VERCEL_OIDC_TOKEN", fixtureToken());
        const analytics = recordingProductAnalytics();

        const { userId, agent } = yield* accountWith({
          keys: [PROVIDER_KEY_PROVIDER.ANTHROPIC, PROVIDER_KEY_PROVIDER.OPENAI],
          model: CLAUDE,
          switchOn: true,
        });

        const { api, sequence, claude, codex, reached, launches } = yield* harnessesOf(userId);
        const post = yield* eventsRoute(reached);
        const writer = storeWriter({ tools: CODER_TOOL_SET });

        // A first turn on Claude Code, which its runner finishes.
        const sent = yield* writtenLine(agent, "Fix the invitations.");
        const opened = yield* claude.open(sent);
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED, JSON.stringify(opened));
        yield* claude.deliverTurn(opened.sessionId, agent.conversationId);
        const [first] = yield* launches;
        assert.ok(first !== undefined);
        const finished = numbered(first.firstSequence, FINISHED.claude_code(sent.lineId));
        sequence.next = first.firstSequence + finished.length;
        assert.equal(yield* post(first, finished), 200);

        // A history longer than the new window holds, its oldest step first.
        for (let step = 0; step < LONG_STEPS; step += 1) {
          yield* transcriptRow(agent, 1_000 + step, MESSAGE_ROLE.ASSISTANT, [
            { type: "text", text: `Step ${step}. ${"x".repeat(STEP_CHARS)}` },
          ]);
        }

        const switchTo = (model: string, summaryModel?: SummaryModelOf) =>
          Effect.gen(function* () {
            const choice: ModelChoice = { model, effort: "high" };

            return yield* switchedAgent(
              writer,
              userId,
              yield* agentNow(agent),
              choice,
              summaryModel,
            );
          }).pipe(Effect.provide(Layer.merge(reached, analytics.layer)));

        /** The next message, sent on the harness the agent runs on now, and the launch its delivery started. */
        const nextLaunch = (sessions: typeof claude, words: string) =>
          Effect.gen(function* () {
            const line = yield* writtenLine(agent, words);
            const handed = yield* sessions.send(opened.sessionId, line);
            assert.equal(handed.outcome, SESSION_SEND_OUTCOME.ACCEPTED, JSON.stringify(handed));
            yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
            const command = api.commands.at(-1);
            const launched = (yield* launches).at(-1);
            assert.ok(launched !== undefined);

            return { line, command, launched, opening: yield* openingOf(userId, command) };
          });

        // To Codex, with no summary model: the oldest steps go to the file alone.
        yield* switchTo(GPT);

        // The halted Claude Code runner's late batch is refused, its bearer retired.
        const late = numbered(sequence.next, FINISHED.claude_code(sent.lineId));
        assert.notEqual(yield* post(first, late), 200);

        const toCodex = yield* nextLaunch(codex, "Go on.");
        const target = { userId, conversationId: agent.conversationId };
        const [opening, afterSwitch] = yield* lineIds(agent);

        const workspace = agent.organizationId;

        const crosses = (line: string | undefined) =>
          crossesSwitch(workspace, target, line ?? assert.fail());

        // A line before the switch is past any rewind or fork while the switch is on; the one after it is not.
        const whileOn = [yield* crosses(opening), yield* crosses(afterSwitch)];

        // Note that with the switch off, a rewind and a fork read no switch, as before it existed.
        const toggled = (on: boolean) =>
          setWorkspaceExperiment({
            organizationId: workspace,
            experiment: EXPERIMENT.HARNESS_SWITCH,
            on,
            by: userId,
          });

        yield* toggled(false);
        const whileOff = yield* crosses(opening);
        yield* toggled(true);

        assert.deepEqual([whileOn, whileOff], [[true, false], false]);

        const codexConfig = stdinRead(toCodex.command ?? assert.fail(), readCodexConfig).config;
        assert.equal(codexConfig.harness, RUNNER_HARNESS.CODEX);
        assert.equal(codexConfig.threadId, undefined, "a fresh thread, resuming nothing");
        assert.match(
          toCodex.opening,
          /The developer switched you from Claude Code \(claude-opus-5\.5\) to Codex \(gpt-6\.1-sol\)\./u,
        );

        const named = /oldest steps? (?:is|are) in `([^`]+\/older-steps\.md)`/u.exec(
          toCodex.opening,
        )?.[1];

        assert.match(toCodex.opening, /Step 3\./u, "the newest step goes verbatim");
        const [[filePath, firstFile] = []] = olderStepsUploaded(api);
        // The file the note names is the one written, outside the checkout.
        assert.deepEqual([filePath, filePath?.startsWith(CODER.CHECKOUT_PATH)], [named, false]);
        assert.match(firstFile ?? "", /Step 0\./u, "the oldest step goes to the file");

        const codexDone = numbered(
          toCodex.launched.firstSequence,
          FINISHED.codex(toCodex.line.lineId),
        );

        sequence.next = toCodex.launched.firstSequence + codexDone.length;
        assert.equal(yield* post(toCodex.launched, codexDone), 200);

        // Back to Claude Code, a summary model at hand: the oldest steps summarized, and in the file still.
        yield* switchTo(CLAUDE, recapModel);
        const toClaude = yield* nextLaunch(claude, "Wrap up.");

        const claudeConfig = stdinRead(
          toClaude.command ?? assert.fail(),
          readClaudeCodeConfig,
        ).config;

        assert.equal(claudeConfig.resume, undefined, "its first session is never resumed");
        assert.match(
          toClaude.opening,
          /The developer switched you from Codex \(gpt-6\.1-sol\) to Claude Code/u,
        );
        assert.match(toClaude.opening, new RegExp(RECAP, "u"));
        assert.equal(olderStepsUploaded(api).length, 2);

        const claudeDone = numbered(
          toClaude.launched.firstSequence,
          FINISHED.claude_code(toClaude.line.lineId),
        );

        assert.equal(yield* post(toClaude.launched, claudeDone), 200);

        const turn = (yield* latestTurnsOfReached([agent.conversationId])).get(
          agent.conversationId,
        );

        const routing = Option.getOrThrow(yield* readAgentRouting(userId, agent.id));

        assert.deepEqual(
          [turn?.status, routing.runtime, yield* switchMarks(agent)],
          [
            TURN_STATUS.SETTLED,
            CONVERSATION_RUNTIME.CLAUDE_CODE,
            [
              { from: RUNNER_HARNESS.CLAUDE_CODE, to: RUNNER_HARNESS.CODEX },
              { from: RUNNER_HARNESS.CODEX, to: RUNNER_HARNESS.CLAUDE_CODE },
            ],
          ],
        );
        assert.deepEqual(
          analytics.recorded
            .filter((event) => event.name === SERVER_EVENT.AGENT_HARNESS_SWITCH)
            .map((event) => ("history" in event.properties ? event.properties.history : undefined)),
          ["file", "summarized"],
        );
      }),
  );

  /** A refusal: what the account keeps, how its agent stands, and who asks for which model. */
  interface RefusedCase {
    readonly name: string;
    readonly asked: AccountAsked;
    readonly to: string;
    readonly byAnother?: true;
    readonly standing?: (agent: Agent) => Effect.Effect<unknown, StoreFailure, DatabaseServices>;
    readonly error: HostedApiError;
  }

  const KEYS = [PROVIDER_KEY_PROVIDER.ANTHROPIC, PROVIDER_KEY_PROVIDER.OPENAI];

  const REFUSED: readonly RefusedCase[] = [
    {
      name: "the workspace's switch off, as another provider's model always was",
      asked: { keys: KEYS, model: CLAUDE, switchOn: false },
      to: GPT,
      error: HOSTED_API_ERROR.INVALID_REQUEST,
    },
    {
      name: "a teammate asking for a Mac agent's starter",
      asked: { keys: KEYS, model: CLAUDE, switchOn: true, onMac: true },
      to: GPT,
      byAnother: true,
      error: HOSTED_API_ERROR.NOT_PERMITTED,
    },
    {
      name: "a mode the new harness does not take",
      asked: {
        keys: KEYS,
        model: CLAUDE,
        switchOn: true,
        permissionMode: AGENT_PERMISSION_MODE.ASK,
      },
      to: CURSOR,
      error: HOSTED_API_ERROR.PERMISSION_MODE_REFUSED,
    },
    {
      name: "a Mac that runs no such harness",
      asked: { keys: KEYS, model: CLAUDE, switchOn: true, onMac: true },
      to: GPT,
      error: HOSTED_API_ERROR.LOCAL_AGENT_REFUSED,
    },
    {
      name: "no payer for the new provider",
      asked: { keys: [PROVIDER_KEY_PROVIDER.ANTHROPIC], model: CLAUDE, switchOn: true },
      to: GPT,
      error: HOSTED_API_ERROR.AGENT_CREDENTIAL_MISSING,
    },
    {
      name: "a turn under way",
      asked: { keys: KEYS, model: CLAUDE, switchOn: true },
      to: GPT,
      standing: (agent) => writtenLine(agent, "Fix the invitations."),
      error: HOSTED_API_ERROR.AGENT_NOT_READY,
    },
    {
      name: "a goal running",
      asked: { keys: KEYS, model: GPT, switchOn: true },
      to: CLAUDE,
      standing: (agent) =>
        transcriptRow(agent, 1_000, MESSAGE_ROLE.ASSISTANT, [
          {
            type: GOAL_PART,
            data: {
              event: "set",
              condition: "Every invitation sends",
              reason: null,
              turns: null,
              tokens: null,
              tokenBudget: null,
            },
          },
        ]),
      error: HOSTED_API_ERROR.AGENT_NOT_READY,
    },
  ];

  it.effect.each(REFUSED)("is refused, changing nothing, for $name", (refusedCase) =>
    Effect.gen(function* () {
      const { userId, agent } = yield* accountWith(refusedCase.asked);
      const { reached } = yield* harnessesOf(userId);
      yield* refusedCase.standing?.(agent) ?? Effect.void;
      const account = refusedCase.byAnother === true ? `user-${randomUUID()}` : userId;

      const switched = yield* Effect.result(
        switchedAgent(
          storeWriter({ tools: CODER_TOOL_SET }),
          account,
          agent,
          {
            model: refusedCase.to,
            effort: "high",
          },
          undefined,
        ).pipe(Effect.provide(reached)),
      );

      const routing = Option.getOrThrow(yield* readAgentRouting(userId, agent.id));

      assert.deepEqual(
        [
          Result.isFailure(switched) ? switched.failure.error : undefined,
          routing.runtime,
          (yield* agentNow(agent)).model,
        ],
        [
          refusedCase.error,
          agent.model === GPT ? CONVERSATION_RUNTIME.CODEX : CONVERSATION_RUNTIME.CLAUDE_CODE,
          agent.model,
        ],
      );
    }),
  );
});
