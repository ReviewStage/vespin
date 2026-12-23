import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { INTEGRATION_ROW_STATUS } from "@repo/database/integration-vocabulary";
import { getTestDB, openWorkspace } from "@repo/database/testing";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { noNetwork } from "@repo/wire/testing";
import { Effect, Layer } from "effect";
import { openGithubUser } from "../testing/github-app-fake.js";
import { firstIntegrationAccount, openIntegrationOwner } from "../testing/integration-connect.js";
import {
  beginIntegrationSignIn,
  completeIntegrationSignIn,
  expireIntegrationConnection,
  readIntegrationConnection,
  readIntegrationConnections,
} from "./integration-store.js";

const LINEAR = INTEGRATION_PROVIDER.LINEAR;

it.layer(Layer.mergeAll(getTestDB(), noNetwork))("the integration connection rows", (it) => {
  it.effect("an account reads its own rows and never another account's", () =>
    Effect.gen(function* () {
      const mine = yield* openIntegrationOwner(yield* openGithubUser());
      const theirs = yield* openIntegrationOwner(yield* openGithubUser());
      yield* beginIntegrationSignIn(
        mine,
        firstIntegrationAccount(mine.userId, LINEAR),
        "state-own",
      );
      yield* completeIntegrationSignIn(mine, LINEAR, "state-own");
      yield* beginIntegrationSignIn(
        theirs,
        firstIntegrationAccount(theirs.userId, LINEAR),
        "state-other",
      );

      const mineRows = yield* readIntegrationConnections(mine);
      assert.deepEqual(
        mineRows.map((row) => [row.userId, row.provider, row.status, row.state]),
        [[mine.userId, LINEAR, INTEGRATION_ROW_STATUS.CONNECTED, undefined]],
      );
      assert.ok(mineRows[0]?.connectedAt instanceof Date, "a completed sign-in names its grant");
      const theirRows = yield* readIntegrationConnections(theirs);
      assert.deepEqual(
        theirRows.map((row) => [row.userId, row.status]),
        [[theirs.userId, INTEGRATION_ROW_STATUS.PENDING]],
      );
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

  it.effect("a workspace reads only its own rows of an account, never another workspace's", () =>
    Effect.gen(function* () {
      const home = yield* openIntegrationOwner(yield* openGithubUser());
      const other = { ...home, organizationId: yield* openWorkspace(home.userId) };
      yield* beginIntegrationSignIn(home, firstIntegrationAccount(home.userId, LINEAR), "s-home");
      yield* completeIntegrationSignIn(home, LINEAR, "s-home");

      assert.deepEqual(yield* readIntegrationConnections(other), []);
      assert.equal(yield* readIntegrationConnection(other, LINEAR), undefined);
      assert.equal(yield* completeIntegrationSignIn(other, LINEAR, "s-home"), false);

      yield* beginIntegrationSignIn(
        other,
        { provider: LINEAR, connectionName: LINEAR, connectSubject: "subject-other" },
        "s-other",
      );
      yield* expireIntegrationConnection(other, LINEAR);

      assert.deepEqual(
        (yield* readIntegrationConnections(home)).map((row) => [row.connectSubject, row.status]),
        [[home.userId, INTEGRATION_ROW_STATUS.CONNECTED]],
      );
      assert.deepEqual(
        (yield* readIntegrationConnections(other)).map((row) => [row.connectSubject, row.status]),
        [["subject-other", INTEGRATION_ROW_STATUS.PENDING]],
      );
    }),
  );
});
