import assert from "node:assert/strict";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { integrationConnection } from "@repo/database/schemas/integration";
import { getTestDB } from "@repo/database/testing";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { noNetwork } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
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

  return { owner, grant };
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

  it.effect(
    "an unchanged list leaves the kept tools unwritten, and a changed one replaces them",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const { owner, grant } = yield* connectedMember;
        const start = (yield* DateTime.nowAsDate).getTime();
        const [first, second, third] = [new Date(start), new Date(start + 1), new Date(start + 2)];
        const marked = [{ name: "marked" }];
        const changed = [{ name: "list_projects" }];

        yield* storeTools(grant, TOOLS, first);
        yield* db
          .update(integrationConnection)
          .set({ tools: marked })
          .where(eq(integrationConnection.userId, owner.userId));

        yield* storeTools(grant, TOOLS, second);
        expect(yield* readStoredTools(grant)).toEqual({ tools: marked, listedAt: second });

        yield* storeTools(grant, changed, third);
        expect(yield* readStoredTools(grant)).toEqual({ tools: changed, listedAt: third });
      }),
  );

  it.effect("the same list is kept again after the member signs in again", () =>
    Effect.gen(function* () {
      const { owner, grant } = yield* connectedMember;
      yield* storeTools(grant, TOOLS, yield* DateTime.nowAsDate);
      yield* beginIntegrationSignIn(owner, firstIntegrationAccount(owner.userId, LINEAR), "again");
      yield* completeIntegrationSignIn(owner, LINEAR, "again");
      expect(yield* readStoredTools(grant)).toBeUndefined();

      const listedAt = yield* DateTime.nowAsDate;
      yield* storeTools(grant, TOOLS, listedAt);
      expect(yield* readStoredTools(grant)).toEqual({ tools: TOOLS, listedAt });
    }),
  );
});
