import { expect, it } from "@effect/vitest";
import { and, eq, sql } from "drizzle-orm";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { memory } from "../../schemas/memory.js";
import { getTestDB, openAccount, openWorkspace } from "../../testing/index.js";
import { rememberMemory } from "../memory-store.js";

const DEPLOYS = "The web server deploys on every merge to main.";

it.layer(getTestDB())("a memory's search column", (it) => {
  it.effect("matches a query by its words' stems, and no word the memory lacks", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const owner = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);
      yield* rememberMemory(workspaceId, owner, DEPLOYS, undefined);

      const found = (query: string) =>
        Effect.map(
          db
            .select({ text: memory.text })
            .from(memory)
            .where(
              and(
                eq(memory.organizationId, workspaceId),
                sql`${memory.search} @@ websearch_to_tsquery('english', ${query})`,
              ),
            ),
          (rows) => rows.map((row) => row.text),
        );

      expect(yield* found("deploying merged")).toEqual([DEPLOYS]);
      expect(yield* found("deploy rollback")).toEqual([]);
    }),
  );
});
