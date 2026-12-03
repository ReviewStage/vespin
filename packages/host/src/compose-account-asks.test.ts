import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import {
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_REJECTION,
  PROVIDER_KEY_STATUS,
} from "@repo/features/provider-key-wire";
import { isRecord } from "@repo/wire";
import { Deferred, Effect, Fiber } from "effect";
import { afterEach, vi } from "vitest";

import {
  GITHUB_TOKEN,
  KEPT,
  NOW,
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
  "under Instant surfaces a key saved is drawn at once by its hint alone, and one the provider refused is taken back, the key in nothing told or answered",
  () =>
    Effect.gen(function* () {
      const { acts, client, providerKeys } = yield* subject({ instant: true });
      const refused = { keys: [KEPT], rejected: PROVIDER_KEY_REJECTION.INVALID };
      const answered = yield* Deferred.make<void>();

      vi.spyOn(client, "saveProviderKey").mockReturnValue(
        Effect.as(Deferred.await(answered), refused),
      );

      yield* acts.PROVIDER_KEYS_FOLLOW.hold(undefined);
      yield* settled;

      const saving = yield* Effect.forkChild(
        acts.PROVIDER_KEYS_SAVE({ provider: PROVIDER_KEY_PROVIDER.ANTHROPIC, key: PROVIDER_KEY }),
      );

      yield* settled;
      const drawn = providerKeys().at(-1);
      yield* Deferred.succeed(answered, undefined);
      const heard = yield* Fiber.join(saving);
      yield* settled;

      assert.deepEqual(
        drawn,
        {
          "user-dana": {
            rows: {
              keys: [
                KEPT,
                {
                  provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
                  hint: "sk-ant-…wxyz",
                  addedAt: NOW,
                  status: PROVIDER_KEY_STATUS.UNVERIFIED,
                  statusAt: NOW,
                  sending: true,
                  id: "made-1",
                  position: 0,
                },
              ],
            },
          },
        },
        "the key added is drawn unchecked and sending by its hint before the service answers",
      );
      assert.deepEqual(heard, refused);
      assert.deepEqual(providerKeys().at(-1), { "user-dana": { rows: { keys: [KEPT] } } });
      assert.ok(!JSON.stringify([providerKeys(), heard]).includes(PROVIDER_KEY));
    }),
);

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
