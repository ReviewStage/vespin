import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import {
  type KeyRing,
  openProviderKey,
  parseKeyRing,
  sealProviderKey,
} from "@repo/database/models/provider-key-seal";
import { listProviderKeyRows, saveProviderKey } from "@repo/database/models/provider-key-store";
import { accountProviderKey } from "@repo/database/schemas/account-provider-key";
import { user } from "@repo/database/schemas/auth";
import { githubPersonalToken } from "@repo/database/schemas/github-personal-token";
import { getTestDB, openWorkspace } from "@repo/database/testing";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  type ProviderKeyKind,
  type ProviderKeyProvider,
} from "@repo/features/provider-key-wire";
import { Effect, Redacted, Result } from "effect";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "../http/http.js";
import { handleProviderKeyRewrap, type ProviderKeyRewrapOptions } from "./provider-key-rewrap.js";

const KEK = {
  ONE: `1:${Buffer.alloc(32, 1).toString("base64")}`,
  TWO: `2:${Buffer.alloc(32, 2).toString("base64")}`,
} as const;

function ring(value: string): KeyRing {
  const parsed = parseKeyRing(Redacted.make(value));

  if (Result.isFailure(parsed)) return assert.fail(`not a ring: ${parsed.failure}`);

  return parsed.success;
}

const storeKey = (
  keys: KeyRing,
  userId: string,
  workspaceId: string,
  provider: ProviderKeyProvider,
  key: string,
  kind: ProviderKeyKind = PROVIDER_KEY_KIND.API_KEY,
) =>
  saveProviderKey({
    userId,
    workspaceId,
    provider,
    kind,
    sealed: sealProviderKey(keys, { userId, provider, kind }, Redacted.make(key)),
    hint: "sk-…test",
    fastAccess: null,
    now: new Date(0),
  });

const openedUnder = (
  keys: KeyRing,
  userId: string,
  workspaceId: string,
  kind: ProviderKeyKind = PROVIDER_KEY_KIND.API_KEY,
) =>
  Effect.map(listProviderKeyRows(userId, workspaceId, kind), (rows) =>
    rows.map((row) => {
      const opened = openProviderKey(keys, { userId, provider: row.provider, kind }, row);

      return [
        row.provider,
        row.keyVersion,
        Result.isSuccess(opened) ? Redacted.value(opened.success) : "unreadable",
      ];
    }),
  );

it.layer(getTestDB())("the provider key rewrap", (it) => {
  it.effect(
    "the endpoint rewraps only for a POST under the deployment's secret, and answers the counts and the version they moved onto",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        yield* db.delete(accountProviderKey);
        yield* db.delete(githubPersonalToken);
        const owner = `user-${randomUUID()}`;
        yield* db.insert(user).values({ id: owner, name: "Test User", email: `${owner}@app.test` });
        const workspace = yield* openWorkspace(owner);
        yield* storeKey(
          ring(KEK.ONE),
          owner,
          workspace,
          PROVIDER_KEY_PROVIDER.OPENAI,
          "sk-proj-endpoint-openai",
        );
        const secret = Redacted.make("cron-secret-for-this-test");
        const keys = Redacted.make(`${KEK.TWO},${KEK.ONE}`);

        const ask = (
          init: { method?: string; bearer?: string },
          held: Pick<ProviderKeyRewrapOptions, "cronSecret" | "keys"> = {
            cronSecret: secret,
            keys,
          },
        ) =>
          Effect.gen(function* () {
            const response = yield* handleProviderKeyRewrap({
              request: new Request("https://app.test/api/maintenance/provider-keys-rewrap", {
                method: init.method ?? "POST",
                headers:
                  init.bearer === undefined ? {} : { authorization: `Bearer ${init.bearer}` },
              }),
              ...held,
            });

            return { status: response.status, body: yield* Effect.promise(() => response.json()) };
          });

        const wrongMethod = yield* ask({ method: "GET", bearer: "cron-secret-for-this-test" });
        const noBearer = yield* ask({});
        const wrongBearer = yield* ask({ bearer: "not-the-secret" });

        const noRing = yield* ask(
          { bearer: "cron-secret-for-this-test" },
          { cronSecret: secret, keys: undefined },
        );

        const moved = yield* ask({ bearer: "cron-secret-for-this-test" });

        assert.deepEqual(wrongMethod, {
          status: HOSTED_HTTP_STATUS.METHOD_NOT_ALLOWED,
          body: { error: HOSTED_API_ERROR.METHOD_NOT_ALLOWED },
        });

        for (const refused of [noBearer, wrongBearer]) {
          assert.deepEqual(refused, {
            status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
            body: { error: HOSTED_API_ERROR.INVALID_TOKEN },
          });
        }

        assert.deepEqual(noRing, {
          status: HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE,
          body: { error: HOSTED_API_ERROR.UNAVAILABLE },
        });
        assert.equal(moved.status, HOSTED_HTTP_STATUS.OK);
        assert.deepEqual(moved.body, {
          version: 2,
          moved: 1,
          current: 0,
          changed: 0,
          unreadable: 0,
        });
        assert.deepEqual(yield* openedUnder(ring(KEK.TWO), owner, workspace), [
          [PROVIDER_KEY_PROVIDER.OPENAI, 2, "sk-proj-endpoint-openai"],
        ]);
      }),
  );
});
