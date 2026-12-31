import { randomInt } from "node:crypto";
import { Effect } from "effect";
import { Database } from "../core/query.js";
import { githubRepository } from "../schemas/github-repository.js";

const UNUSED_IDS = [5_000_000_000, 5_200_000_000_000] as const;

export const registerRepositories = (...names: readonly string[]) =>
  Effect.gen(function* () {
    const db = yield* Database;
    yield* db
      .insert(githubRepository)
      .values(
        names.map((fullName) => ({
          id: randomInt(...UNUSED_IDS),
          fullName,
          githubUpdatedAt: new Date(0),
        })),
      )
      .onConflictDoNothing();
  });
