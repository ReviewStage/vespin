/**
 * accounts.ts -- synthetic accounts for a test: one, or an owner and another account beside it.
 */

import { randomUUID } from "node:crypto";
import { Effect } from "effect";
import { Database } from "../core/query.js";
import { user } from "../schemas/auth.js";

/** A new account, answering its id. */
export const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

/** Two new accounts: the owner of what a test writes, and another that must not reach it. */
export const openAccounts = Effect.gen(function* () {
  const owner = yield* openAccount;
  const other = yield* openAccount;

  return { owner, other };
});
