import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { ALLOWED_COMMAND_BOUNDS } from "@repo/features/allowed-command-wire";
import { eq } from "drizzle-orm";
import { DateTime, Effect } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import type { UserPreferencesJson } from "../../preferences-json.js";
import { agentTable } from "../../schemas/agent.js";
import { user } from "../../schemas/auth.js";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "../../testing/index.js";
import {
  ALLOWED_COMMAND_ADDED,
  addAllowedCommand,
  editAllowedCommand,
  listAllowedCommands,
  removeAllowedCommand,
} from "../account-allowed-commands.js";

const AT = "2026-12-30T12:00:00.000Z";

const setPreferences = (userId: string, preferences: UserPreferencesJson) =>
  Database.use((db) => db.update(user).set({ preferences }).where(eq(user.id, userId)));

const preferencesOf = (userId: string) =>
  Effect.map(
    Database.use((db) =>
      db.select({ preferences: user.preferences }).from(user).where(eq(user.id, userId)),
    ),
    ([row]) => row?.preferences ?? assert.fail("no account"),
  );

const listed = (userId: string) => Effect.flatMap(memberDb(userId), listAllowedCommands);

const prefixesOf = (userId: string) =>
  Effect.map(listed(userId), (commands) => commands.map(({ prefix }) => prefix.join(" ")));

const add = (userId: string, words: string, agentId: string | null = null) =>
  Effect.gen(function* () {
    const at = yield* DateTime.nowAsDate;

    return yield* addAllowedCommand(yield* memberDb(userId), {
      prefix: words.split(" "),
      agentId,
      at,
    });
  });

const edit = (userId: string, id: string, words: string) =>
  Effect.gen(function* () {
    const at = yield* DateTime.nowAsDate;
    yield* editAllowedCommand(yield* memberDb(userId), { id, prefix: words.split(" "), at });
  });

const remove = (userId: string, id: string) =>
  Effect.flatMap(memberDb(userId), (db) => removeAllowedCommand(db, id));

const idOf = (userId: string, words: string) =>
  Effect.map(
    listed(userId),
    (commands) =>
      commands.find(({ prefix }) => prefix.join(" ") === words)?.id ??
      assert.fail(`no ${words} kept`),
  );

it.layer(getTestDB())("a member's always-allowed commands", (it) => {
  it.effect("keep one of each prefix, and every other preference", () =>
    Effect.gen(function* () {
      const ada = yield* openAccount;
      yield* setPreferences(ada, { inbox: false });

      assert.equal(yield* add(ada, "git push"), ALLOWED_COMMAND_ADDED.ADDED);
      assert.equal(yield* add(ada, "git push"), ALLOWED_COMMAND_ADDED.KEPT);
      assert.equal(yield* add(ada, "push git"), ALLOWED_COMMAND_ADDED.ADDED);
      assert.equal(yield* add(ada, "git"), ALLOWED_COMMAND_ADDED.ADDED);
      assert.deepEqual(yield* prefixesOf(ada), ["git push", "push git", "git"]);

      yield* edit(ada, yield* idOf(ada, "git push"), "pnpm test");
      assert.deepEqual(yield* prefixesOf(ada), ["push git", "git", "pnpm test"]);
      yield* edit(ada, yield* idOf(ada, "git"), "pnpm test");
      assert.deepEqual(yield* prefixesOf(ada), ["push git", "pnpm test"]);
      yield* edit(ada, randomUUID(), "rm");
      yield* remove(ada, yield* idOf(ada, "push git"));
      assert.deepEqual(yield* prefixesOf(ada), ["pnpm test"]);
      assert.equal((yield* preferencesOf(ada)).inbox, false);
    }),
  );

  it.effect("a full list takes no new prefix", () =>
    Effect.gen(function* () {
      const ada = yield* openAccount;

      yield* setPreferences(ada, {
        allowedCommands: Array.from(
          { length: ALLOWED_COMMAND_BOUNDS.MAX_COMMANDS },
          (_, index) => ({
            id: randomUUID(),
            prefix: [`tool-${index}`],
            agentId: null,
            createdAt: AT,
          }),
        ),
      });

      assert.equal(yield* add(ada, "ls"), ALLOWED_COMMAND_ADDED.FULL);
      assert.equal(yield* add(ada, "tool-7"), ALLOWED_COMMAND_ADDED.KEPT);
    }),
  );

  it.effect("a list this build cannot read allows nothing, and no write replaces it", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const ada = yield* openAccount;
      const stored = { inbox: true, allowedCommands: [{ id: randomUUID(), prefix: [] }] };
      yield* sql`update "user" set preferences = ${JSON.stringify(stored)}::jsonb where id = ${ada}`;

      assert.deepEqual(yield* listed(ada), []);
      yield* Effect.flip(add(ada, "ls"));
      assert.deepEqual(yield* preferencesOf(ada), stored);
    }),
  );

  it.effect("a deleted agent leaves its command, and is named no longer", () =>
    Effect.gen(function* () {
      const ada = yield* openAccount;
      const acme = yield* openWorkspace(ada);

      const [gone, standing] = [
        yield* openAgentOnOwnTask(ada, acme),
        yield* openAgentOnOwnTask(ada, acme),
      ];

      yield* add(ada, "git push", gone);
      yield* add(ada, "pnpm test", standing);
      yield* Database.use((db) => db.delete(agentTable).where(eq(agentTable.id, gone)));

      assert.deepEqual(
        (yield* listed(ada)).map(({ prefix, agentId }) => [prefix.join(" "), agentId]),
        [
          ["git push", null],
          ["pnpm test", standing],
        ],
      );
    }),
  );

  it.effect("another account can neither read nor change them", () =>
    Effect.gen(function* () {
      const [ada, grace] = [yield* openAccount, yield* openAccount];
      yield* add(ada, "git push");
      const before = yield* preferencesOf(ada);
      const id = yield* idOf(ada, "git push");

      assert.deepEqual(yield* listed(grace), []);
      yield* edit(grace, id, "rm");
      yield* remove(grace, id);
      assert.equal(yield* add(grace, "git push"), ALLOWED_COMMAND_ADDED.ADDED);
      assert.notEqual(yield* idOf(grace, "git push"), id);
      assert.deepEqual(yield* preferencesOf(ada), before);
    }),
  );
});
