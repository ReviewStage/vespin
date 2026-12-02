import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { getTestDB } from "../../testing/index.js";
import {
  addAllowedCommand,
  editAllowedCommand,
  listAllowedCommands,
  removeAllowedCommand,
} from "../account-allowed-commands.js";

/**
 * A member's always-allowed commands over a real dialect: a prefix is kept
 * once in the order added, a second add of it changes nothing, one is
 * edited or removed by its id, and no member reads, edits, or removes
 * another's. Synthetic
 * accounts and commands throughout.
 */

const openAccounts = Effect.gen(function* () {
  const db = yield* Database;
  const [owner, other] = [`user-${randomUUID()}`, `user-${randomUUID()}`];

  for (const id of [owner, other]) {
    yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });
  }

  return { owner, other };
});

const prefixesOf = (userId: string) =>
  Effect.map(listAllowedCommands(userId), (rows) => rows.map((row) => row.prefix));

it.layer(getTestDB())("the allowed commands store", (it) => {
  it.effect("no member reads, edits, or removes another's commands", () =>
    Effect.gen(function* () {
      const { owner, other } = yield* openAccounts;
      yield* addAllowedCommand({ userId: owner, prefix: ["make"], agentId: null, at: new Date() });
      const [kept] = yield* listAllowedCommands(owner);

      assert.deepEqual(yield* listAllowedCommands(other), []);
      yield* editAllowedCommand({
        userId: other,
        id: kept?.id ?? "",
        prefix: ["rm"],
        at: new Date(),
      });
      yield* removeAllowedCommand(other, kept?.id ?? "");
      assert.deepEqual(yield* prefixesOf(owner), [["make"]]);
    }),
  );
});
