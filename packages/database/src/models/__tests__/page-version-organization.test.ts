import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { page } from "../../schemas/page.js";
import { taskPageVersion } from "../../schemas/task-page.js";
import { getTestDB, migrationStatements, openAccount, openWorkspace } from "../../testing/index.js";

const MIGRATIONS = [
  "20261231042021_task_page_version_organization",
  "20261231042030_task_page_version_organization_backfill",
  "20261231042039_task_page_version_organization_sync",
];

const AT = new Date("2026-12-10T12:00:00.000Z");

const WORDS = { title: "Plan", html: "<h1>Plan</h1>", at: AT };

it.layer(getTestDB())("the migrations that rename a page version's workspace", (it) => {
  it.effect("keep both columns equal under the previous release's writes and this one's", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const client = yield* SqlClient.SqlClient;
      const owner = yield* openAccount;
      const workspace = yield* openWorkspace(owner);
      const elsewhere = yield* openWorkspace(owner);
      const pageId = randomUUID();

      const previousReleaseWrites = (version: number) =>
        client`insert into "task_page_version" ("workspace_id", "page_id", "version", "title", "html", "at")
          values (${workspace}, ${pageId}, ${version}, ${WORDS.title}, ${WORDS.html}, ${AT})`;

      const stored = client<{ version: number; workspace_id: string; organization_id: string }>`
        select "version", "workspace_id", "organization_id" from "task_page_version"
        where "page_id" = ${pageId} order by "version"`;

      const everyRowIn = (organization: string, versions: readonly number[]) =>
        versions.map((version) => ({
          version,
          workspace_id: organization,
          organization_id: organization,
        }));

      yield* client`drop function "mirror_workspace_id" cascade`;
      yield* client`alter table "task_page_version" drop column "organization_id" cascade`;
      yield* db.insert(page).values({ id: pageId, organizationId: workspace });
      yield* previousReleaseWrites(1);

      const statements = yield* Effect.forEach(MIGRATIONS, migrationStatements);
      yield* Effect.forEach(statements.flat(), (statement) => client.unsafe(statement));
      expect(yield* stored).toEqual(everyRowIn(workspace, [1]));

      yield* previousReleaseWrites(2);
      yield* db
        .insert(taskPageVersion)
        .values({ ...WORDS, organizationId: workspace, pageId, version: 3 });
      expect(yield* stored).toEqual(everyRowIn(workspace, [1, 2, 3]));

      yield* client`update "task_page_version" set "workspace_id" = ${elsewhere} where "page_id" = ${pageId}`;
      expect(yield* stored).toEqual(everyRowIn(elsewhere, [1, 2, 3]));

      yield* db
        .update(taskPageVersion)
        .set({ organizationId: workspace })
        .where(eq(taskPageVersion.pageId, pageId));
      expect(yield* stored).toEqual(everyRowIn(workspace, [1, 2, 3]));
    }),
  );
});
