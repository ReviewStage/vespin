import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { AGENT_KIND, type AgentKind } from "@repo/features/agent-wire";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_TRIGGER,
} from "@repo/features/automation-wire";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { CONVERSATION_RUNTIME } from "../../storage-vocabulary.js";
import {
  getTestDB,
  joinWorkspace,
  leaveWorkspace,
  openRunningTurn,
  openWorkspace,
} from "../../testing/index.js";
import { createAgent } from "../agent-store.js";
import { createAutomation } from "../automation-store.js";
import { actingMember, turnAsker } from "../turn-asker.js";

/**
 * Who asked for an agent's turn under way, read through `turnAsker` over a
 * real dialect: the member whose line opened the newest turn, never one who
 * steered it after; the creator of the automation whose run opened it, and
 * the starter of the agent whose report did, or the member that agent
 * relayed; the starter where an automation no longer standing opened it or
 * its opener has since left the workspace; and nothing of the conversation
 * for another account. Who an agent acts for (`actingMember`) carries a
 * member's ask down a chain of agents, and yields to another member who
 * writes to an agent of the chain.
 *
 * Synthetic accounts, workspaces, and agents throughout.
 */

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

/** An agent of the kind given the account started on the workspace, on no task. */
const openAgent = (userId: string, workspaceId: string, kind: AgentKind) =>
  Effect.map(
    createAgent(userId, {
      taskId: null,
      workspaceId,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      repository: null,
      descriptionSnapshot: null,
      prompt: null,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      kind,
    }),
    (started) => Option.getOrThrow(started).agent,
  );

/** Charles's workspace with Dean a member of it, a Manager Charles started there, and Mallory, outside it. */
const openManager = Effect.gen(function* () {
  const charles = yield* openAccount;
  const dean = yield* openAccount;
  const mallory = yield* openAccount;
  const workspace = yield* openWorkspace(charles);
  yield* joinWorkspace(workspace, dean);

  const manager = yield* openAgent(charles, workspace, AGENT_KIND.MANAGER);
  const target = { userId: charles, conversationId: manager.conversationId };

  return { charles, dean, mallory, workspace, manager, target };
});

it.layer(getTestDB())("who asked for an agent's turn", (it) => {
  it.effect("the member whose line opened the newest turn asks, not one who steered it after", () =>
    Effect.gen(function* () {
      const { charles, dean, mallory, target } = yield* openManager;
      yield* openRunningTurn(target, [{ member: charles }]);
      yield* openRunningTurn(target, [{ member: dean }, { member: charles }]);

      assert.equal(yield* turnAsker(target), dean);
      assert.equal(
        yield* turnAsker({ userId: mallory, conversationId: target.conversationId }),
        mallory,
        "another account reads no one's ask in the conversation",
      );
    }),
  );

  it.effect("the creator of the automation whose run opened the turn asks", () =>
    Effect.gen(function* () {
      const { dean, workspace, target } = yield* openManager;

      const made = yield* createAutomation(dean, {
        organizationId: workspace,
        repositories: [],
        name: "Nightly triage",
        trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, cron: "0 2 * * *", timezone: "UTC" },
        action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Triage what came in." },
        guards: AUTOMATION_DEFAULT_GUARDS,
        nextRunAt: null,
        webhookSecretHash: null,
      });

      const automationId = Option.getOrThrow(made).id;
      yield* openRunningTurn(target, [{ automation: "Nightly triage", automationId }]);

      assert.equal(yield* turnAsker(target), dean);
    }),
  );

  it.effect("the starter of the agent whose report opened the turn asks", () =>
    Effect.gen(function* () {
      const { dean, workspace, target } = yield* openManager;
      const worker = yield* openAgent(dean, workspace, AGENT_KIND.CODER);
      yield* openRunningTurn(target, [{ agent: worker.id }]);

      assert.equal(yield* turnAsker(target), dean);
    }),
  );

  it.effect(
    "a member's ask relayed from a Manager through an orchestrator to its worker is the worker's, until another member writes to the worker",
    () =>
      Effect.gen(function* () {
        const { charles, dean, workspace, manager, target } = yield* openManager;
        const erin = yield* openAccount;
        yield* joinWorkspace(workspace, erin);
        const orchestrator = yield* openAgent(charles, workspace, AGENT_KIND.CODER);
        const worker = yield* openAgent(charles, workspace, AGENT_KIND.CODER);
        const orchestrating = { userId: charles, conversationId: orchestrator.conversationId };
        const working = { userId: charles, conversationId: worker.conversationId };

        // Each line an agent sends keeps the member it acts for, as `relayedLineSender` writes it.
        const relayed = (agentId: string, from: typeof target) =>
          Effect.map(actingMember(from), (asker) => ({
            agent: agentId,
            ...(Option.isSome(asker) ? { asker: asker.value } : undefined),
          }));

        yield* openRunningTurn(target, [{ member: dean }]);
        yield* openRunningTurn(orchestrating, [yield* relayed(manager.id, target)]);
        yield* openRunningTurn(working, [yield* relayed(orchestrator.id, orchestrating)]);
        const started = yield* actingMember(working);

        // A wakeup's line, the worker's own to itself, relays no one, so the member it was started for stands.
        yield* openRunningTurn(working, [{ agent: worker.id }]);
        const woken = yield* actingMember(working);

        // Dean's turn settled and Erin's began before its report was sent: the report reads Dean's own turn.
        const deans = yield* openRunningTurn(working, [{ member: dean }]);
        yield* openRunningTurn(working, [{ member: erin }]);
        const asked = yield* actingMember(working);
        const reported = yield* actingMember(working, deans);

        // The worker's report back relays Erin, so the orchestrator's next turn asks for her, not its starter.
        yield* openRunningTurn(orchestrating, [yield* relayed(worker.id, working)]);

        assert.deepEqual(started, Option.some(dean));
        assert.deepEqual(woken, Option.some(dean));
        assert.deepEqual(asked, Option.some(erin));
        assert.deepEqual(reported, Option.some(dean));
        assert.equal(yield* turnAsker(orchestrating), erin);
      }),
  );

  it.effect(
    "the starter stands in where an automation no longer standing opened the turn, or its opener has left the workspace",
    () =>
      Effect.gen(function* () {
        const { charles, dean, workspace, target } = yield* openManager;
        yield* openRunningTurn(target, [{ automation: "Nightly triage" }, { member: dean }]);
        const automation = yield* turnAsker(target);
        yield* openRunningTurn(target, [{ member: dean }]);
        yield* leaveWorkspace(workspace, dean);
        const left = yield* turnAsker(target);

        assert.equal(automation, charles);
        assert.equal(left, charles);
      }),
  );
});
