import { inspect } from "node:util";
import { it } from "@effect/vitest";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_TARGET,
  AUTOMATION_TRIGGER,
} from "@repo/features/automation-wire";
import { DESCRIPTION_ACTOR } from "@repo/features/task-wire";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { expect } from "vitest";
import { Database } from "../../core/query.js";
import { automation } from "../../schemas/automation.js";
import { descriptionRevision } from "../../schemas/description-revision.js";
import { messages } from "../../schemas/storage.js";
import { task } from "../../schemas/task.js";
import { MESSAGE_SENDER } from "../../storage-vocabulary.js";
import {
  getTestDB,
  openAccount,
  openAgentOnOwnTask,
  openManagerAgent,
  openRunningTurn,
  openWorkspace,
} from "../../testing/index.js";
import { deleteAgent, lineSendersOf } from "../agent-store.js";
import { createAutomation } from "../automation-store.js";
import { createTask } from "../task-store.js";

const WRITTEN_AT = new Date("2026-12-07T12:00:00Z");

const openActedRows = Effect.gen(function* () {
  const db = yield* Database;
  const owner = yield* openAccount;
  const workspace = yield* openWorkspace(owner);
  const agentId = yield* openAgentOnOwnTask(owner, workspace);
  const reader = yield* openManagerAgent(owner, workspace);

  const made = yield* createTask(owner, {
    organizationId: workspace,
    name: "Flaky tests",
    origin: { actor: DESCRIPTION_ACTOR.AGENT, agentId },
  });

  const revision = { taskId: made.id, seq: 100 };
  yield* db.insert(descriptionRevision).values({
    ...revision,
    actor: DESCRIPTION_ACTOR.AGENT,
    agentId,
    description: "Rebased.",
    changes: 1,
    startedAt: WRITTEN_AT,
    at: WRITTEN_AT,
  });

  const target = Option.getOrThrow(
    yield* createAutomation(owner, {
      organizationId: workspace,
      repositories: [],
      name: "Runway sweep",
      trigger: {
        kind: AUTOMATION_TRIGGER.SCHEDULE,
        cron: "0 2 * * *",
        timezone: "Europe/London",
      },
      action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Check the runway." },
      guards: AUTOMATION_DEFAULT_GUARDS,
      nextRunAt: null,
      webhookSecretHash: null,
      targetKind: AUTOMATION_TARGET.SAME_AGENT,
      targetAgentId: agentId,
    }),
  );

  const conversation = { userId: owner, conversationId: reader.conversationId };
  const turnId = yield* openRunningTurn(conversation, [{ agent: agentId }]);

  const [line] = yield* db
    .select({ id: messages.id })
    .from(messages)
    .where(eq(messages.turnId, turnId));

  if (line === undefined) return yield* Effect.die("the line was not written");

  return {
    owner,
    agentId,
    conversation,
    lineId: line.id,
    taskId: made.id,
    automationId: target.id,
  };
});

it.layer(getTestDB())("an id beside the discriminator that says whose it is", (it) => {
  it.effect("deleting an agent keeps what kind of actor sent, made, wrote, and was targeted", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const { owner, agentId, conversation, lineId, taskId, automationId } = yield* openActedRows;

      const deleted = yield* deleteAgent(owner, agentId, {
        standsStopped: () => Effect.succeed(true),
        beforeDelete: () => Effect.void,
      });

      expect(Option.isSome(deleted)).toBe(true);

      const [line] = yield* db
        .select({ sender: messages.sender })
        .from(messages)
        .where(eq(messages.id, lineId));

      const [made] = yield* db
        .select({ actor: task.creatorActor, agentId: task.creatorAgentId })
        .from(task)
        .where(eq(task.id, taskId));

      const [revision] = yield* db
        .select({ actor: descriptionRevision.actor, agentId: descriptionRevision.agentId })
        .from(descriptionRevision)
        .where(eq(descriptionRevision.taskId, taskId));

      const [targeting] = yield* db
        .select({ kind: automation.targetKind, agentId: automation.targetAgentId })
        .from(automation)
        .where(eq(automation.id, automationId));

      expect(line).toEqual({ sender: MESSAGE_SENDER.AGENT });
      expect(made).toEqual({ actor: DESCRIPTION_ACTOR.AGENT, agentId: null });
      expect(revision).toEqual({ actor: DESCRIPTION_ACTOR.AGENT, agentId: null });
      expect(targeting).toEqual({ kind: AUTOMATION_TARGET.SAME_AGENT, agentId: null });
      expect((yield* lineSendersOf(conversation, [lineId])).get(lineId)).toMatchObject({
        kind: MESSAGE_SENDER.AGENT,
        name: "Reporter",
        agent: undefined,
      });
    }),
  );

  it.effect("an id under another actor's discriminator, or under none, is refused", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const { owner, agentId, lineId, taskId, automationId } = yield* openActedRows;
      const line = eq(messages.id, lineId);
      const revision = eq(descriptionRevision.taskId, taskId);

      const contradictions = [
        ["messages_sender_agent", db.update(messages).set({ sender: null }).where(line)],
        [
          "messages_sender_agent",
          db.update(messages).set({ sender: MESSAGE_SENDER.APP }).where(line),
        ],
        [
          "messages_sender_automation",
          db.update(messages).set({ senderAutomationId: automationId }).where(line),
        ],
        ["messages_sender_user", db.update(messages).set({ senderUserId: owner }).where(line)],
        [
          "task_creator_agent",
          db
            .update(task)
            .set({ creatorActor: DESCRIPTION_ACTOR.DEVELOPER, creatorAgentId: agentId })
            .where(eq(task.id, taskId)),
        ],
        [
          "description_revision_agent",
          db
            .update(descriptionRevision)
            .set({ actor: DESCRIPTION_ACTOR.DEVELOPER })
            .where(revision),
        ],
        [
          "description_revision_user",
          db.update(descriptionRevision).set({ userId: owner }).where(revision),
        ],
        [
          "automation_target_agent",
          db
            .update(automation)
            .set({ targetKind: AUTOMATION_TARGET.NEW_AGENT })
            .where(eq(automation.id, automationId)),
        ],
      ] as const;

      for (const [check, write] of contradictions) {
        const refused = yield* Effect.flip(write);
        expect(inspect(refused, { depth: 8 })).toContain(`"${check}"`);
      }
    }),
  );
});
