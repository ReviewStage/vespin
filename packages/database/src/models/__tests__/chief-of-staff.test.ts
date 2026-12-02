import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { AGENT_KIND, MANAGER_ROLE } from "@repo/features/agent-wire";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { user } from "../../schemas/auth.js";
import { turns } from "../../schemas/storage.js";
import { CONVERSATION_RUNTIME } from "../../storage-vocabulary.js";
import { getTestDB, joinWorkspace, openWorkspace, plansOf } from "../../testing/index.js";
import {
  CHIEF_OF_STAFF_NAME,
  ensureChiefOfStaff,
  membersWithoutChiefOfStaff,
  workspacesWithoutChiefOfStaff,
} from "../chief-of-staff.js";

/**
 * chief-of-staff.test.ts -- a member's Chief of Staff made once, under their
 * own account, and the sweep's read of the members still without one, over
 * a real dialect. Synthetic accounts.
 */

const CHOICE = {
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
} as const;

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

/** Every agent the account owns, as a Chief of Staff is read. */
const ownedAgents = (userId: string) =>
  Effect.flatMap(Database, (db) =>
    db
      .select({
        id: agentTable.id,
        organizationId: agentTable.organizationId,
        kind: agentTable.kind,
        taskId: agentTable.taskId,
        managerRole: agentTable.managerRole,
        servesUserId: agentTable.servesUserId,
        title: agentTable.title,
        conversationId: agentTable.conversationId,
      })
      .from(agentTable)
      .where(eq(agentTable.userId, userId)),
  );

it.layer(getTestDB())("a member's Chief of Staff", (it) => {
  it.effect(
    "is made once, blank, under the member's own account and serving them, however many makes race",
    () =>
      Effect.gen(function* () {
        const ada = yield* openAccount;
        const workspaceId = yield* openWorkspace(ada);
        const membership = { userId: ada, workspaceId };

        const raced = yield* Effect.all(
          [ensureChiefOfStaff(membership, CHOICE), ensureChiefOfStaff(membership, CHOICE)],
          { concurrency: "unbounded" },
        );

        const again = yield* ensureChiefOfStaff(membership, CHOICE);
        const [made, ...others] = yield* ownedAgents(ada);

        assert.deepEqual(raced.toSorted(), [false, true]);
        assert.equal(again, false);
        assert.equal(others.length, 0);
        assert.ok(made);
        assert.deepEqual(
          {
            organizationId: made.organizationId,
            kind: made.kind,
            taskId: made.taskId,
            managerRole: made.managerRole,
            servesUserId: made.servesUserId,
            title: made.title,
          },
          {
            organizationId: workspaceId,
            kind: AGENT_KIND.MANAGER,
            taskId: null,
            managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
            servesUserId: ada,
            title: CHIEF_OF_STAFF_NAME,
          },
        );

        const db = yield* Database;

        const opened = yield* db
          .select({ id: turns.id })
          .from(turns)
          .where(eq(turns.conversationId, made.conversationId));

        assert.deepEqual(opened, []);
      }),
  );

  it.effect("is made for no account that is not a member of the workspace", () =>
    Effect.gen(function* () {
      const ada = yield* openAccount;
      const stranger = yield* openAccount;
      const workspaceId = yield* openWorkspace(ada);

      const made = yield* ensureChiefOfStaff({ userId: stranger, workspaceId }, CHOICE);

      assert.equal(made, false);
      assert.deepEqual(yield* ownedAgents(stranger), []);
    }),
  );

  it.effect(
    "is missing, to the sweep's read, for each member who has none, in any workspace, and no other",
    () =>
      Effect.gen(function* () {
        const ada = yield* openAccount;
        const dean = yield* openAccount;
        const workspaceId = yield* openWorkspace(ada);
        const elsewhere = yield* openWorkspace(ada);
        yield* joinWorkspace(workspaceId, dean);
        yield* ensureChiefOfStaff({ userId: ada, workspaceId }, CHOICE);

        // Note that the read takes members of every workspace, so it is read whole and narrowed to this test's.
        const missing = (yield* membersWithoutChiefOfStaff(10_000)).filter(
          (each) => each.userId === ada || each.userId === dean,
        );

        assert.deepEqual(
          missing.toSorted((one, other) => one.workspaceId.localeCompare(other.workspaceId)),
          [
            { userId: dean, workspaceId },
            { userId: ada, workspaceId: elsewhere },
          ].toSorted((one, other) => one.workspaceId.localeCompare(other.workspaceId)),
        );
      }),
  );

  it.effect(
    "is looked for, by the sweep's read and an account's own, on the index it is unique on",
    () =>
      Effect.gen(function* () {
        const planned = [
          ...(yield* plansOf(membersWithoutChiefOfStaff(50))),
          ...(yield* plansOf(workspacesWithoutChiefOfStaff("user-planned"))),
        ];

        assert.equal(planned.length, 2);

        for (const { plan } of planned) assert.match(plan, /agent_chief_of_staff/);
      }),
  );
});
