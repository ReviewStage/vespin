import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { EXPERIMENT, GRADUATED_WORKSPACE_EXPERIMENT } from "@repo/settings";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { workspaceExperiment } from "../../schemas/workspace-experiment.js";
import { getTestDB, openWorkspace } from "../../testing/index.js";
import {
  graduatedOnSince,
  setWorkspaceExperiment,
  workspaceExperimentOn,
  workspaceExperimentsOf,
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
    "stand off until turned on, belong to their workspace alone, and keep the last real change's author, through a write that changes nothing, until that account goes",
    () =>
      Effect.gen(function* () {
        const [ada, bob] = [yield* openAccount, yield* openAccount];
        const acme = yield* openWorkspace(ada);
        const beta = yield* openWorkspace(bob);
        const before = yield* workspaceExperimentOn(acme, EXPERIMENT.REPLY_BUTTONS);

        yield* setWorkspaceExperiment({
          organizationId: acme,
          experiment: EXPERIMENT.REPLY_BUTTONS,
          on: true,
          by: ada,
        });
        yield* setWorkspaceExperiment({
          organizationId: acme,
          experiment: EXPERIMENT.MANAGERS,
          on: true,
          by: ada,
        });
        yield* setWorkspaceExperiment({
          organizationId: acme,
          experiment: EXPERIMENT.MANAGERS,
          on: false,
          by: bob,
        });
        yield* setWorkspaceExperiment({
          organizationId: acme,
          experiment: EXPERIMENT.REPLY_BUTTONS,
          on: true,
          by: bob,
        });

        const read = {
          acmeReplyButtons: yield* workspaceExperimentOn(acme, EXPERIMENT.REPLY_BUTTONS),
          acmeManagers: yield* workspaceExperimentOn(acme, EXPERIMENT.MANAGERS),
          betaReplyButtons: yield* workspaceExperimentOn(beta, EXPERIMENT.REPLY_BUTTONS),
        };

        const betaStandings = yield* workspaceExperimentsOf(beta);
        yield* Database.use((db) => db.delete(user).where(eq(user.id, bob)));
        const standings = yield* workspaceExperimentsOf(acme);

        assert.equal(before, false);
        assert.deepEqual(read, {
          acmeReplyButtons: true,
          acmeManagers: false,
          betaReplyButtons: false,
        });
        assert.deepEqual(betaStandings, []);
        assert.deepEqual(
          standings
            .map(({ experiment, on, changedBy }) => ({ experiment, on, changedBy }))
            .toSorted((a, b) => a.experiment.localeCompare(b.experiment)),
          [
            { experiment: EXPERIMENT.MANAGERS, on: false, changedBy: undefined },
            { experiment: EXPERIMENT.REPLY_BUTTONS, on: true, changedBy: ada },
          ],
        );
      }),
  );

  it.effect(
    "answer when a graduated experiment was last turned on in its own workspace alone, and none where it stands off",
    () =>
      Effect.gen(function* () {
        const ada = yield* openAccount;

        const [acme, beta, gamma] = [
          yield* openWorkspace(ada),
          yield* openWorkspace(ada),
          yield* openWorkspace(ada),
        ];

        const turnedOn = new Date("2026-11-10T12:00:00Z");
        const experiment = GRADUATED_WORKSPACE_EXPERIMENT.DESCRIPTIONS;

        // Note that no build writes a graduated key any more, so its rows are stored as an older build left them.
        yield* Database.use((db) =>
          db.insert(workspaceExperiment).values([
            { organizationId: acme, experiment, on: true, changedBy: ada, changedAt: turnedOn },
            { organizationId: beta, experiment, on: false, changedBy: ada, changedAt: turnedOn },
          ]),
        );

        assert.deepEqual(
          [
            yield* graduatedOnSince(acme, experiment),
            yield* graduatedOnSince(beta, experiment),
            yield* graduatedOnSince(gamma, experiment),
          ],
          [Option.some(turnedOn), Option.none(), Option.none()],
        );
        assert.deepEqual(yield* workspaceExperimentsOf(acme), []);
      }),
  );
});
