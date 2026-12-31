import { expect, it } from "@effect/vitest";
import { PAGE_OWNER, PAGE_SHOWER } from "@repo/features/page-wire";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { page } from "../../schemas/page.js";
import {
  createTask,
  getTestDB,
  openAccount,
  openManagerAgent,
  openWorkspace,
  updateTask,
  WORKSPACE_ROLE,
  workspaceDb,
} from "../../testing/index.js";
import { deleteWorkspaceRows } from "../organization-store.js";
import { writePage } from "../task-pages.js";

const pageRow = (pageId: string) =>
  Database.use((db) => db.select().from(page).where(eq(page.id, pageId)));

it.layer(getTestDB())("a page's row", (it) => {
  it.effect("is written with the first version and moves with its task", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const workspace = yield* openWorkspace(owner);
      const elsewhere = yield* openWorkspace(owner);
      const manager = yield* openManagerAgent(owner, workspace);
      const { id: taskId } = yield* createTask(owner, { organizationId: workspace });
      const shownBy = { kind: PAGE_SHOWER.AGENT, agentId: manager.id };
      const words = { title: "Plan", html: "<h1>Plan</h1>" };

      const onTask = Option.getOrThrow(
        yield* writePage(owner, { kind: PAGE_OWNER.TASK, taskId }, words, shownBy),
      );

      const onAgent = Option.getOrThrow(
        yield* writePage(owner, { kind: PAGE_OWNER.AGENT, agentId: manager.id }, words, shownBy),
      );

      expect(yield* pageRow(onTask.id)).toMatchObject([{ organizationId: workspace, taskId }]);
      expect(yield* pageRow(onAgent.id)).toMatchObject([
        { organizationId: workspace, taskId: null },
      ]);

      yield* updateTask(owner, taskId, { organizationId: elsewhere });
      yield* deleteWorkspaceRows(yield* workspaceDb(owner, workspace, WORKSPACE_ROLE.OWNER));

      expect(yield* pageRow(onTask.id)).toMatchObject([{ organizationId: elsewhere, taskId }]);
      expect(yield* pageRow(onAgent.id)).toEqual([]);
    }),
  );
});
