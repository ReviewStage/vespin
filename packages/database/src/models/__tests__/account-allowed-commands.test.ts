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
import {
  getTestDB,
  migrationStatements,
  openAccount,
  openAgentOnOwnTask,
  openWorkspace,
} from "../../testing/index.js";
import {
  ALLOWED_COMMAND_ADDED,
  addAllowedCommand,
  editAllowedCommand,
  listAllowedCommands,
  removeAllowedCommand,
} from "../account-allowed-commands.js";

const MIGRATION = "20270101034050_allowed_commands_into_preferences";
const AT = "2026-12-30T12:00:00.000Z";
const LATER = "2026-12-30T13:00:00.000Z";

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

const migrateTellingNoReader = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const logged = sql`select count(*)::int as count from sync_log`;
  const before = yield* logged;

  yield* sql.withTransaction(
    Effect.forEach(yield* migrationStatements(MIGRATION), (statement) => sql.unsafe(statement), {
      discard: true,
    }),
  );
  assert.deepEqual(yield* logged, before);
});

it.layer(getTestDB())("the move of account_allowed_command into preferences", (it) => {
  const insertRow = (
    userId: string,
    row: { id: string; prefix: readonly string[]; agentId: string | null; createdAt: string },
  ) =>
    Effect.flatMap(
      SqlClient.SqlClient,
      (sql) => sql`
        insert into account_allowed_command (id, user_id, prefix, agent_id, created_at)
        select ${row.id}, ${userId}, array(select jsonb_array_elements_text(${JSON.stringify(row.prefix)}::jsonb)),
          ${row.agentId}, ${row.createdAt}`,
    );

  it.effect(
    "keeps each account's commands in order and every other preference, and a second run changes nothing",
    () =>
      Effect.gen(function* () {
        const [ada, grace, alan] = [yield* openAccount, yield* openAccount, yield* openAccount];
        const agentId = yield* openAgentOnOwnTask(ada, yield* openWorkspace(ada));

        const test = {
          id: randomUUID(),
          prefix: ["pnpm", "test"],
          agentId: null,
          createdAt: LATER,
        };

        const push = { id: randomUUID(), prefix: ["git", "push"], agentId, createdAt: AT };
        const list = { id: randomUUID(), prefix: ["ls"], agentId: null, createdAt: AT };
        yield* insertRow(ada, test);
        yield* insertRow(ada, { ...push, createdAt: "2026-12-30T07:00:00-05:00" });
        yield* insertRow(grace, list);
        yield* setPreferences(ada, { inbox: false });
        yield* setPreferences(grace, {});

        yield* migrateTellingNoReader;
        assert.deepEqual(yield* preferencesOf(ada), {
          inbox: false,
          allowedCommands: [push, test],
        });
        assert.deepEqual(yield* preferencesOf(grace), { allowedCommands: [list] });
        assert.deepEqual(yield* preferencesOf(alan), {});
        assert.deepEqual(yield* prefixesOf(ada), ["git push", "pnpm test"]);

        yield* remove(ada, push.id);
        yield* remove(grace, list.id);
        yield* migrateTellingNoReader;
        assert.deepEqual(yield* prefixesOf(ada), ["pnpm test"]);
        assert.deepEqual(yield* prefixesOf(grace), []);
      }),
  );

  it.effect("the previous release's writes to the table are carried over", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const [ada, grace] = [yield* openAccount, yield* openAccount];
      const agentId = yield* openAgentOnOwnTask(ada, yield* openWorkspace(ada));
      const push = { id: randomUUID(), prefix: ["git", "push"], agentId, createdAt: AT };
      const git = { id: randomUUID(), prefix: ["git"], agentId: null, createdAt: AT };
      const list = { id: randomUUID(), prefix: ["ls"], agentId: null, createdAt: AT };
      yield* setPreferences(ada, { inbox: false });
      yield* add(grace, "git push");
      const graces = yield* preferencesOf(grace);

      yield* Effect.forEach([push, git, list], (row) => insertRow(ada, row));
      assert.deepEqual(yield* preferencesOf(ada), {
        inbox: false,
        allowedCommands: [push, git, list],
      });

      yield* sql`delete from account_allowed_command where id = ${git.id}`;
      assert.deepEqual((yield* preferencesOf(ada)).allowedCommands, [push, list]);

      yield* add(ada, "pnpm test");
      const twin = { ...git, prefix: ["pnpm", "test"] };
      yield* insertRow(ada, twin);
      assert.deepEqual(yield* prefixesOf(ada), ["git push", "ls", "pnpm test"]);
      yield* sql`delete from account_allowed_command where id = ${twin.id}`;
      assert.deepEqual(yield* prefixesOf(ada), ["git push", "ls"]);

      yield* edit(ada, push.id, "git fetch");
      yield* Database.use((db) => db.delete(agentTable).where(eq(agentTable.id, agentId)));
      assert.deepEqual(yield* prefixesOf(ada), ["ls", "git fetch"]);

      yield* remove(ada, push.id);
      yield* sql`update account_allowed_command set prefix = '{rm}' where id = ${push.id}`;
      yield* sql`update account_allowed_command set prefix = '{ls,-l}', created_at = ${LATER} where id = ${list.id}`;
      assert.deepEqual(yield* prefixesOf(ada), ["ls -l"]);
      assert.deepEqual(yield* preferencesOf(grace), graces);

      yield* sql`delete from "user" where id = ${ada}`;
      assert.deepEqual(
        yield* sql`select id from account_allowed_command where user_id = ${ada}`,
        [],
      );
    }),
  );
});
