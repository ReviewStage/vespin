import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { EXPERIMENT } from "@repo/settings";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { getTestDB, openWorkspace } from "../../testing/index.js";
import {
  experimentOnInAnyWorkspaceOf,
  setWorkspaceExperiment,
} from "../workspace-experiment-store.js";

/**
 * A workspace's experiments over a real dialect: off until an admin turns
 * one on, its own and no other workspace's, and naming who changed it last
 * for as long as their account stands.
 *
 * Synthetic accounts and workspaces throughout.
 */

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

it.layer(getTestDB())("a workspace's experiments", (it) => {
  it.effect(
    "read as on for a member of a workspace that turned one on, and for no one outside it",
    () =>
      Effect.gen(function* () {
        const [ada, bob] = [yield* openAccount, yield* openAccount];
        const acme = yield* openWorkspace(ada);
        yield* openWorkspace(bob);
        const before = yield* experimentOnInAnyWorkspaceOf(ada, EXPERIMENT.GEMINI);
        yield* setWorkspaceExperiment({
          organizationId: acme,
          experiment: EXPERIMENT.GEMINI,
          on: true,
          by: ada,
        });

        const read = {
          ada: yield* experimentOnInAnyWorkspaceOf(ada, EXPERIMENT.GEMINI),
          bob: yield* experimentOnInAnyWorkspaceOf(bob, EXPERIMENT.GEMINI),
          other: yield* experimentOnInAnyWorkspaceOf(ada, EXPERIMENT.REPLY_BUTTONS),
        };

        yield* setWorkspaceExperiment({
          organizationId: acme,
          experiment: EXPERIMENT.GEMINI,
          on: false,
          by: ada,
        });
        const after = yield* experimentOnInAnyWorkspaceOf(ada, EXPERIMENT.GEMINI);

        assert.equal(before, false);
        assert.deepEqual(read, { ada: true, bob: false, other: false });
        assert.equal(after, false);
      }),
  );
});
