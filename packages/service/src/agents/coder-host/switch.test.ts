import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { INPUT_LINE, RUNNER_END, RUNNER_EVENT, RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import { Database, type DatabaseServices, type StoreFailure } from "@repo/database/core/query";
import {
  type Agent,
  createAgent,
  readAgent,
  readAgentRouting,
} from "@repo/database/models/agent-store";
import { appendSessionEntries } from "@repo/database/models/claude-session-entries";
import { registerDevice } from "@repo/database/models/device-store";
import { sealProviderKey } from "@repo/database/models/provider-key-seal";
import { saveProviderKey } from "@repo/database/models/provider-key-store";
import { setWorkspaceExperiment } from "@repo/database/models/workspace-experiment-store";
import { type SettledAgentTurn, SettledTurnListener } from "@repo/database/models/writer";
import { user } from "@repo/database/schemas/auth";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { DEVICE_LAYOUT, getTestDB, startTask } from "@repo/database/testing";
import {
  AGENT_PERMISSION_MODE,
  type AgentPermissionMode,
} from "@repo/features/agent-approval-wire";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  type ProviderKeyProvider,
} from "@repo/features/provider-key-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { fixtureToken } from "@repo/sandbox/vercel/testing";
import { EXPERIMENT } from "@repo/settings";
import { MESSAGE_ROLE } from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { GOAL_PART } from "@repo/wire/ui-messages";
import { Effect, Layer, Option, Redacted, Result } from "effect";
import { afterEach, vi } from "vitest";
import { HOSTED_API_ERROR, type HostedApiError } from "../../core.js";
import { HostedEnvironment } from "../../environment.js";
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
import { runnerSandboxApi } from "../../testing/runner-sandbox-fake.js";
import { changedAgent } from "../agent-change.js";
import { agentMachinesLayer } from "../machine/agent-machines.js";
import { SESSION_SEND_OUTCOME } from "../sessions/agent-sessions.js";
import { AgentImage } from "./agent-image.js";
import { queueAfterSettle } from "./agent-queue.js";
import { claudeCodeSessions } from "./claude-code-sessions.js";
import { codexSessions } from "./codex-sessions.js";
import type { RunnerSessionsOptions } from "./runner-sessions.js";
import { NativeAgentSessions } from "./runtime-sessions.js";
import { agentAfterPendingSwitch, switchedAgent } from "./switch.js";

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

/** A goal set, as a turn's notice keeps it. */
const GOAL_SET = {
  type: GOAL_PART,
  data: {
    event: "set",
    condition: "Every invitation sends",
    reason: null,
    turns: null,
    tokens: null,
    tokenBudget: null,
  },
};

/** What Claude Code wrote as it compacted the agent's session, as its own transcript keeps it: longer than the room a written summary is held to, which a stored one is never held to. */
const RECAP = "Recap of the oldest steps.";
const RECAP_WORDS = `${RECAP} ${"r".repeat(60_000)}`;

/** The summary entry Claude Code appends to a session's main transcript as it compacts it. */
const COMPACT_SUMMARY = {
  type: "user",
  isCompactSummary: true,
  uuid: "00000000-0000-4000-8000-000000000003",
  message: { role: "user", content: [{ type: "text", text: RECAP_WORDS }] },
};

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

afterEach(() => {
  vi.unstubAllEnvs();
});

it.layer(SUITE)("an agent switched to another provider's harness", (it) => {
  // The regression: a recap the first launch has no room for dropped, and the steps it stood for with it, so the new
  // harness was handed no history inline though its newest step fit.
  it.effect("hands the newest steps inline where the first launch has no room for the recap", () =>
    Effect.gen(function* () {
      vi.stubEnv("VERCEL_OIDC_TOKEN", fixtureToken());

      const { userId, agent } = yield* accountWith({
        keys: [PROVIDER_KEY_PROVIDER.ANTHROPIC, PROVIDER_KEY_PROVIDER.OPENAI],
        model: CLAUDE,
        switchOn: true,
      });

      const { api, sequence, claude, codex, reached, launches } = yield* harnessesOf(userId);
      const post = yield* eventsRoute(reached);
      const sent = yield* writtenLine(agent, "Fix the invitations.");
      const opened = yield* claude.open(sent);
      assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED, JSON.stringify(opened));
      yield* claude.deliverTurn(opened.sessionId, agent.conversationId);
      const [first] = yield* launches;
      assert.ok(first !== undefined);
      const finished = numbered(first.firstSequence, FINISHED.claude_code(sent.lineId));
      sequence.next = first.firstSequence + finished.length;
      assert.equal(yield* post(first, finished), 200);

      for (let step = 0; step < LONG_STEPS; step += 1) {
        yield* transcriptRow(agent, 1_000 + step, MESSAGE_ROLE.ASSISTANT, [
          { type: "text", text: `Step ${step}. ${"x".repeat(STEP_CHARS)}` },
        ]);
      }

      // A recap longer than any step, which the switch keeps in place of them all.
      yield* appendSessionEntries(
        userId,
        agent.conversationId,
        { projectKey: "-workspace", sessionId: SESSION },
        [
          {
            ...COMPACT_SUMMARY,
            message: { role: "user", content: `${RECAP} ${"r".repeat(170_000)}` },
          },
        ],
      );

      yield* switchedAgent(userId, yield* agentNow(agent), { model: GPT, effort: "high" }).pipe(
        Effect.provide(reached),
      );

      // Words long enough that the recap no longer fits beside them, though the newest step does.
      const line = yield* writtenLine(agent, `Go on. ${"w".repeat(140_000)}`);
      const handed = yield* codex.send(opened.sessionId, line);
      assert.equal(handed.outcome, SESSION_SEND_OUTCOME.ACCEPTED, JSON.stringify(handed));
      yield* codex.deliverTurn(opened.sessionId, agent.conversationId);

      assert.match(yield* openingOf(userId, api.commands.at(-1)), /Step 3\./u);
    }),
  );

  /** An agent on Claude Code whose turn is under way, its workspace's switch on, with what ends that turn and runs the queue's step at its end, as the settled-turn listener does. */
  const midTurn = Effect.gen(function* () {
    vi.stubEnv("VERCEL_OIDC_TOKEN", fixtureToken());

    const { userId, agent } = yield* accountWith({
      keys: [PROVIDER_KEY_PROVIDER.ANTHROPIC, PROVIDER_KEY_PROVIDER.OPENAI],
      model: CLAUDE,
      switchOn: true,
    });

    const { api, sequence, claude, codex, reached, launches } = yield* harnessesOf(userId);
    const settled: SettledAgentTurn[] = [];

    const listener = Layer.succeed(SettledTurnListener, {
      heard: (turn) => Effect.sync(() => settled.push(turn)),
    });

    const post = yield* eventsRoute(reached, Layer.empty, listener);
    const reach = Layer.mergeAll(reached, noNetwork);
    const sent = yield* writtenLine(agent, "Fix the invitations.");
    const opened = yield* claude.open(sent);
    assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED, JSON.stringify(opened));
    yield* claude.deliverTurn(opened.sessionId, agent.conversationId);
    const [first] = yield* launches;
    assert.ok(first !== undefined);

    const pickGpt = Effect.gen(function* () {
      return yield* switchedAgent(userId, yield* agentNow(agent), {
        model: GPT,
        effort: "high",
      }).pipe(Effect.provide(reach));
    });

    const turnEnds = Effect.gen(function* () {
      const finished = numbered(first.firstSequence, FINISHED.claude_code(sent.lineId));
      sequence.next = first.firstSequence + finished.length;
      assert.equal(yield* post(first, finished), 200);
      const ended = settled.at(-1);
      assert.ok(ended !== undefined);
      yield* queueAfterSettle(ended, agentAfterPendingSwitch).pipe(Effect.provide(reach));

      return ended;
    });

    const runtimeNow = Effect.map(
      readAgentRouting(userId, agent.id),
      (routing) => Option.getOrThrow(routing).runtime,
    );

    return { userId, agent, api, codex, launches, reach, opened, pickGpt, turnEnds, runtimeNow };
  });

  // The regression: a switch picked mid-turn refused, applied to the old harness's runner, the words sent meanwhile
  // steered into it, or handed the history as it stood at the pick, missing a compaction the turn made after it.

  // The regression: a switch due at a turn's end applied over a goal that turn set, which would end the goal unasked.

  // The regression: a pick of the old harness's model, its harness read before a switch landed, written over the
  // switch, which left the conversation on Codex and the agent on Claude, so every launch was refused.
  it.effect(
    "a pick of the old harness's model read before the switch landed is refused, the agent left on the new one",
    () =>
      Effect.gen(function* () {
        const { agent, reach, pickGpt, turnEnds, runtimeNow } = yield* midTurn;
        yield* pickGpt;
        const readBefore = yield* agentNow(agent);
        yield* turnEnds;

        const picked = yield* Effect.result(
          changedAgent(agent.userId, readBefore, {
            choice: { model: CLAUDE, effort: "medium" },
          }).pipe(Effect.provide(reach)),
        );

        assert.deepEqual(
          [
            Result.isFailure(picked) ? picked.failure._tag : undefined,
            yield* runtimeNow,
            (yield* agentNow(agent)).model,
          ],
          ["ChoiceOffHarness", CONVERSATION_RUNTIME.CODEX, GPT],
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
      name: "a goal running",
      asked: { keys: KEYS, model: GPT, switchOn: true },
      to: CLAUDE,
      standing: (agent) => transcriptRow(agent, 1_000, MESSAGE_ROLE.ASSISTANT, [GOAL_SET]),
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
        switchedAgent(account, agent, { model: refusedCase.to, effort: "high" }).pipe(
          Effect.provide(reached),
        ),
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
