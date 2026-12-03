import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { GITHUB_TOKEN_REJECTION } from "@repo/features/github-token-wire";
import { MEMORY_SAVED } from "@repo/features/memory-wire";
import { PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import { isRecord } from "@repo/wire";
import { Deferred, Effect, Fiber } from "effect";
import { afterEach, vi } from "vitest";
import { WORKSPACE_OWN_MEMORIES } from "./app-state.js";

import {
  GITHUB_TOKEN,
  heldInMemory,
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

it.effect(
  "under Instant surfaces in its workspace a new memory draws at once on that workspace's read alone, unchangeable until it stands as the memory the service kept, and goes where the service refuses it",
  () =>
    Effect.gen(function* () {
      const kept = "5d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6";
      const instantIn = "3f8a2c1d-6e4b-4a7c-9d0e-1b2c3d4e5f60";
      const off = "9e7d6c5b-4a3f-4e2d-8c1b-0a9f8e7d6c5b";

      const { acts, live, memories, answerSaves } = yield* subject({
        instantIn: (workspaceId) => workspaceId === instantIn,
      });

      const shown = (workspaceId: string) => {
        const told = memories().at(-1);
        assert.ok(isRecord(told));
        const held = told[workspaceId];
        assert.ok(isRecord(held));
        const own = held[WORKSPACE_OWN_MEMORIES];
        assert.ok(isRecord(own) && Array.isArray(own.rows));

        return own.rows.map((memory) => {
          assert.ok(isRecord(memory));

          return [memory.id, memory.text, memory.forgettable];
        });
      };

      live.memories.set({ memories: [] });
      yield* acts.MEMORIES_FOLLOW.hold({ workspaceId: instantIn });
      yield* acts.MEMORIES_FOLLOW.hold({ workspaceId: off });
      yield* settled;

      const answered = yield* Deferred.make<void>();

      answerSaves(
        {
          outcome: MEMORY_SAVED.KEPT,
          memory: {
            id: kept,
            text: "Run pnpm before a push.",
            keptBy: { userId: "user-dana", name: "Dana" },
            forgettable: true,
            createdAt: NOW,
            updatedAt: NOW,
            source: null,
            recalls30d: 0,
            lastRecalledAt: null,
          },
        },
        Deferred.await(answered),
      );

      const saving = yield* Effect.forkChild(
        acts.MEMORIES_SAVE({ workspaceId: instantIn, text: "Run pnpm before a push." }),
      );

      const waiting = yield* Effect.forkChild(
        acts.MEMORIES_SAVE({ workspaceId: off, text: "Run pnpm before a push." }),
      );

      yield* settled;
      const drawn = shown(instantIn);
      const offDrawn = shown(off);
      yield* Deferred.succeed(answered, undefined);
      yield* Fiber.join(saving);
      yield* Fiber.join(waiting);
      yield* settled;
      const taken = shown(instantIn);

      answerSaves({ failure: AGENT_CALL_FAILURE.UNANSWERED });
      yield* acts.MEMORIES_SAVE({ workspaceId: instantIn, text: "Never push on a Friday." });
      yield* settled;

      assert.deepEqual(
        drawn,
        [["made-1", "Run pnpm before a push.", false]],
        "drawn at once, but with no Edit or Delete on a key the service never knew",
      );
      assert.deepEqual(offDrawn, [], "a workspace with Instant surfaces off waits on the service");
      assert.deepEqual(taken, [[kept, "Run pnpm before a push.", true]]);
      assert.deepEqual(
        shown(instantIn),
        [[kept, "Run pnpm before a push.", true]],
        "a refusal goes",
      );
    }),
);

it.effect(
  "under Instant surfaces a GitHub token save is drawn by its hint the moment it is asked, and taken back where GitHub rejects it, the token itself never drawn",
  () =>
    Effect.gen(function* () {
      const { acts, client, githubToken } = yield* subject({ instant: true });
      const answered = yield* Deferred.make<void>();

      vi.spyOn(client, "saveGitHubToken").mockImplementation(() =>
        Effect.as(Deferred.await(answered), {
          token: null,
          rejected: GITHUB_TOKEN_REJECTION.NO_REPO_SCOPE,
        }),
      );

      yield* acts.GITHUB_TOKEN_FOLLOW.hold(undefined);
      yield* settled;
      const saving = yield* Effect.forkChild(acts.GITHUB_TOKEN_SAVE({ token: GITHUB_TOKEN }));
      yield* settled;
      const drawn = githubToken().at(-1);
      yield* Deferred.succeed(answered, undefined);
      const heard = yield* Fiber.join(saving);
      yield* settled;

      assert.ok(isRecord(drawn));
      const drawnRead = drawn["user-dana"];
      assert.ok(isRecord(drawnRead) && isRecord(drawnRead.rows) && isRecord(drawnRead.rows.token));
      const { hint, login, sending } = drawnRead.rows.token;
      assert.deepEqual({ hint, login, sending }, { hint: "…wxyz", login: "", sending: true });
      assert.deepEqual(heard, { token: null, rejected: GITHUB_TOKEN_REJECTION.NO_REPO_SCOPE });
      assert.deepEqual(githubToken().at(-1), { "user-dana": { rows: { token: null } } });
      assert.ok(!JSON.stringify(githubToken()).includes(GITHUB_TOKEN), "never the token");
    }),
);
