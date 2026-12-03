import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { INTEGRATION_ROW_STATUS } from "@repo/database/integration-vocabulary";
import { getTestDB } from "@repo/database/testing";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { noNetwork } from "@repo/wire/testing";
import { Effect, Layer } from "effect";
import { openGithubUser } from "../testing/github-app-fake.js";
import { firstIntegrationAccount } from "../testing/integration-connect.js";
import {
  beginIntegrationSignIn,
  completeIntegrationSignIn,
  deleteIntegrationAccount,
  deleteIntegrationConnection,
  endIntegrationSignIn,
  expireIntegrationConnection,
  readIntegrationConnection,
  readIntegrationConnections,
} from "./integration-store.js";

/**
 * An account's integration rows over the real migration on PGlite: a
 * sign-in is found by its state alone and by no other account's, it settles
 * once, whether with a grant or without one, an account reads only its own
 * rows, and a disconnect or a racing sign-in never takes another account's
 * row.
 */

const LINEAR = INTEGRATION_PROVIDER.LINEAR;
const NOTION = INTEGRATION_PROVIDER.NOTION;

it.layer(Layer.mergeAll(getTestDB(), noNetwork))("the integration connection rows", (it) => {
  it.effect("an account reads its own rows and never another account's", () =>
    Effect.gen(function* () {
      const mine = yield* openGithubUser();
      const theirs = yield* openGithubUser();
      yield* beginIntegrationSignIn(mine, firstIntegrationAccount(mine, LINEAR), "state-own");
      yield* completeIntegrationSignIn(mine, LINEAR, "state-own");
      yield* beginIntegrationSignIn(theirs, firstIntegrationAccount(theirs, LINEAR), "state-other");

      const mineRows = yield* readIntegrationConnections(mine);
      assert.deepEqual(
        mineRows.map((row) => [row.userId, row.provider, row.status, row.state]),
        [[mine, LINEAR, INTEGRATION_ROW_STATUS.CONNECTED, undefined]],
      );
      assert.ok(mineRows[0]?.connectedAt instanceof Date, "a completed sign-in names its grant");
      const theirRows = yield* readIntegrationConnections(theirs);
      assert.deepEqual(
        theirRows.map((row) => [row.userId, row.status]),
        [[theirs, INTEGRATION_ROW_STATUS.PENDING]],
      );
      // Only a connected row expires; a sign-in under way stands as it was.
      yield* expireIntegrationConnection(mine, LINEAR);
      yield* expireIntegrationConnection(theirs, LINEAR);
      assert.equal(
        (yield* readIntegrationConnection(mine, LINEAR))?.status,
        INTEGRATION_ROW_STATUS.EXPIRED,
      );
      assert.equal(
        (yield* readIntegrationConnection(theirs, LINEAR))?.status,
        INTEGRATION_ROW_STATUS.PENDING,
      );
    }),
  );

  it.effect(
    "a sign-in ended without a grant leaves alone a sign-in begun again since, and a row that stood before it",
    () =>
      Effect.gen(function* () {
        const again = yield* openGithubUser();
        const connected = yield* openGithubUser();
        yield* beginIntegrationSignIn(again, firstIntegrationAccount(again, LINEAR), "state-first");
        yield* beginIntegrationSignIn(again, firstIntegrationAccount(again, LINEAR), "state-again");
        yield* beginIntegrationSignIn(
          connected,
          firstIntegrationAccount(connected, LINEAR),
          "state-connected",
        );
        yield* completeIntegrationSignIn(connected, LINEAR, "state-connected");
        yield* beginIntegrationSignIn(
          connected,
          firstIntegrationAccount(connected, LINEAR),
          "state-reconnect",
        );

        yield* endIntegrationSignIn(again, LINEAR, "state-first");
        yield* endIntegrationSignIn(connected, LINEAR, "state-reconnect");

        const standing = yield* readIntegrationConnection(again, LINEAR);
        assert.deepEqual(
          [standing?.status, standing?.state],
          [INTEGRATION_ROW_STATUS.PENDING, "state-again"],
        );
        const kept = yield* readIntegrationConnection(connected, LINEAR);
        assert.deepEqual(
          [kept?.status, kept?.state],
          [INTEGRATION_ROW_STATUS.CONNECTED, undefined],
        );
        yield* endIntegrationSignIn(again, LINEAR, "state-again");
        assert.equal(yield* readIntegrationConnection(again, LINEAR), undefined);
      }),
  );

  it.effect(
    "a sign-in for another account that minted a name already taken does not take, and leaves the account it would have overtaken as it stood",
    () =>
      Effect.gen(function* () {
        const userId = yield* openGithubUser();

        const named = (connectSubject: string) => ({
          provider: NOTION,
          connectionName: "notion-2",
          connectSubject,
        });

        const first = yield* beginIntegrationSignIn(
          userId,
          named("subject-a"),
          `state-race-a-${userId}`,
        );

        const second = yield* beginIntegrationSignIn(
          userId,
          named("subject-b"),
          `state-race-b-${userId}`,
        );

        const row = yield* readIntegrationConnection(userId, "notion-2");
        assert.deepEqual(
          [first !== undefined, second, row?.connectSubject, row?.state],
          [true, undefined, "subject-a", `state-race-a-${userId}`],
        );
      }),
  );

  it.effect(
    "a disconnect of the account read deletes only that account, never one that replaced it under the same name",
    () =>
      Effect.gen(function* () {
        const userId = yield* openGithubUser();

        const under = (connectSubject: string, state: string) =>
          Effect.andThen(
            beginIntegrationSignIn(
              userId,
              { provider: NOTION, connectionName: "notion-2", connectSubject },
              state,
            ),
            completeIntegrationSignIn(userId, "notion-2", state),
          );

        yield* under("subject-read", `state-read-${userId}`);
        const read = yield* readIntegrationConnection(userId, "notion-2");
        assert.ok(read !== undefined);
        // Disconnected and replaced by another account under the same name after it was read.
        yield* deleteIntegrationConnection(userId, "notion-2");
        yield* under("subject-replacing", `state-replacing-${userId}`);

        assert.equal(yield* deleteIntegrationAccount(read), undefined);
        assert.equal(
          (yield* readIntegrationConnection(userId, "notion-2"))?.connectSubject,
          "subject-replacing",
        );
      }),
  );
});
