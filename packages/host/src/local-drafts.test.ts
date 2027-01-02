import assert from "node:assert/strict";
import { join } from "node:path";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { Effect, Layer } from "effect";
import { openLocalDatabase } from "./local-database.js";
import { localDrafts } from "./local-drafts.js";
import { nodeSqliteDriverLayer } from "./node/index.js";
import { earlierOutboxLaid } from "./testing/earlier-outbox.js";

const ACCOUNT = "account-1";

const platform = Layer.mergeAll(NodeFileSystem.layer, NodePath.layer, nodeSqliteDriverLayer);

const edit = (taskId: string, base: string, value: string) => ({
  name: "tasks.editDescription",
  input: { taskId, edit: { description: { base, value } } },
});

const draft = (id: string, base: string, text: string) => ({
  id,
  draft: text,
  base,
  current: base,
});

it.effect(
  "a description edit an earlier build left unsent becomes its task's draft, and every other write it left goes with the table",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped();
      const opened = openLocalDatabase(root, ACCOUNT);

      yield* Effect.scoped(
        Effect.flatMap(opened, (database) =>
          localDrafts(database).kept("t3", JSON.stringify(draft("t3", "Plan.", "Plan. Mine."))),
        ),
      );
      earlierOutboxLaid(join(root, "accounts", ACCOUNT, "local.sqlite"), [
        edit("t1", "Invites.", "Invites expire."),
        { name: "tasks.rename", input: { taskId: "t2", name: "Renamed" } },
        edit("t1", "Invites expire.", "Invites expire in a week."),
        { name: "tasks.editDescription", input: { taskId: "t2" } },
      ]);

      const expected = [
        draft("t1", "Invites.", "Invites expire in a week."),
        draft("t3", "Plan.", "Plan. Mine."),
      ];

      for (const launch of ["the upgrade", "the launch after"]) {
        const [drafts, tables] = yield* Effect.scoped(
          Effect.flatMap(opened, (database) =>
            Effect.all([
              localDrafts(database).restored,
              Effect.sync(() =>
                database.prepare("SELECT name FROM sqlite_master WHERE name = 'outbox'").all(),
              ),
            ]),
          ),
        );

        assert.deepEqual(drafts, expected, launch);
        assert.deepEqual(tables, [], launch);
      }
    }).pipe(Effect.scoped, Effect.provide(platform)),
);
