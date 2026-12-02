import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import { isRecord } from "@repo/wire";
import { Deferred, Effect, Fiber } from "effect";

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
