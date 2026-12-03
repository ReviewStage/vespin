import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import { isRecord } from "@repo/wire";
import { Deferred, Effect, Fiber } from "effect";
import { afterEach, vi } from "vitest";
import type { HeldKeptStore } from "./held-kept.js";

import {
  GITHUB_TOKEN,
  KEPT,
  PROVIDER_KEY,
  SAVED_TOKEN,
  settled,
  subject,
} from "./testing/agents-subject.js";

it.effect(
  "a provider key passes through to the service once and is answered back, and held for the windows, as its hint alone, each write's answer laid where the keys are held",
  () =>
    Effect.gen(function* () {
      const { acts, asked, providerKeys } = yield* subject();

      yield* acts.PROVIDER_KEYS_FOLLOW.hold(undefined);
      yield* settled;
      const read = providerKeys().at(-1);

      const saved = yield* acts.PROVIDER_KEYS_SAVE({
        provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
        key: PROVIDER_KEY,
      });

      const removed = yield* acts.PROVIDER_KEYS_REMOVE({
        provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
      });

      assert.deepEqual(read, { "user-dana": { rows: { keys: [KEPT] } } });
      assert.deepEqual(saved, { keys: [KEPT] });
      assert.deepEqual(removed, { keys: [] });
      assert.deepEqual(providerKeys().at(-1), { "user-dana": { rows: { keys: [] } } });
      assert.ok(!JSON.stringify([providerKeys(), saved, removed]).includes(PROVIDER_KEY));
      assert.deepEqual(asked, [
        "keys",
        `save:${PROVIDER_KEY_PROVIDER.ANTHROPIC}:the key`,
        `remove:${PROVIDER_KEY_PROVIDER.ANTHROPIC}`,
      ]);
    }),
);

afterEach(() => {
  vi.restoreAllMocks();
});

it.effect(
  "under Instant surfaces a key save waiting its turn is never sent once another account has signed in",
  () =>
    Effect.gen(function* () {
      let signedIn = "user-dana";
      const { acts, client } = yield* subject({ instant: true, accountId: () => signedIn });
      const answered = yield* Deferred.make<void>();
      const sentAs: string[] = [];

      vi.spyOn(client, "saveProviderKey").mockImplementation(() =>
        Effect.andThen(
          Effect.sync(() => void sentAs.push(signedIn)),
          Effect.as(Deferred.await(answered), { keys: [KEPT] }),
        ),
      );

      const save = acts.PROVIDER_KEYS_SAVE({
        provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
        key: PROVIDER_KEY,
      });

      const first = yield* Effect.forkChild(save);
      yield* settled;
      const second = yield* Effect.forkChild(save);
      yield* settled;
      signedIn = "user-eve";
      yield* Deferred.succeed(answered, undefined);
      yield* Fiber.join(first);
      const heard = yield* Fiber.join(second);

      assert.deepEqual(sentAs, ["user-dana"]);
      assert.ok("failure" in heard);
    }),
);

it.effect(
  "a GitHub token passes through to the service once and is never answered back, held for the windows as its summary, each write's answer laid where it is held once the repository lists moved",
  () =>
    Effect.gen(function* () {
      // The token the windows held as each write's read of the repository lists landed, a turn after it was asked.
      const movedUnder: unknown[] = [];
      let held: () => unknown[] = () => [];

      const { acts, asked, githubToken } = yield* subject({
        repositoriesMoved: Effect.andThen(
          Effect.yieldNow,
          Effect.sync(() => void movedUnder.push(held().at(-1))),
        ),
      });

      held = githubToken;

      yield* acts.GITHUB_TOKEN_FOLLOW.hold(undefined);
      yield* settled;
      const read = githubToken().at(-1);
      const saved = yield* acts.GITHUB_TOKEN_SAVE({ token: GITHUB_TOKEN });
      const afterSave = githubToken().at(-1);
      const removed = yield* acts.GITHUB_TOKEN_REMOVE(undefined);

      assert.deepEqual(read, { "user-dana": { rows: { token: null } } });
      assert.deepEqual(saved, { token: SAVED_TOKEN });
      assert.deepEqual(afterSave, { "user-dana": { rows: { token: SAVED_TOKEN } } });
      assert.deepEqual(removed, { token: null });
      assert.deepEqual(githubToken().at(-1), { "user-dana": { rows: { token: null } } });
      assert.ok(!JSON.stringify([githubToken(), saved, removed]).includes(GITHUB_TOKEN));
      assert.deepEqual(asked, ["token", "save-token:the token", "remove-token"]);
      assert.deepEqual(movedUnder, [read, afterSave], "each write's lists move before its token");
    }),
);

/** The account's kept held reads in memory, as the local database keeps them, each read's JSON by its name and then its key; one store outlives the subjects a test builds on it, as the disk outlives a launch. */
function heldInMemory(): HeldKeptStore & {
  readonly json: (read: string, key: string) => string | undefined;
} {
  const reads = new Map<string, Map<string, string>>();

  return {
    loaded: ({ read, key }) => Effect.sync(() => reads.get(read)?.get(key)),
    kept: ({ read, key }, json) =>
      Effect.sync(() => {
        const keys = reads.get(read) ?? new Map<string, string>();
        keys.set(key, json);
        reads.set(read, keys);
      }),
    forgotten: ({ read, key }) => Effect.sync(() => void reads.get(read)?.delete(key)),
    json: (read, key) => reads.get(read)?.get(key),
  };
}

it.effect(
  "the provider keys and the GitHub token are kept across a launch only behind Instant surfaces, and only as their summaries, never the key or the token",
  () =>
    Effect.gen(function* () {
      const held = heldInMemory();

      const launch = (instant: boolean) =>
        Effect.scoped(
          Effect.gen(function* () {
            const at = yield* subject({ held, instant });
            yield* at.acts.PROVIDER_KEYS_FOLLOW.hold(undefined);
            yield* at.acts.GITHUB_TOKEN_FOLLOW.hold(undefined);
            yield* settled;
            yield* at.acts.PROVIDER_KEYS_SAVE({
              provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
              key: PROVIDER_KEY,
            });
            yield* at.acts.GITHUB_TOKEN_SAVE({ token: GITHUB_TOKEN });
            yield* settled;

            return at;
          }),
        );

      yield* launch(false);
      assert.equal(held.json("providerKeys", "user-dana"), undefined, "nothing kept while off");
      assert.equal(held.json("githubToken", "user-dana"), undefined);

      yield* launch(true);
      const kept = [held.json("providerKeys", "user-dana"), held.json("githubToken", "user-dana")];
      assert.deepEqual(JSON.parse(kept[0] ?? "null"), { keys: [KEPT] });
      assert.deepEqual(JSON.parse(kept[1] ?? "null"), { token: SAVED_TOKEN });
      assert.ok(!JSON.stringify(kept).includes(PROVIDER_KEY), "no key on the disk");
      assert.ok(!JSON.stringify(kept).includes(GITHUB_TOKEN), "no token on the disk");
    }),
);

it.effect(
  "a command write waiting its turn as the account changes is never sent for the account signed in after",
  () =>
    Effect.gen(function* () {
      let signedIn = "user-dana";
      const { acts, asked, holdCommandAdds } = yield* subject({ accountId: () => signedIn });
      const firstAnswered = yield* Deferred.make<void>();
      holdCommandAdds(Deferred.await(firstAnswered));

      const first = yield* Effect.forkChild(acts.ALLOWED_COMMANDS_WRITE({ add: ["pnpm", "test"] }));
      yield* settled;

      const second = yield* Effect.forkChild(
        acts.ALLOWED_COMMANDS_WRITE({ add: ["pnpm", "lint"] }),
      );

      yield* settled;
      signedIn = "user-eli";
      yield* Deferred.succeed(firstAnswered, undefined);

      yield* Fiber.join(first);
      const queued = yield* Fiber.join(second);
      assert.deepEqual(queued, { failure: AGENT_CALL_FAILURE.UNANSWERED });
      assert.deepEqual(
        asked.filter((each) => each.startsWith("add-command")),
        ["add-command:pnpm test"],
      );
    }),
);

it.effect(
  "a command write answered after the account changes is answered to the window but never laid on the list of the account signed in after",
  () =>
    Effect.gen(function* () {
      let signedIn = "user-dana";

      const { acts, open, holdCommandAdds, allowedCommands } = yield* subject({
        accountId: () => signedIn,
      });

      const answered = yield* Deferred.make<void>();
      holdCommandAdds(Deferred.await(answered));
      yield* acts.ALLOWED_COMMANDS_FOLLOW.hold(undefined);
      yield* settled;

      const adding = yield* Effect.forkChild(
        acts.ALLOWED_COMMANDS_WRITE({ add: ["pnpm", "test"] }),
      );

      yield* settled;
      signedIn = "user-eli";
      yield* open;
      yield* settled;
      yield* Deferred.succeed(answered, undefined);
      const answer = yield* Fiber.join(adding);
      yield* settled;

      assert.ok("commands" in answer && answer.commands.length === 1);
      const told = allowedCommands().at(-1);
      assert.ok(isRecord(told));
      assert.deepEqual(told["user-eli"], { rows: { commands: [] } });
    }),
);
