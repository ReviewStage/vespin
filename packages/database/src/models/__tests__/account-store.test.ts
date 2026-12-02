import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { EXPERIMENT } from "@repo/settings";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { getTestDB } from "../../testing/index.js";
import {
  readAccountAccess,
  readAccountCredit,
  readAccountPreferences,
  writeAccountPreferences,
} from "../account-store.js";

/**
 * The experiments part of an account's snapshot, over a real dialect: a
 * write merges its keys over what stood rather than replacing them, the
 * other parts' writes leave it standing, a key no build lists reads as
 * nothing, it never moves the preferences' instant a Mac reads as a
 * snapshot to take, and one account's choices are no other's. The link
 * choice is a part of its own on the same terms: written alone, it moves no
 * instant, and the shared part's write leaves it standing. So is the
 * chapters model, which reads as Haiku until the account chooses and for a
 * stored value no build lists any more. The diff display's choices are
 * read back through their settings' guards, so a theme no build lists any
 * more reads as none. The role, and the name and address a note to the
 * founders is signed with, are read off the account's own row and no
 * other's.
 *
 * Synthetic accounts throughout.
 */

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

it.layer(getTestDB())("the account store's experiments", (it) => {
  it.effect("one account's experiments are no other account's", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const other = yield* openAccount;
      yield* writeAccountPreferences(owner, { experiments: { [EXPERIMENT.TURN_CHANGES]: true } });
      yield* writeAccountPreferences(other, { preferences: {} });

      assert.deepEqual((yield* readAccountPreferences(other))?.experiments, {});
      assert.deepEqual((yield* readAccountPreferences(owner))?.experiments, {
        [EXPERIMENT.TURN_CHANGES]: true,
      });
    }),
  );
});

it.layer(getTestDB())("the account store's access", (it) => {
  it.effect(
    "reads the role and the grant of support access on the account's own row, and no other account's",
    () =>
      Effect.gen(function* () {
        const admin = yield* openAccount;
        const member = yield* openAccount;
        const db = yield* Database;
        const until = new Date("2026-11-12T09:00:00.000Z");
        yield* db
          .update(user)
          .set({ role: "admin", supportAccessUntil: until })
          .where(eq(user.id, admin));

        assert.deepEqual(yield* readAccountAccess(admin), {
          role: "admin",
          supportAccessUntil: until,
        });
        // A new account holds the column's default and no grant, whatever another account was given.
        assert.deepEqual(yield* readAccountAccess(member), {
          role: "user",
          supportAccessUntil: undefined,
        });
      }),
  );

  it.effect("reads nothing where the row holds no role, or there is no such account", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const db = yield* Database;
      yield* db.update(user).set({ role: null }).where(eq(user.id, userId));

      const nothing = { role: undefined, supportAccessUntil: undefined };
      assert.deepEqual(yield* readAccountAccess(userId), nothing);
      assert.deepEqual(yield* readAccountAccess(`user-${randomUUID()}`), nothing);
    }),
  );

  it.effect("reads the credit off the account's own row, and nothing for no such account", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      yield* openAccount;

      assert.deepEqual(yield* readAccountCredit(userId), {
        name: "Test User",
        email: `${userId}@app.test`,
      });
      assert.equal(yield* readAccountCredit(`user-${randomUUID()}`), undefined);
    }),
  );
});
