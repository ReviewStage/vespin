import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
  type ProviderKeyKind,
  type ProviderKeyProvider,
} from "@repo/features/provider-key-wire";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { accountProviderKey } from "../../schemas/account-provider-key.js";
import { user } from "../../schemas/auth.js";
import { getTestDB } from "../../testing/index.js";
import {
  listAccountProviderKeyRows,
  listEveryProviderKeyRow,
  listProviderKeyRows,
  removeProviderKey,
  reorderSubscriptions,
  resealProviderKey,
  saveProviderKey,
  setPlanStatus,
  setPlanUsage,
  setPlanUsageWindows,
  setProviderKeyForAgents,
  setProviderKeyStatus,
  setSubscriptionLabel,
  withProviderKeyLocked,
} from "../provider-key-store.js";

/**
 * An account's provider credential rows over a real dialect: an API key and
 * a Claude setup-token are rows of their own kind, each read, replaced and
 * removed by its kind for its account alone, a setup-token kept unverified,
 * and the two kinds of one provider standing side by side. A ChatGPT
 * sign-in is a row of its own kind with its access token's expiry, resealed
 * in place under its lock, and the account's ChatGPT host id is minted once
 * and outlives it.
 *
 * Synthetic accounts and seals throughout.
 */

const sealed = (sealedKey: string) => ({ keyVersion: 1, sealedDataKey: "wrap", sealedKey });

const openAccounts = Effect.gen(function* () {
  const [owner, other] = [`user-${randomUUID()}`, `user-${randomUUID()}`];

  for (const id of [owner, other]) {
    yield* Database.use((db) =>
      db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` }),
    );
  }

  return { owner, other };
});

const shown = (
  rows: readonly { provider: string; kind: string; sealedKey: string; status: string }[],
) => rows.map((row) => [row.provider, row.kind, row.sealedKey, row.status]);

it.layer(getTestDB())("the provider key store", (it) => {
  it.effect(
    "an account's keys of every kind are read together in the providers' order, and no other account's among them",
    () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;
        const { ANTHROPIC, OPENAI } = PROVIDER_KEY_PROVIDER;
        const { API_KEY, CHATGPT_OAUTH, CLAUDE_SETUP_TOKEN } = PROVIDER_KEY_KIND;
        const { UNVERIFIED, VERIFIED } = PROVIDER_KEY_STATUS;
        yield* saveProviderKey(
          owner,
          OPENAI,
          CHATGPT_OAUTH,
          sealed("plan"),
          "…a",
          null,
          new Date(1),
        );
        yield* saveProviderKey(owner, ANTHROPIC, API_KEY, sealed("key"), "…b", null, new Date(2));
        yield* saveProviderKey(
          owner,
          ANTHROPIC,
          CLAUDE_SETUP_TOKEN,
          sealed("token"),
          "…c",
          null,
          new Date(3),
        );
        yield* saveProviderKey(other, OPENAI, API_KEY, sealed("theirs"), "…d", null, new Date(4));

        assert.deepEqual(shown(yield* listAccountProviderKeyRows(owner)), [
          [ANTHROPIC, API_KEY, "key", VERIFIED],
          [ANTHROPIC, CLAUDE_SETUP_TOKEN, "token", UNVERIFIED],
          [OPENAI, CHATGPT_OAUTH, "plan", UNVERIFIED],
        ]);
        assert.deepEqual(shown(yield* listAccountProviderKeyRows(other)), [
          [OPENAI, API_KEY, "theirs", VERIFIED],
        ]);
      }),
  );

  it.effect(
    "a row of a kind or provider this build does not know is read past, and the account's other keys still read",
    () =>
      Effect.gen(function* () {
        const { owner } = yield* openAccounts;
        const { ANTHROPIC } = PROVIDER_KEY_PROVIDER;
        const { API_KEY } = PROVIDER_KEY_KIND;
        yield* saveProviderKey(owner, ANTHROPIC, API_KEY, sealed("key"), "…a", null, new Date(1));
        // Note that we write these rows by hand, because they stand for what a later build saved.
        yield* Database.use((db) =>
          db.insert(accountProviderKey).values(
            [
              {
                provider: ANTHROPIC,
                // SAFETY: a kind outside the closed set is what this case stands for.
                kind: "later_plan" as ProviderKeyKind,
              },
              {
                // SAFETY: a provider outside the closed set is what this case stands for.
                provider: "later_provider" as ProviderKeyProvider,
                kind: API_KEY,
              },
            ].map((unknown) => ({
              ...unknown,
              userId: owner,
              ...sealed("later"),
              hint: "…b",
              status: PROVIDER_KEY_STATUS.UNVERIFIED,
              statusAt: new Date(2),
              createdAt: new Date(2),
            })),
          ),
        );

        // A save locks every row of its provider, the later kind's among them.
        yield* saveProviderKey(owner, ANTHROPIC, API_KEY, sealed("key-2"), "…c", null, new Date(3));

        const known = [
          [ANTHROPIC, API_KEY, "key", PROVIDER_KEY_STATUS.VERIFIED],
          [ANTHROPIC, API_KEY, "key-2", PROVIDER_KEY_STATUS.VERIFIED],
        ];

        assert.deepEqual(shown(yield* listAccountProviderKeyRows(owner)), known);
        assert.deepEqual(shown(yield* listProviderKeyRows(owner, API_KEY)), known);
        assert.deepEqual(
          (yield* listEveryProviderKeyRow())
            .filter((row) => row.userId === owner)
            .map((row) => row.sealedKey),
          ["key", "key-2"],
        );
      }),
  );

  it.effect(
    "a setup-token is kept unverified as its own kind, read and replaced by its kind, and no other account reads it",
    () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;
        const { ANTHROPIC, OPENAI } = PROVIDER_KEY_PROVIDER;
        const { API_KEY, CLAUDE_SETUP_TOKEN } = PROVIDER_KEY_KIND;
        yield* saveProviderKey(
          owner,
          ANTHROPIC,
          CLAUDE_SETUP_TOKEN,
          sealed("token-1"),
          "sk-ant-…aaaa",
          null,
          new Date(1),
        );
        yield* saveProviderKey(
          owner,
          ANTHROPIC,
          CLAUDE_SETUP_TOKEN,
          sealed("token-2"),
          "sk-ant-…bbbb",
          null,
          new Date(2),
        );
        yield* saveProviderKey(
          owner,
          OPENAI,
          API_KEY,
          sealed("key-1"),
          "sk-…cccc",
          null,
          new Date(3),
        );

        assert.deepEqual(shown(yield* listProviderKeyRows(owner, CLAUDE_SETUP_TOKEN)), [
          [ANTHROPIC, CLAUDE_SETUP_TOKEN, "token-2", PROVIDER_KEY_STATUS.UNVERIFIED],
        ]);
        assert.deepEqual(shown(yield* listProviderKeyRows(owner, API_KEY)), [
          [OPENAI, API_KEY, "key-1", PROVIDER_KEY_STATUS.VERIFIED],
        ]);
        assert.deepEqual(yield* listProviderKeyRows(other, CLAUDE_SETUP_TOKEN), []);
        assert.deepEqual(yield* listProviderKeyRows(other, API_KEY), []);

        const everyOfOwner = (yield* listEveryProviderKeyRow()).filter(
          (row) => row.userId === owner,
        );

        assert.deepEqual(
          everyOfOwner.map((row) => [row.provider, row.kind]),
          [
            [ANTHROPIC, CLAUDE_SETUP_TOKEN],
            [OPENAI, API_KEY],
          ],
        );
      }),
  );

  it.effect(
    "a provider's API key and setup-token stand side by side, each replaced and removed by its own kind, of its own account alone",
    () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;
        const { ANTHROPIC } = PROVIDER_KEY_PROVIDER;
        const { API_KEY, CLAUDE_SETUP_TOKEN } = PROVIDER_KEY_KIND;

        const save = (
          userId: string,
          kind: typeof API_KEY | typeof CLAUDE_SETUP_TOKEN,
          key: string,
        ) =>
          saveProviderKey(userId, ANTHROPIC, kind, sealed(key), "sk-ant-…test", null, new Date(1));

        yield* save(owner, API_KEY, "key");
        yield* save(owner, CLAUDE_SETUP_TOKEN, "token");
        yield* save(other, API_KEY, "other-key");
        yield* save(other, CLAUDE_SETUP_TOKEN, "other-token");
        yield* save(owner, CLAUDE_SETUP_TOKEN, "token-2");

        const ownerKeys = shown(yield* listProviderKeyRows(owner, API_KEY));
        const ownerTokens = shown(yield* listProviderKeyRows(owner, CLAUDE_SETUP_TOKEN));
        yield* removeProviderKey(owner, ANTHROPIC, CLAUDE_SETUP_TOKEN);
        const keysLeft = shown(yield* listProviderKeyRows(owner, API_KEY));
        const tokensLeft = shown(yield* listProviderKeyRows(owner, CLAUDE_SETUP_TOKEN));
        yield* removeProviderKey(other, ANTHROPIC, API_KEY);

        assert.deepEqual(ownerKeys, [[ANTHROPIC, API_KEY, "key", PROVIDER_KEY_STATUS.VERIFIED]]);
        assert.deepEqual(
          ownerTokens,
          [[ANTHROPIC, CLAUDE_SETUP_TOKEN, "token-2", PROVIDER_KEY_STATUS.UNVERIFIED]],
          "a save replaces the row of its own kind and leaves the other",
        );
        assert.deepEqual(keysLeft, ownerKeys, "removing the setup-token leaves the API key");
        assert.deepEqual(tokensLeft, []);
        assert.deepEqual(
          shown(yield* listProviderKeyRows(other, CLAUDE_SETUP_TOKEN)),
          [[ANTHROPIC, CLAUDE_SETUP_TOKEN, "other-token", PROVIDER_KEY_STATUS.UNVERIFIED]],
          "removing the API key leaves the setup-token, and the owner's changes touch no other account",
        );
        assert.deepEqual(yield* listProviderKeyRows(other, API_KEY), []);
        assert.deepEqual(shown(yield* listProviderKeyRows(owner, API_KEY)), ownerKeys);
      }),
  );

  it.effect(
    "a ChatGPT sign-in is kept as its own kind with its expiry, resealed in place under its lock only from the seal it was read with, and no other account reads or reseals it",
    () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;
        const { OPENAI } = PROVIDER_KEY_PROVIDER;
        const { API_KEY, CHATGPT_OAUTH } = PROVIDER_KEY_KIND;
        yield* saveProviderKey(
          owner,
          OPENAI,
          CHATGPT_OAUTH,
          sealed("signin-1"),
          "ChatGPT",
          null,
          new Date(1),
          new Date(3_600_000),
        );

        const [held] = yield* listProviderKeyRows(owner, CHATGPT_OAUTH);
        const id = held?.id ?? "";

        const resealed = yield* withProviderKeyLocked(
          owner,
          OPENAI,
          CHATGPT_OAUTH,
          undefined,
          (row) =>
            resealProviderKey(
              owner,
              Option.getOrThrow(row).id,
              Option.getOrThrow(row).sealedKey,
              sealed("signin-2"),
              new Date(7_200_000),
            ),
        );

        const stale = yield* resealProviderKey(
          owner,
          id,
          "signin-1",
          sealed("signin-3"),
          new Date(9_000_000),
        );

        const othersReseal = yield* resealProviderKey(
          other,
          id,
          "signin-2",
          sealed("signin-4"),
          new Date(9_000_000),
        );

        const othersLocked = yield* withProviderKeyLocked(other, OPENAI, CHATGPT_OAUTH, id, (row) =>
          Effect.succeed(Option.isNone(row)),
        );

        assert.deepEqual([resealed, stale, othersReseal], [true, false, false]);
        assert.equal(othersLocked, true);
        const [row] = yield* listProviderKeyRows(owner, CHATGPT_OAUTH);
        assert.deepEqual(
          [row?.sealedKey, row?.status, row?.accessExpiresAt?.getTime(), row?.createdAt.getTime()],
          ["signin-2", PROVIDER_KEY_STATUS.UNVERIFIED, 7_200_000, 1],
        );
        assert.deepEqual(yield* listProviderKeyRows(owner, API_KEY), []);
        assert.deepEqual(yield* listProviderKeyRows(other, CHATGPT_OAUTH), []);
      }),
  );

  it.effect(
    "a plan connected pays for the account's agents by default; the default is turned for that account alone, kept across a replaced token, and back on once the plan is connected again",
    () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;
        const { ANTHROPIC } = PROVIDER_KEY_PROVIDER;
        const { CLAUDE_SETUP_TOKEN } = PROVIDER_KEY_KIND;

        const connect = (account: string, seal: string) =>
          saveProviderKey(
            account,
            ANTHROPIC,
            CLAUDE_SETUP_TOKEN,
            sealed(seal),
            "sk-ant-oat…",
            null,
            new Date(0),
          );

        const forAgents = (account: string) =>
          Effect.map(listProviderKeyRows(account, CLAUDE_SETUP_TOKEN), (rows) =>
            rows.map((row) => row.forAgents),
          );

        yield* connect(owner, "first");
        yield* connect(other, "theirs");
        assert.deepEqual(yield* forAgents(owner), [true]);

        assert.equal(
          yield* setProviderKeyForAgents(owner, ANTHROPIC, CLAUDE_SETUP_TOKEN, false),
          true,
        );
        assert.deepEqual(yield* forAgents(owner), [false]);
        assert.deepEqual(yield* forAgents(other), [true]);

        yield* connect(owner, "replaced");
        assert.deepEqual(yield* forAgents(owner), [false]);

        yield* removeProviderKey(owner, ANTHROPIC, CLAUDE_SETUP_TOKEN);
        assert.equal(
          yield* setProviderKeyForAgents(owner, ANTHROPIC, CLAUDE_SETUP_TOKEN, false),
          false,
        );
        yield* connect(owner, "again");
        assert.deepEqual(yield* forAgents(owner), [true]);
      }),
  );

  it.effect(
    "a turn's word on a plan lands on its account's row alone, with a limit's reset, and never over an unreadable row, a sign-in saved after the turn, invalid with verified, or a status written since with verified",
    () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;
        const { OPENAI } = PROVIDER_KEY_PROVIDER;
        const { CHATGPT_OAUTH } = PROVIDER_KEY_KIND;

        const signIn = (account: string) =>
          saveProviderKey(
            account,
            OPENAI,
            CHATGPT_OAUTH,
            sealed("sign-in"),
            "ChatGPT",
            null,
            new Date(1_000),
          );

        const owned = yield* signIn(owner);
        yield* signIn(other);

        const read = (account: string) =>
          Effect.map(listProviderKeyRows(account, CHATGPT_OAUTH), ([row]) => [
            row?.status,
            row?.limitResetsAt?.getTime() ?? null,
          ]);

        const write = (
          status: Parameters<typeof setPlanStatus>[3],
          savedBy: number,
          resets?: number,
        ) =>
          setPlanStatus(
            owner,
            OPENAI,
            CHATGPT_OAUTH,
            status,
            resets === undefined ? undefined : new Date(resets),
            new Date(savedBy),
            new Date(5_000),
            owned,
          );

        const seen: unknown[] = [];

        yield* write(PROVIDER_KEY_STATUS.LIMIT_REACHED, 2_000, 9_000);
        seen.push(yield* read(owner), yield* read(other));
        yield* write(PROVIDER_KEY_STATUS.VERIFIED, 2_000);
        seen.push(yield* read(owner));
        yield* write(PROVIDER_KEY_STATUS.INVALID, 500);
        seen.push(yield* read(owner));
        yield* write(PROVIDER_KEY_STATUS.INVALID, 2_000);
        yield* write(PROVIDER_KEY_STATUS.VERIFIED, 2_000);
        seen.push(yield* read(owner));
        yield* setProviderKeyStatus(
          owner,
          OPENAI,
          "sign-in",
          PROVIDER_KEY_STATUS.UNREADABLE,
          new Date(5_000),
        );
        yield* write(PROVIDER_KEY_STATUS.INELIGIBLE, 2_000);
        seen.push(yield* read(owner));

        assert.deepEqual(seen, [
          [PROVIDER_KEY_STATUS.LIMIT_REACHED, 9_000],
          [PROVIDER_KEY_STATUS.UNVERIFIED, null],
          [PROVIDER_KEY_STATUS.LIMIT_REACHED, 9_000],
          [PROVIDER_KEY_STATUS.LIMIT_REACHED, 9_000],
          [PROVIDER_KEY_STATUS.INVALID, null],
          [PROVIDER_KEY_STATUS.UNREADABLE, null],
        ]);
      }),
  );

  it.effect(
    "subscriptions are added in order; a save naming none replaces the first, one naming an id that one, and a ChatGPT sign-in as a stored account its own row",
    () =>
      Effect.gen(function* () {
        const { owner } = yield* openAccounts;
        const { OPENAI } = PROVIDER_KEY_PROVIDER;
        const { CHATGPT_OAUTH } = PROVIDER_KEY_KIND;

        const save = (seal: string, placement: Parameters<typeof saveProviderKey>[8]) =>
          saveProviderKey(
            owner,
            OPENAI,
            CHATGPT_OAUTH,
            sealed(seal),
            "ChatGPT",
            null,
            new Date(1),
            null,
            placement,
          );

        const order = () =>
          Effect.map(listProviderKeyRows(owner, CHATGPT_OAUTH), (rows) =>
            rows.map((row) => [row.id, row.sealedKey, row.accountEmail]),
          );

        const first = yield* save("a-1", { accountEmail: "a@example.test" });
        const second = yield* save("b-1", { accountEmail: "b@example.test", add: true });
        const third = yield* save("c-1", { accountEmail: "c@example.test", add: true });
        assert.deepEqual(yield* order(), [
          [first, "a-1", "a@example.test"],
          [second, "b-1", "b@example.test"],
          [third, "c-1", "c@example.test"],
        ]);

        assert.equal(yield* save("b-2", { accountEmail: "b@example.test", add: true }), second);
        assert.equal(yield* save("c-2", { subscriptionId: third }), third);
        assert.equal(yield* save("d-1", { accountEmail: "d@example.test" }), first);
        assert.deepEqual(yield* order(), [
          [first, "d-1", "d@example.test"],
          [second, "b-2", "b@example.test"],
          [third, "c-2", null],
        ]);
      }),
  );

  it.effect(
    "a call naming a subscription reaches that one alone, one naming none the first, and no account reaches another's by its id",
    () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;
        const { ANTHROPIC } = PROVIDER_KEY_PROVIDER;
        const { CLAUDE_SETUP_TOKEN } = PROVIDER_KEY_KIND;

        const add = (account: string, seal: string) =>
          saveProviderKey(
            account,
            ANTHROPIC,
            CLAUDE_SETUP_TOKEN,
            sealed(seal),
            "sk-ant-oat…",
            null,
            new Date(1_000),
            null,
            { add: true },
          );

        const first = yield* add(owner, "first");
        const second = yield* add(owner, "second");
        yield* add(other, "theirs");

        const shownOf = (account: string) =>
          Effect.map(listProviderKeyRows(account, CLAUDE_SETUP_TOKEN), (rows) =>
            rows.map((row) => [row.sealedKey, row.status, row.forAgents]),
          );

        yield* setPlanStatus(
          owner,
          ANTHROPIC,
          CLAUDE_SETUP_TOKEN,
          PROVIDER_KEY_STATUS.LIMIT_REACHED,
          new Date(9_000),
          new Date(2_000),
          new Date(5_000),
          second,
        );
        yield* setPlanStatus(
          owner,
          ANTHROPIC,
          CLAUDE_SETUP_TOKEN,
          PROVIDER_KEY_STATUS.INVALID,
          undefined,
          new Date(2_000),
          new Date(5_000),
          first,
        );
        assert.equal(
          yield* setProviderKeyForAgents(owner, ANTHROPIC, CLAUDE_SETUP_TOKEN, false, second),
          true,
        );
        assert.deepEqual(yield* shownOf(owner), [
          ["first", PROVIDER_KEY_STATUS.INVALID, true],
          ["second", PROVIDER_KEY_STATUS.LIMIT_REACHED, false],
        ]);

        assert.equal(
          yield* setProviderKeyForAgents(other, ANTHROPIC, CLAUDE_SETUP_TOKEN, false, first),
          false,
        );
        yield* removeProviderKey(other, ANTHROPIC, CLAUDE_SETUP_TOKEN, second);

        const othersLock = yield* withProviderKeyLocked(
          other,
          ANTHROPIC,
          CLAUDE_SETUP_TOKEN,
          first,
          (row) => Effect.succeed(Option.isNone(row)),
        );

        assert.equal(othersLock, true);
        yield* add(other, "theirs-2");
        assert.deepEqual(
          (yield* shownOf(owner)).map(([seal]) => seal),
          ["first", "second"],
          "another account's calls by the owner's ids reach none of the owner's subscriptions",
        );

        yield* removeProviderKey(owner, ANTHROPIC, CLAUDE_SETUP_TOKEN);
        assert.deepEqual(
          (yield* shownOf(owner)).map(([seal]) => seal),
          ["second"],
          "a removal naming none removes the first, and the next one becomes the first",
        );
        yield* removeProviderKey(owner, ANTHROPIC, CLAUDE_SETUP_TOKEN, second);
        assert.deepEqual(yield* shownOf(owner), []);
        assert.deepEqual(
          (yield* shownOf(other)).map(([seal]) => seal),
          ["theirs", "theirs-2"],
        );
      }),
  );

  it.effect(
    "a reorder puts the named subscriptions first in its order and the rest after, a rename names one, and neither reaches another account's",
    () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;
        const { ANTHROPIC } = PROVIDER_KEY_PROVIDER;
        const { CLAUDE_SETUP_TOKEN } = PROVIDER_KEY_KIND;

        const add = (account: string, seal: string) =>
          saveProviderKey(
            account,
            ANTHROPIC,
            CLAUDE_SETUP_TOKEN,
            sealed(seal),
            "sk-ant-oat…",
            null,
            new Date(1_000),
            null,
            { add: true },
          );

        const first = yield* add(owner, "first");
        const second = yield* add(owner, "second");
        const third = yield* add(owner, "third");
        const theirs = yield* add(other, "theirs");

        const shownOf = (account: string) =>
          Effect.map(listProviderKeyRows(account, CLAUDE_SETUP_TOKEN), (rows) =>
            rows.map((row) => [row.sealedKey, row.label]),
          );

        yield* reorderSubscriptions(owner, ANTHROPIC, [third, theirs, first]);
        yield* setSubscriptionLabel(owner, ANTHROPIC, CLAUDE_SETUP_TOKEN, first, "Personal Max");
        yield* setSubscriptionLabel(owner, ANTHROPIC, CLAUDE_SETUP_TOKEN, theirs, "Taken");
        assert.deepEqual(yield* shownOf(owner), [
          ["third", null],
          ["first", "Personal Max"],
          ["second", null],
        ]);

        yield* reorderSubscriptions(other, ANTHROPIC, [second, first]);
        yield* setSubscriptionLabel(other, ANTHROPIC, CLAUDE_SETUP_TOKEN, first, "Theirs now");
        assert.deepEqual(
          (yield* shownOf(owner)).map(([seal, label]) => [seal, label]),
          [
            ["third", null],
            ["first", "Personal Max"],
            ["second", null],
          ],
          "another account's calls by the owner's ids move and name none of the owner's",
        );
        assert.deepEqual(yield* shownOf(other), [["theirs", null]]);

        yield* setSubscriptionLabel(owner, ANTHROPIC, CLAUDE_SETUP_TOKEN, first, null);
        assert.deepEqual((yield* shownOf(owner))[1], ["first", null]);
      }),
  );

  it.effect(
    "a provider's answer to a usage ask replaces the plan's windows, but never a turn's reading heard after the ask went out",
    () =>
      Effect.gen(function* () {
        const { owner } = yield* openAccounts;
        const { CHATGPT_OAUTH } = PROVIDER_KEY_KIND;

        const plan = yield* saveProviderKey(
          owner,
          PROVIDER_KEY_PROVIDER.OPENAI,
          CHATGPT_OAUTH,
          sealed("plan"),
          "ChatGPT",
          null,
          new Date(1_000),
        );

        const windowsOf = Effect.map(listProviderKeyRows(owner, CHATGPT_OAUTH), (rows) =>
          rows.map((row) => row.usageWindows),
        );

        const session = { usedPercent: 10, windowMins: 300 };

        yield* setPlanUsageWindows(owner, plan, [session], new Date(2_000));
        const answered = yield* windowsOf;
        // A turn hears the session at 60% while the next ask, sent at 3s, is still out; its answer lands after.
        yield* setPlanUsage(
          owner,
          PROVIDER_KEY_PROVIDER.OPENAI,
          CHATGPT_OAUTH,
          { usedPercent: 60, windowMins: 300 },
          new Date(4_000),
          new Date(4_000),
          plan,
        );
        yield* setPlanUsageWindows(
          owner,
          plan,
          [{ usedPercent: 20, windowMins: 300 }],
          new Date(3_000),
        );

        assert.deepEqual(answered, [[session]]);
        assert.deepEqual(yield* windowsOf, [[{ usedPercent: 60, windowMins: 300 }]]);
      }),
  );
});
