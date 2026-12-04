import { randomUUID } from "node:crypto";
import { Effect } from "effect";
import { Database } from "../core/query.js";
import { user } from "../schemas/auth.js";

export const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

export const openAccounts = Effect.gen(function* () {
  const owner = yield* openAccount;
  const other = yield* openAccount;

  return { owner, other };
});
