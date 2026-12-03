import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { getTestDB } from "@repo/database/testing";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { noNetwork } from "@repo/wire/testing";
import { DateTime, Effect, Layer } from "effect";
import { openGithubUser } from "../testing/github-app-fake.js";
import { firstIntegrationAccount } from "../testing/integration-connect.js";
import { beginIntegrationSignIn, completeIntegrationSignIn } from "./integration-store.js";
import { INTEGRATION_GRANT_HOLDER, type IntegrationGrantRef } from "./integration-token.js";
import { readStoredTools, storeTools } from "./integration-tool-store.js";

/**
 * The tools kept on a grant's row over the real migration on PGlite: a
 * list is read back for its own grant alone.
 */

const LINEAR = INTEGRATION_PROVIDER.LINEAR;

/** The tools a list holds, as the provider named them. */
const TOOLS = [{ name: "list_issues", description: "List issues." }, { name: "create_issue" }];

/** A member whose Linear stands connected, and the grant it stands for. */
const connectedMember = Effect.gen(function* () {
  const userId = yield* openGithubUser();
  yield* beginIntegrationSignIn(userId, firstIntegrationAccount(userId, LINEAR), `s-${userId}`);
  yield* completeIntegrationSignIn(userId, LINEAR, `s-${userId}`);

  const grant: IntegrationGrantRef = {
    holder: INTEGRATION_GRANT_HOLDER.ACCOUNT,
    provider: LINEAR,
    userId,
    connectionName: LINEAR,
    connectSubject: userId,
  };

  return { userId, grant };
});

it.layer(Layer.mergeAll(getTestDB(), noNetwork))("the tools kept on a grant", (it) => {
  it.effect("a grant's list is read back for that grant, and never for another account's", () =>
    Effect.gen(function* () {
      const mine = yield* connectedMember;
      const theirs = yield* connectedMember;
      const listedAt = yield* DateTime.nowAsDate;

      yield* storeTools(mine.grant, TOOLS, listedAt);

      assert.deepEqual(yield* readStoredTools(mine.grant), { tools: TOOLS, listedAt });
      assert.equal(yield* readStoredTools(theirs.grant), undefined);
    }),
  );
});
