import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { forkUnder } from "@repo/database/models/agent-forks";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { descriptionRevision } from "@repo/database/schemas/description-revision";
import { task } from "@repo/database/schemas/task";
import {
  createTask,
  getTestDB,
  joinWorkspace,
  openAccount,
  openManagerAgent,
  openWorkspace,
} from "@repo/database/testing";
import { ADMIN_METRICS_SCOPE, ADMIN_WORKSPACES_KIND } from "@repo/features/admin-wire";
import { DESCRIPTION_ACTOR, type DescriptionActor } from "@repo/features/task-wire";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { expect } from "vitest";
import { USER_ROLE } from "./admin-access.js";
import { readAdminWorkspaceSource, readAdminWorkspacesSource } from "./admin-workspaces-queries.js";

const NOW = Date.parse("2026-11-12T12:00:00Z");
const EDITED_AT = new Date("2026-11-10T12:00:00Z");
const BEFORE_WINDOW = new Date("2026-10-01T12:00:00Z");

const activeSharedWorkspaces = Effect.map(
  readAdminWorkspacesSource({
    now: NOW,
    scope: ADMIN_METRICS_SCOPE.ALL,
    kind: ADMIN_WORKSPACES_KIND.ALL,
    search: undefined,
  }),
  ({ summary }) => summary.sharedActiveWeek,
);

it.layer(getTestDB())("admin workspaces", (it) => {
  it.effect("keeps workspace membership fields out of each member's account", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const [owner, admin] = [yield* openAccount, yield* openAccount];
      const id = yield* openWorkspace(owner);
      yield* joinWorkspace(id, admin);
      const image = "https://app.test/avatar.png";
      yield* db.update(user).set({ role: USER_ROLE.ADMIN, image }).where(eq(user.id, admin));

      const detail = yield* readAdminWorkspaceSource({ id, now: NOW });
      expect(detail?.members.map((member) => member.account)).toStrictEqual([
        { id: owner, name: "Test User", email: `${owner}@app.test`, image: null, admin: false },
        { id: admin, name: "Test User", email: `${admin}@app.test`, image, admin: true },
      ]);
    }),
  );

  it.effect("counts no workspace as active for a fork its Manager opened", () =>
    Effect.gen(function* () {
      const [ada, grace] = [yield* openAccount, yield* openAccount];
      const organizationId = yield* openWorkspace(ada);
      yield* joinWorkspace(organizationId, grace);
      const manager = yield* openManagerAgent(ada, organizationId);
      const fork = Option.getOrThrow(yield* forkUnder(manager, "thread:a"));

      const started = (id: string, createdAt: Date) =>
        Database.use((db) => db.update(agentTable).set({ createdAt }).where(eq(agentTable.id, id)));

      yield* started(manager.id, BEFORE_WINDOW);
      yield* started(fork.id, EDITED_AT);

      expect(yield* activeSharedWorkspaces).toBe(0);
    }),
  );

  it.effect("counts a workspace a developer's description edit made active, not an agent's", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const [ada, grace] = [yield* openAccount, yield* openAccount];
      const organizationId = yield* openWorkspace(ada);
      yield* joinWorkspace(organizationId, grace);
      const { id: taskId } = yield* createTask(ada, { organizationId, name: "Flaky tests" });
      yield* db.update(task).set({ createdAt: BEFORE_WINDOW }).where(eq(task.id, taskId));

      const edit = (seq: number, actor: DescriptionActor) =>
        db.insert(descriptionRevision).values({
          taskId,
          seq,
          actor,
          userId: ada,
          description: `Edit ${seq}`,
          changes: 1,
          startedAt: EDITED_AT,
          at: EDITED_AT,
        });

      yield* edit(101, DESCRIPTION_ACTOR.AGENT);
      expect(yield* activeSharedWorkspaces).toBe(0);

      yield* edit(102, DESCRIPTION_ACTOR.DEVELOPER);
      expect(yield* activeSharedWorkspaces).toBe(1);
    }),
  );
});
