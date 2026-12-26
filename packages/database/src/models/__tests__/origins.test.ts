import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import { ORIGIN_KIND, ORIGIN_LINK_HOW, ORIGIN_SUBJECT } from "../../origin-vocabulary.js";
import {
  createTask,
  getTestDB,
  joinWorkspace,
  openAccount,
  openAgentOnOwnTask,
  openChiefOfStaff,
  openManagerAgent,
  openWorkspace,
  takeChatLine,
} from "../../testing/index.js";
import {
  linkOrigins,
  readAgentOriginsUngated,
  readSubjectOrigins,
  recordOrigin,
} from "../origins.js";

const taskSubject = (taskId: string) => ({ kind: ORIGIN_SUBJECT.TASK, taskId });

const memberMessage = (managerId: string, chatId: string) => ({
  kind: ORIGIN_KIND.MEMBER_MESSAGE,
  managerId,
  chatId,
});

it.layer(getTestDB())("origins", (it) => {
  it.effect(
    "a cause is recorded once, and a subject reads its origins first-named first, each only to a reader who can reach its source, while the service reads an agent's whole",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const teammate = yield* openAccount;
        const stranger = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);

        yield* joinWorkspace(workspaceId, teammate);
        yield* openWorkspace(stranger);
        const chief = yield* openChiefOfStaff(owner, workspaceId);
        const manager = yield* openManagerAgent(owner, workspaceId);

        yield* takeChatLine(chief, { member: owner, chatId: "a1a1a1a1", turnId: null });

        const asked = { source: memberMessage(chief.id, "a1a1a1a1"), requesterUserId: owner };
        const askedId = yield* recordOrigin(asked);

        assert.equal(yield* recordOrigin(asked), askedId);

        const initiative = { kind: ORIGIN_KIND.INITIATIVE, agentId: manager.id };
        const initiativeId = yield* recordOrigin({ source: initiative, requesterUserId: null });

        const { id: taskId } = yield* createTask(owner, {
          organizationId: workspaceId,
          name: "Ship it",
        });

        yield* linkOrigins(taskSubject(taskId), [
          { originId: askedId, how: ORIGIN_LINK_HOW.NAMED },
        ]);
        yield* linkOrigins(taskSubject(taskId), [
          { originId: initiativeId, how: ORIGIN_LINK_HOW.INHERITED },
          { originId: askedId, how: ORIGIN_LINK_HOW.ONLY },
        ]);

        const fromInitiative = {
          id: initiativeId,
          workspaceId,
          source: initiative,
          requesterUserId: null,
          how: ORIGIN_LINK_HOW.INHERITED,
        };

        assert.deepEqual(yield* readSubjectOrigins(owner, taskSubject(taskId)), [
          {
            id: askedId,
            workspaceId,
            source: memberMessage(chief.id, "a1a1a1a1"),
            requesterUserId: owner,
            how: ORIGIN_LINK_HOW.NAMED,
          },
          fromInitiative,
        ]);
        assert.deepEqual(yield* readSubjectOrigins(teammate, taskSubject(taskId)), [
          fromInitiative,
        ]);
        assert.deepEqual(yield* readSubjectOrigins(stranger, taskSubject(taskId)), []);

        const agentId = yield* openAgentOnOwnTask(owner, workspaceId);
        const agentSubject = { kind: ORIGIN_SUBJECT.AGENT, agentId };

        yield* linkOrigins(agentSubject, [
          { originId: askedId, how: ORIGIN_LINK_HOW.INHERITED },
          { originId: initiativeId, how: ORIGIN_LINK_HOW.INHERITED },
        ]);

        assert.deepEqual(
          [
            yield* readSubjectOrigins(stranger, agentSubject),
            (yield* readAgentOriginsUngated(agentId)).map((each) => each.id),
          ],
          [[], [askedId, initiativeId]],
        );
      }),
  );
});
