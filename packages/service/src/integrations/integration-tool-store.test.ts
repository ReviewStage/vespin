import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { getTestDB } from "@repo/database/testing";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { noNetwork } from "@repo/wire/testing";
import { DateTime, Effect, Layer } from "effect";
import { openGithubUser } from "../testing/github-app-fake.js";
import { firstIntegrationAccount, openIntegrationOwner } from "../testing/integration-connect.js";
import { beginIntegrationSignIn, completeIntegrationSignIn } from "./integration-store.js";
import { INTEGRATION_GRANT_HOLDER, type IntegrationGrantRef } from "./integration-token.js";
import { readStoredTools, storeTools } from "./integration-tool-store.js";

const LINEAR = INTEGRATION_PROVIDER.LINEAR;

const TOOLS = [{ name: "list_issues", description: "List issues." }, { name: "create_issue" }];

const connectedMember = Effect.gen(function* () {
  const owner = yield* openIntegrationOwner(yield* openGithubUser());
  const { userId } = owner;
  yield* beginIntegrationSignIn(owner, firstIntegrationAccount(userId, LINEAR), `s-${userId}`);
  yield* completeIntegrationSignIn(owner, LINEAR, `s-${userId}`);

  const grant: IntegrationGrantRef = {
    holder: INTEGRATION_GRANT_HOLDER.ACCOUNT,
    provider: LINEAR,
    organizationId: owner.organizationId,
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
