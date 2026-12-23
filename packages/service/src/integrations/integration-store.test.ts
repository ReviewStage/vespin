import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { INTEGRATION_ROW_STATUS } from "@repo/database/integration-vocabulary";
import { oauthStateHash } from "@repo/database/models/oauth-state";
import { integrationConnection } from "@repo/database/schemas/integration";
import { getTestDB } from "@repo/database/testing";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { noNetwork } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { Effect, Layer } from "effect";
import { openGithubUser } from "../testing/github-app-fake.js";
import { firstIntegrationAccount } from "../testing/integration-connect.js";
import {
  beginIntegrationSignIn,
  completeIntegrationSignIn,
  expireIntegrationConnection,
  readIntegrationConnection,
  readIntegrationConnections,
  readIntegrationSignIn,
} from "./integration-store.js";

const LINEAR = INTEGRATION_PROVIDER.LINEAR;

it.layer(Layer.mergeAll(getTestDB(), noNetwork))("the integration connection rows", (it) => {
  it.effect("an account reads its own rows and never another account's", () =>
    Effect.gen(function* () {
      const mine = yield* openGithubUser();
      const theirs = yield* openGithubUser();
      yield* beginIntegrationSignIn(mine, firstIntegrationAccount(mine, LINEAR), "state-own");
      yield* completeIntegrationSignIn(mine, LINEAR, oauthStateHash("state-own"));
      yield* beginIntegrationSignIn(theirs, firstIntegrationAccount(theirs, LINEAR), "state-other");

      const mineRows = yield* readIntegrationConnections(mine);
      assert.deepEqual(
        mineRows.map((row) => [row.userId, row.provider, row.status, row.stateHash]),
        [[mine, LINEAR, INTEGRATION_ROW_STATUS.CONNECTED, undefined]],
      );
      assert.ok(mineRows[0]?.connectedAt instanceof Date, "a completed sign-in names its grant");
      const theirRows = yield* readIntegrationConnections(theirs);
      assert.deepEqual(
        theirRows.map((row) => [row.userId, row.status]),
        [[theirs, INTEGRATION_ROW_STATUS.PENDING]],
      );

      const [stored] = yield* Database.use((db) =>
        db
          .select({ state: integrationConnection.state })
          .from(integrationConnection)
          .where(eq(integrationConnection.userId, theirs)),
      );

      assert.deepEqual(stored, { state: null }, "a pending sign-in keeps no plaintext state");
      assert.equal((yield* readIntegrationSignIn("state-other"))?.userId, theirs);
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
});
