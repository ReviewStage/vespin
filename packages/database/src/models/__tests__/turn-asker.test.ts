import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { AGENT_KIND, type AgentKind } from "@repo/features/agent-wire";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_TRIGGER,
} from "@repo/features/automation-wire";
import { MESSAGE_ROLE } from "@repo/wire";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { messages } from "../../schemas/storage.js";
import { CONVERSATION_RUNTIME, MESSAGE_SENDER } from "../../storage-vocabulary.js";
import {
  getTestDB,
  joinWorkspace,
  leaveWorkspace,
  openRunningTurn,
  openWorkspace,
} from "../../testing/index.js";
import { createAgent } from "../agent-store.js";
import { createAutomation } from "../automation-store.js";
import { askAddressee, startAsker, turnAsker } from "../turn-asker.js";

/**
 * Who asked for an agent's turn under way, read through `turnAsker` over a
 * real dialect: the member whose line opened the newest turn, never one who
 * steered it after; the creator of the automation whose run opened it, and
 * the starter of the agent whose report did, though an ask naming no one
 * waits on the starter where another Manager's line did; the starter where
 * an automation no longer standing opened it or its opener has since left
 * the workspace;
 * and nothing of the conversation for another account. A Manager's start in
 * a turn no member opened is for the member who last wrote to it.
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
    "an ask that names no one in a turn another Manager's line opened waits on the starter, though the turn still answers that Manager's starter",
    () =>
      Effect.gen(function* () {
        const { charles, dean, workspace, target } = yield* openManager;
        const peer = yield* openAgent(dean, workspace, AGENT_KIND.MANAGER);
        yield* openRunningTurn(target, [{ agent: peer.id }]);

        assert.equal(yield* askAddressee(target), charles);
        assert.equal(yield* turnAsker(target), dean);
      }),
  );

  it.effect(
    "a Manager's start in a wakeup's turn is for the member who last wrote to it, never one whose line was withdrawn unsent, and its owner's where no member ever did",
    () =>
      Effect.gen(function* () {
        const { charles, dean, mallory, workspace, manager, target } = yield* openManager;
        // A wakeup's line is the Manager's own.
        yield* openRunningTurn(target, [{ agent: manager.id }]);
        const unasked = yield* startAsker(target);

        yield* openRunningTurn(target, [{ member: dean }]);
        yield* openRunningTurn(target, [{ agent: manager.id }]);

        // Mallory's line after Dean's was withdrawn undelivered, so it was never sent and asks nothing.
        const db = yield* Database;
        yield* joinWorkspace(workspace, mallory);
        yield* db.insert(messages).values({
          ...target,
          seq: 1_000_000,
          clientId: randomUUID(),
          role: MESSAGE_ROLE.USER,
          parts: [{ type: "text", text: "Ship the hotfix too." }],
          placedAt: new Date(),
          sender: MESSAGE_SENDER.MEMBER,
          senderUserId: mallory,
          withdrawnAt: new Date(),
        });

        assert.equal(unasked, charles);
        assert.equal(yield* startAsker(target), dean);
        assert.equal(yield* turnAsker(target), charles, "the turn itself still has no asker");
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
