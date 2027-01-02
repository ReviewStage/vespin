import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { CALL_FAULT } from "@repo/features";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { FAILURE_FACT } from "@repo/features/failure-facts";
import { GITHUB_TOKEN_REJECTION } from "@repo/features/github-token-wire";
import { LATER_SUBJECT, type LaterRow } from "@repo/features/later-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { MACHINE_ASK_DECISION } from "@repo/features/machine-ask-wire";
import { MEMORY_SAVED } from "@repo/features/memory-wire";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { PROVIDER_KEY_KIND, PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import { SENT_PLACE, type SentRow } from "@repo/features/sent-wire";
import { VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
import { entityPool, ephemeral, NOT_KEPT } from "@repo/sync";
import { isRecord, isWireArray, type UnparsedWireValue } from "@repo/wire";
import { Deferred, Effect, Fiber } from "effect";
import { afterEach, expect, vi } from "vitest";
import { WORKSPACE_OWN_MEMORIES } from "./app-state.js";
import { MESSAGE, pooled } from "./messages-pool.js";
import { AGENT } from "./task-list-collections.js";
import {
  GITHUB_TOKEN,
  heldInMemory,
  KEPT,
  KEYS_WORKSPACE,
  NOW,
  PAGE,
  PROVIDER_KEY,
  SAVED_TOKEN,
  settled,
  subject,
} from "./testing/agents-subject.js";
import { messageRow } from "./testing/message-row.js";
import { agentListRow } from "./testing/task-list-rows.js";

it.effect(
  "a provider key passes through to the service once and is answered back, and held for the windows, as its hint alone, each write's answer laid where the keys are held",
  () =>
    Effect.gen(function* () {
      const { acts, asked, providerKeys } = yield* subject();

      yield* acts.PROVIDER_KEYS_FOLLOW.hold({ workspaceId: KEYS_WORKSPACE });
      yield* settled;
      const read = providerKeys().at(-1);

      const saved = yield* acts.PROVIDER_KEYS_SAVE({
        provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
        key: PROVIDER_KEY,
        workspaceId: KEYS_WORKSPACE,
      });

      const removed = yield* acts.PROVIDER_KEYS_REMOVE({
        provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
        workspaceId: KEYS_WORKSPACE,
      });

      assert.deepEqual(read, { "user-dana": { [KEYS_WORKSPACE]: { rows: { keys: [KEPT] } } } });
      assert.deepEqual(saved, { keys: [KEPT] });
      assert.deepEqual(removed, { keys: [] });

      assert.deepEqual(providerKeys().at(-1), {
        "user-dana": { [KEYS_WORKSPACE]: { rows: { keys: [] } } },
      });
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

type FollowedActs = Effect.Success<ReturnType<typeof subject>>["acts"];

const keysFollowed = (acts: FollowedActs, workspaceId: string) =>
  Effect.andThen(acts.PROVIDER_KEYS_FOLLOW.hold({ workspaceId }), settled);

const modelsFollowed = (acts: FollowedActs, workspaceId: string) =>
  Effect.andThen(acts.AGENTS_MODELS_FOLLOW.hold({ workspaceId }), settled);

function heldRows(read: UnparsedWireValue | undefined, workspaceId: string) {
  const ofUser = isRecord(read) ? read["user-dana"] : undefined;
  const held = isRecord(ofUser) ? ofUser[workspaceId] : undefined;

  return isRecord(held) ? held.rows : undefined;
}

const OFFLINE = {
  failure: AGENT_CALL_FAILURE.UNANSWERED,
  cause: { _tag: FAILURE_FACT.HOSTED_UNANSWERED, fault: CALL_FAULT.NETWORK },
} as const;

const ANTHROPIC = PROVIDER_KEY_PROVIDER.ANTHROPIC;

it.effect("the keys follow reads each workspace once it is followed, and holds them apart", () =>
  Effect.gen(function* () {
    const { acts, client, providerKeys } = yield* subject();
    const readFor: (string | undefined)[] = [];

    vi.spyOn(client, "readProviderKeys").mockImplementation((workspaceId) =>
      Effect.sync(() => {
        readFor.push(workspaceId);

        return { keys: workspaceId === "workspace-b" ? [] : [KEPT] };
      }),
    );

    yield* keysFollowed(acts, "workspace-a");
    yield* keysFollowed(acts, "workspace-b");
    yield* keysFollowed(acts, "workspace-a");

    expect(readFor).toEqual(["workspace-a", "workspace-b"]);

    expect(providerKeys().at(-1)).toEqual({
      "user-dana": {
        "workspace-a": { rows: { keys: [KEPT] } },
        "workspace-b": { rows: { keys: [] } },
      },
    });
  }),
);

it.effect(
  "a key write goes to the workspace it was asked in, though another is shown before it is sent",
  () =>
    Effect.gen(function* () {
      const { acts, client } = yield* subject();
      const saving = yield* Deferred.make<void>();
      const removedIn: string[] = [];

      vi.spyOn(client, "saveProviderKey").mockImplementation(() =>
        Effect.as(Deferred.await(saving), { keys: [KEPT] }),
      );

      vi.spyOn(client, "removeProviderKey").mockImplementation((removal) =>
        Effect.sync(() => {
          removedIn.push(removal.workspaceId);

          return { keys: [] };
        }),
      );

      yield* keysFollowed(acts, "workspace-a");

      const save = yield* Effect.forkChild(
        acts.PROVIDER_KEYS_SAVE({
          provider: ANTHROPIC,
          key: PROVIDER_KEY,
          workspaceId: "workspace-a",
        }),
      );

      yield* settled;

      const removal = yield* Effect.forkChild(
        acts.PROVIDER_KEYS_REMOVE({ provider: ANTHROPIC, workspaceId: "workspace-a" }),
      );

      yield* settled;
      yield* keysFollowed(acts, "workspace-b");
      yield* Deferred.succeed(saving, undefined);
      yield* Fiber.join(save);
      yield* Fiber.join(removal);

      expect(removedIn).toEqual(["workspace-a"]);
    }),
);

it.effect(
  "switching A to B and back while B's read is out never lays B's keys under A, and A's shows at once",
  () =>
    Effect.gen(function* () {
      const { acts, client, providerKeys } = yield* subject();
      const bAnswers = yield* Deferred.make<void>();

      vi.spyOn(client, "readProviderKeys").mockImplementation((workspaceId) =>
        Effect.gen(function* () {
          if (workspaceId === "workspace-b") yield* Deferred.await(bAnswers);

          return { keys: workspaceId === "workspace-b" ? [] : [KEPT] };
        }),
      );

      yield* keysFollowed(acts, "workspace-a");
      yield* keysFollowed(acts, "workspace-b");
      const whileB = heldRows(providerKeys().at(-1), "workspace-b");
      yield* keysFollowed(acts, "workspace-a");
      const backInA = heldRows(providerKeys().at(-1), "workspace-a");
      yield* Deferred.succeed(bAnswers, undefined);
      yield* settled;

      expect(whileB).toBeUndefined();
      expect(backInA).toEqual({ keys: [KEPT] });

      expect(providerKeys().map((read) => heldRows(read, "workspace-a"))).not.toContainEqual({
        keys: [],
      });

      expect(heldRows(providerKeys().at(-1), "workspace-b")).toEqual({ keys: [] });
    }),
);

it.effect("a pause turns the one key it names at once, and back where the service refuses it", () =>
  Effect.gen(function* () {
    const { acts, client, providerKeys } = yield* subject();
    const refusing = yield* Deferred.make<void>();

    const kept = [
      { ...KEPT, id: "first" },
      { ...KEPT, id: "second" },
    ];

    vi.spyOn(client, "readProviderKeys").mockImplementation(() => Effect.succeed({ keys: kept }));

    vi.spyOn(client, "setProviderKeyForAgents").mockImplementation(() =>
      Effect.as(Deferred.await(refusing), { failure: AGENT_CALL_FAILURE.UNANSWERED }),
    );

    yield* keysFollowed(acts, "workspace-a");

    const pause = yield* Effect.forkChild(
      acts.PROVIDER_KEY_FOR_AGENTS({
        provider: ANTHROPIC,
        kind: PROVIDER_KEY_KIND.API_KEY,
        subscriptionId: "second",
        forAgents: false,
        workspaceId: "workspace-a",
      }),
    );

    yield* settled;
    const whilePausing = providerKeys().at(-1);
    yield* Deferred.succeed(refusing, undefined);
    yield* Fiber.join(pause);

    expect(heldRows(whilePausing, "workspace-a")).toEqual({
      keys: [kept[0], { ...kept[1], forAgents: false }],
    });
    expect(heldRows(providerKeys().at(-1), "workspace-a")).toEqual({ keys: kept });
  }),
);

it.effect(
  "two providers' keys paused at once both stay paused, however late the first answers",
  () =>
    Effect.gen(function* () {
      const { acts, client, providerKeys } = yield* subject();
      const firstAnswers = yield* Deferred.make<void>();

      let kept = [
        { ...KEPT, id: "claude" },
        { ...KEPT, id: "codex", provider: PROVIDER_KEY_PROVIDER.OPENAI },
      ];

      vi.spyOn(client, "readProviderKeys").mockImplementation(() => Effect.succeed({ keys: kept }));

      vi.spyOn(client, "setProviderKeyForAgents").mockImplementation((turn) =>
        Effect.gen(function* () {
          kept = kept.map((key) =>
            key.id === turn.subscriptionId ? { ...key, forAgents: turn.forAgents } : key,
          );
          const answer = { keys: kept };

          if (turn.subscriptionId === "claude") yield* Deferred.await(firstAnswers);

          return answer;
        }),
      );

      yield* keysFollowed(acts, "workspace-a");

      const pause = (
        provider: typeof ANTHROPIC | typeof PROVIDER_KEY_PROVIDER.OPENAI,
        id: string,
      ) =>
        Effect.forkChild(
          acts.PROVIDER_KEY_FOR_AGENTS({
            provider,
            kind: PROVIDER_KEY_KIND.API_KEY,
            subscriptionId: id,
            forAgents: false,
            workspaceId: "workspace-a",
          }),
        );

      const first = yield* pause(ANTHROPIC, "claude");
      yield* settled;
      const second = yield* pause(PROVIDER_KEY_PROVIDER.OPENAI, "codex");
      yield* settled;
      const bothOut = providerKeys().at(-1);
      yield* Deferred.succeed(firstAnswers, undefined);
      yield* Fiber.join(first);
      yield* Fiber.join(second);

      const paused = {
        keys: [
          { id: "claude", forAgents: false },
          { id: "codex", forAgents: false },
        ],
      };

      expect(heldRows(bothOut, "workspace-a")).toMatchObject(paused);
      expect(heldRows(providerKeys().at(-1), "workspace-a")).toMatchObject(paused);
    }),
);

it.effect("a removal still out in one workspace leaves another workspace's keys as they are", () =>
  Effect.gen(function* () {
    const { acts, client, providerKeys } = yield* subject();
    const removing = yield* Deferred.make<void>();

    vi.spyOn(client, "readProviderKeys").mockImplementation(() => Effect.succeed({ keys: [KEPT] }));

    vi.spyOn(client, "removeProviderKey").mockImplementation(() =>
      Effect.as(Deferred.await(removing), { keys: [] }),
    );

    yield* keysFollowed(acts, "workspace-a");
    yield* keysFollowed(acts, "workspace-b");

    const removal = yield* Effect.forkChild(
      acts.PROVIDER_KEYS_REMOVE({ provider: ANTHROPIC, workspaceId: "workspace-a" }),
    );

    yield* settled;
    const whileRemoving = providerKeys().at(-1);
    yield* Deferred.succeed(removing, undefined);
    yield* Fiber.join(removal);

    expect(heldRows(whileRemoving, "workspace-a")).toEqual({ keys: [] });
    expect(heldRows(whileRemoving, "workspace-b")).toEqual({ keys: [KEPT] });
    expect(heldRows(providerKeys().at(-1), "workspace-b")).toEqual({ keys: [KEPT] });
  }),
);

it.effect(
  "an offline launch shows the keys kept for the told workspace from the last launch, never another workspace's",
  () =>
    Effect.gen(function* () {
      const held = heldInMemory();

      yield* Effect.scoped(
        Effect.gen(function* () {
          const first = yield* subject({ held });

          vi.spyOn(first.client, "readProviderKeys").mockImplementation((workspaceId) =>
            Effect.succeed({ keys: workspaceId === "workspace-a" ? [KEPT] : [] }),
          );

          yield* keysFollowed(first.acts, "workspace-a");
          yield* keysFollowed(first.acts, "workspace-b");
        }),
      );

      const launch = (workspaceId: string) =>
        Effect.scoped(
          Effect.gen(function* () {
            const next = yield* subject({ held });

            vi.spyOn(next.client, "readProviderKeys").mockImplementation(() =>
              Effect.succeed(OFFLINE),
            );

            yield* keysFollowed(next.acts, workspaceId);

            return heldRows(next.providerKeys().at(-1), workspaceId);
          }),
        );

      expect(yield* launch("workspace-a")).toEqual({ keys: [KEPT] });
      expect(yield* launch("workspace-b")).toEqual({ keys: [] });
      expect(held.json("providerKeysByWorkspace", "user-dana")).not.toContain(PROVIDER_KEY);
    }),
);

it.effect(
  "a failed read in one workspace shows that read as failed and leaves the others' keys",
  () =>
    Effect.gen(function* () {
      const { acts, client, providerKeys } = yield* subject();

      vi.spyOn(client, "readProviderKeys").mockImplementation((workspaceId) =>
        Effect.succeed(workspaceId === "workspace-b" ? OFFLINE : { keys: [KEPT] }),
      );

      yield* keysFollowed(acts, "workspace-a");
      yield* keysFollowed(acts, "workspace-b");

      expect(providerKeys().at(-1)).toEqual({
        "user-dana": {
          "workspace-a": { rows: { keys: [KEPT] } },
          "workspace-b": { failed: true, cause: OFFLINE.cause },
        },
      });
    }),
);

it.effect(
  "a copy that finishes after an account switch never returns the previous account's connections",
  () =>
    Effect.gen(function* () {
      let signedIn = "user-dana";

      const { acts, client, providerKeys, answerKeys } = yield* subject({
        accountId: () => signedIn,
      });

      answerKeys([], []);
      const started = yield* Deferred.make<void>();
      const release = yield* Deferred.make<void>();

      vi.spyOn(client, "copyProviderKeys").mockReturnValue(
        Effect.gen(function* () {
          yield* Deferred.succeed(started, undefined);
          yield* Deferred.await(release);

          return { keys: [KEPT] };
        }),
      );

      const pending = yield* Effect.forkChild(
        acts.PROVIDER_KEYS_SAVE({
          sourceWorkspaceId: "workspace-source",
          providers: [ANTHROPIC],
          workspaceId: KEYS_WORKSPACE,
        }),
      );

      yield* Deferred.await(started);
      signedIn = "user-eve";
      yield* acts.PROVIDER_KEYS_FOLLOW.hold({ workspaceId: KEYS_WORKSPACE });
      yield* settled;
      yield* Deferred.succeed(release, undefined);
      const reply = yield* Fiber.join(pending);
      expect(reply).toMatchObject({ failure: AGENT_CALL_FAILURE.UNANSWERED });
      expect(providerKeys().at(-1)).toEqual({
        "user-eve": { [KEYS_WORKSPACE]: { rows: { keys: [] } } },
      });
    }),
);

it.effect("a replaced key keeps its name while its save is out", () =>
  Effect.gen(function* () {
    const { acts, client, providerKeys } = yield* subject();
    const named = { ...KEPT, id: "research", label: "Research key" };
    vi.spyOn(client, "readProviderKeys").mockImplementation(() =>
      Effect.succeed({ keys: [named] }),
    );
    vi.spyOn(client, "saveProviderKey").mockImplementation(() => Effect.never);

    yield* acts.PROVIDER_KEYS_FOLLOW.hold({ workspaceId: KEYS_WORKSPACE });
    yield* settled;
    yield* Effect.forkChild(
      acts.PROVIDER_KEYS_SAVE({
        provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
        key: PROVIDER_KEY,
        subscriptionId: named.id,
        workspaceId: KEYS_WORKSPACE,
      }),
    );
    yield* settled;

    expect(providerKeys().at(-1)).toMatchObject({
      "user-dana": {
        [KEYS_WORKSPACE]: { rows: { keys: [{ label: "Research key", sending: true }] } },
      },
    });
  }),
);

it.effect("a key save waiting its turn is never sent once another account has signed in", () =>
  Effect.gen(function* () {
    let signedIn = "user-dana";
    const { acts, client } = yield* subject({ accountId: () => signedIn });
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
      workspaceId: KEYS_WORKSPACE,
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
  "a GitHub token passes through to the service once and is never answered back, held for the windows as its summary",
  () =>
    Effect.gen(function* () {
      const { acts, asked, githubToken } = yield* subject();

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
    }),
);

it.effect(
  "the provider keys and the GitHub token are kept across a launch only as their summaries, never the key or the token",
  () =>
    Effect.gen(function* () {
      const held = heldInMemory();

      const launch = () =>
        Effect.scoped(
          Effect.gen(function* () {
            const at = yield* subject({ held });
            yield* keysFollowed(at.acts, "workspace-a");
            yield* at.acts.GITHUB_TOKEN_FOLLOW.hold(undefined);
            yield* settled;
            yield* at.acts.PROVIDER_KEYS_SAVE({
              provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
              key: PROVIDER_KEY,
              workspaceId: "workspace-a",
            });
            yield* at.acts.GITHUB_TOKEN_SAVE({ token: GITHUB_TOKEN });
            yield* settled;

            return at;
          }),
        );

      yield* launch();

      const kept = [
        held.json("providerKeysByWorkspace", "user-dana"),
        held.json("githubToken", "user-dana"),
      ];

      expect(JSON.parse(kept[0] ?? "null")).toEqual({ "workspace-a": { keys: [KEPT] } });
      expect(JSON.parse(kept[1] ?? "null")).toEqual({ token: SAVED_TOKEN });
      expect(JSON.stringify(kept)).not.toContain(PROVIDER_KEY);
      expect(JSON.stringify(kept)).not.toContain(GITHUB_TOKEN);
    }),
);

it.effect(
  "a new memory draws at once on its workspace's read alone, unchangeable until it stands as the memory the service kept, and goes where the service refuses it",
  () =>
    Effect.gen(function* () {
      const kept = "5d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6";
      const saved = "3f8a2c1d-6e4b-4a7c-9d0e-1b2c3d4e5f60";
      const other = "9e7d6c5b-4a3f-4e2d-8c1b-0a9f8e7d6c5b";
      const { acts, live, memories, answerSaves } = yield* subject();

      const shown = (workspaceId: string) => {
        const told = memories().at(-1);
        assert.ok(isRecord(told));
        const held = told[workspaceId];
        assert.ok(isRecord(held));
        const own = held[WORKSPACE_OWN_MEMORIES];
        assert.ok(isRecord(own) && isWireArray(own.rows));

        return own.rows.map((memory) => {
          assert.ok(isRecord(memory));

          return [memory.id, memory.text, memory.forgettable];
        });
      };

      live.memories.set({ memories: [] });
      yield* acts.MEMORIES_FOLLOW.hold({ workspaceId: saved });
      yield* acts.MEMORIES_FOLLOW.hold({ workspaceId: other });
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
        acts.MEMORIES_SAVE({ workspaceId: saved, text: "Run pnpm before a push." }),
      );

      yield* settled;
      const drawn = shown(saved);
      const otherDrawn = shown(other);
      yield* Deferred.succeed(answered, undefined);
      yield* Fiber.join(saving);
      yield* settled;
      const taken = shown(saved);

      answerSaves({ failure: AGENT_CALL_FAILURE.UNANSWERED });
      yield* acts.MEMORIES_SAVE({ workspaceId: saved, text: "Never push on a Friday." });
      yield* settled;

      assert.deepEqual(
        drawn,
        [["made-1", "Run pnpm before a push.", false]],
        "drawn at once, but with no Edit or Delete on a key the service never knew",
      );
      assert.deepEqual(otherDrawn, [], "another workspace's read draws none of it");
      assert.deepEqual(taken, [[kept, "Run pnpm before a push.", true]]);
      assert.deepEqual(shown(saved), [[kept, "Run pnpm before a push.", true]], "a refusal goes");
    }),
);

it.effect(
  "a pin draws on the memory at once and stands once the service keeps it, and an unpin the service refuses goes back to pinned",
  () =>
    Effect.gen(function* () {
      const id = "6a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
      const workspaceId = "3f8a2c1d-6e4b-4a7c-9d0e-1b2c3d4e5f60";
      const text = "Release dates are written in Eastern time.";
      const { acts, live, memories, answerSaves } = yield* subject();

      const pinned = () => {
        const told = memories().at(-1);
        const rows = isRecord(told) ? told[workspaceId] : undefined;
        const own = isRecord(rows) ? rows[WORKSPACE_OWN_MEMORIES] : undefined;

        return isRecord(own) && isWireArray(own.rows)
          ? own.rows.map((memory) => (isRecord(memory) ? memory.pinned : undefined))
          : undefined;
      };

      live.memories.set({
        memories: [
          {
            id,
            text,
            keeperId: "user-dana",
            keeperName: "Dana",
            forgettable: true,
            createdAt: NOW,
            updatedAt: NOW,
            sourceAgentId: null,
            sourceMessageId: null,
            sourceTaskId: null,
            sourceTaskName: null,
            recalls30d: 0,
            lastRecalledAt: null,
          },
        ],
      });
      yield* acts.MEMORIES_FOLLOW.hold({ workspaceId });
      yield* settled;
      const before = pinned();

      const answered = yield* Deferred.make<void>();

      answerSaves(
        {
          outcome: MEMORY_SAVED.ALREADY_KEPT,
          memory: {
            id,
            text,
            keptBy: { userId: "user-dana", name: "Dana" },
            forgettable: true,
            createdAt: NOW,
            updatedAt: NOW,
            source: null,
            recalls30d: 0,
            lastRecalledAt: null,
            pinned: true,
          },
        },
        Deferred.await(answered),
      );

      const pinning = yield* Effect.forkChild(
        acts.MEMORIES_SAVE({ workspaceId, text, replaces: id, pinned: true }),
      );

      yield* settled;
      const drawn = pinned();
      yield* Deferred.succeed(answered, undefined);
      yield* Fiber.join(pinning);
      yield* settled;
      const kept = pinned();

      answerSaves({ failure: AGENT_CALL_FAILURE.UNANSWERED });
      yield* acts.MEMORIES_SAVE({ workspaceId, text, replaces: id, pinned: false });
      yield* settled;

      expect({ before, drawn, kept, refused: pinned() }).toEqual({
        before: [false],
        drawn: [true],
        kept: [true],
        refused: [true],
      });
    }),
);

it.effect(
  "a GitHub token save is drawn by its hint the moment it is asked, and taken back where GitHub rejects it, the token itself never drawn",
  () =>
    Effect.gen(function* () {
      const { acts, client, githubToken } = yield* subject();
      const answered = yield* Deferred.make<void>();

      vi.spyOn(client, "saveGitHubToken").mockImplementation(() =>
        Effect.as(Deferred.await(answered), {
          token: null,
          rejected: GITHUB_TOKEN_REJECTION.NO_REPO_SCOPE,
        }),
      );

      yield* acts.GITHUB_TOKEN_FOLLOW.hold(undefined);
      yield* settled;
      const live = acts.GITHUB_TOKEN_FOLLOW.live?.(undefined);
      assert.ok(live);
      const streamed: unknown[] = [];
      live.subscribe(() => streamed.push(live.read));
      const saving = yield* Effect.forkChild(acts.GITHUB_TOKEN_SAVE({ token: GITHUB_TOKEN }));
      yield* settled;
      const drawn = githubToken().at(-1);
      const drawnLive = live.read;
      yield* Deferred.succeed(answered, undefined);
      const heard = yield* Fiber.join(saving);
      yield* settled;

      assert.ok(isRecord(drawn));
      const drawnRead = drawn["user-dana"];
      assert.ok(isRecord(drawnRead) && isRecord(drawnRead.rows) && isRecord(drawnRead.rows.token));
      assert.deepEqual(drawnLive, drawnRead);
      assert.deepEqual(streamed[0], drawnRead);
      assert.deepEqual(live.read, { rows: { token: null } });
      const { hint, login, sending } = drawnRead.rows.token;
      assert.deepEqual({ hint, login, sending }, { hint: "…wxyz", login: "", sending: true });
      assert.deepEqual(heard, { token: null, rejected: GITHUB_TOKEN_REJECTION.NO_REPO_SCOPE });
      assert.deepEqual(githubToken().at(-1), { "user-dana": { rows: { token: null } } });
      assert.ok(!JSON.stringify(githubToken()).includes(GITHUB_TOKEN), "never the token");
    }),
);

it.effect(
  "a GitHub token save answered after another account signed in leaves that account's token as it is, and its stream never reads the first account's",
  () =>
    Effect.gen(function* () {
      let signedIn = "user-dana";

      const { acts, client, githubToken } = yield* subject({ accountId: () => signedIn });

      const started = yield* Deferred.make<void>();
      const release = yield* Deferred.make<void>();

      vi.spyOn(client, "saveGitHubToken").mockReturnValue(
        Effect.gen(function* () {
          yield* Deferred.succeed(started, undefined);
          yield* Deferred.await(release);

          return { token: SAVED_TOKEN };
        }),
      );

      vi.spyOn(client, "readGitHubToken").mockImplementation(() =>
        Effect.sync(() => ({ token: signedIn === "user-dana" ? SAVED_TOKEN : null })),
      );

      const live = () => acts.GITHUB_TOKEN_FOLLOW.live?.(undefined);
      yield* Effect.scoped(
        Effect.andThen(acts.GITHUB_TOKEN_FOLLOW.hold(undefined), Effect.andThen(settled, settled)),
      );
      expect(live()?.read).toEqual({ rows: { token: SAVED_TOKEN } });

      const pending = yield* Effect.forkChild(acts.GITHUB_TOKEN_SAVE({ token: GITHUB_TOKEN }));
      yield* Deferred.await(started);
      signedIn = "user-eve";
      const eve = live();
      assert.ok(eve);
      expect(eve.read).toBeUndefined();
      const streamed: unknown[] = [];
      eve.subscribe(() => streamed.push(eve.read));
      yield* acts.GITHUB_TOKEN_FOLLOW.hold(undefined);
      yield* settled;
      yield* Deferred.succeed(release, undefined);
      const reply = yield* Fiber.join(pending);
      yield* settled;

      expect(reply).toMatchObject({ failure: AGENT_CALL_FAILURE.UNANSWERED });
      expect(githubToken().at(-1)).toMatchObject({ "user-eve": { rows: { token: null } } });
      expect(eve.read).toEqual({ rows: { token: null } });
      expect(JSON.stringify(streamed)).not.toContain(SAVED_TOKEN.hint);
    }),
);

const LATER_ITEM: LaterRow = {
  id: "6a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
  workspaceId: "workspace-1",
  subject: {
    kind: LATER_SUBJECT.MESSAGE,
    messageId: "7b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e",
    agentId: "agent-1",
    chatId: "chat-1",
    threadRoot: null,
    itemId: null,
    taskId: null,
    title: "Release",
    authorUserId: null,
    authorName: "Release",
    preview: "Ship it?",
    sentAt: NOW,
  },
  savedAt: NOW,
  remindAt: null,
  completedAt: null,
};

it.effect(
  "a Later item put lands as the service answered it, a change draws its completion at once, and a removal takes it away at once",
  () =>
    Effect.gen(function* () {
      const { acts, client, live, later } = yield* subject();

      const shown = () => {
        const told = later().at(-1);
        assert.ok(isRecord(told));
        const held = told["user-dana"];
        assert.ok(isRecord(held) && isWireArray(held.rows));

        return held.rows.map((row) => {
          assert.ok(isRecord(row));

          return [row.id, row.completedAt];
        });
      };

      live.later.set({ items: [] });
      yield* acts.LATER_FOLLOW.hold(undefined);
      yield* settled;

      vi.spyOn(client, "putLater").mockImplementation(() =>
        Effect.succeed({ item: LATER_ITEM, txid: "1" }),
      );

      yield* acts.LATER_PUT({
        subject: { kind: LATER_SUBJECT.MESSAGE, agentId: "agent-1", chatId: "chat-1" },
        remindAt: null,
      });

      yield* settled;
      const put = shown();
      const changeAnswered = yield* Deferred.make<void>();

      vi.spyOn(client, "changeLater").mockImplementation(() =>
        Effect.as(Deferred.await(changeAnswered), { item: { ...LATER_ITEM, completedAt: NOW } }),
      );

      const changing = yield* Effect.forkChild(
        acts.LATER_CHANGE({ id: LATER_ITEM.id, completed: true }),
      );

      yield* settled;
      const completing = shown();
      yield* Deferred.succeed(changeAnswered, undefined);
      yield* Fiber.join(changing);
      const removeAnswered = yield* Deferred.make<void>();

      vi.spyOn(client, "removeLater").mockImplementation(() =>
        Effect.as(Deferred.await(removeAnswered), { id: LATER_ITEM.id }),
      );

      const removing = yield* Effect.forkChild(acts.LATER_REMOVE({ id: LATER_ITEM.id }));
      yield* settled;
      const removed = shown();
      yield* Deferred.succeed(removeAnswered, undefined);
      yield* Fiber.join(removing);

      assert.deepEqual(
        put,
        [[LATER_ITEM.id, null]],
        "the answered row lands before the follow moves",
      );
      assert.deepEqual(completing, [[LATER_ITEM.id, NOW]], "completed before the service answers");
      assert.deepEqual(removed, [], "gone before the service answers");
    }),
);

it.effect(
  "each account follow streams the signed-in account's read as it lands, never another account's, and nothing signed out",
  () =>
    Effect.gen(function* () {
      let signedIn: string | undefined = "user-dana";
      const { acts, live } = yield* subject({ accountId: () => signedIn });
      const heard = vi.fn();
      const later = acts.LATER_FOLLOW.live?.(undefined);
      const unsubscribe = later?.subscribe(heard);
      expect(later?.read).toBeUndefined();

      live.later.set({ items: [LATER_ITEM] });
      yield* acts.LATER_FOLLOW.hold(undefined);
      yield* settled;

      expect(later?.read).toMatchObject({ rows: [{ id: LATER_ITEM.id }] });
      expect(heard).toHaveBeenCalled();
      unsubscribe?.();

      const slices = () =>
        [
          acts.HOSTS_FOLLOW,
          acts.MACHINES_FOLLOW,
          acts.MACHINE_ASKS_FOLLOW,
          acts.VIEW_CHOICES_FOLLOW,
          acts.LATER_FOLLOW,
        ].map((follow) => follow.live?.(undefined)?.slice);

      expect(slices()).toEqual([
        LIVE_READ.HOSTS,
        LIVE_READ.MACHINES,
        LIVE_READ.MACHINE_ASKS,
        LIVE_READ.VIEW_CHOICES,
        LIVE_READ.LATER,
      ]);
      expect(acts.AGENTS_ORIGIN_FOLLOW.live?.({ agentId: "agent-1" })?.slice).toBe(
        LIVE_READ.AGENT_ORIGINS,
      );

      signedIn = "user-eve";
      expect(acts.LATER_FOLLOW.live?.(undefined)?.read).toBeUndefined();
      expect(later?.read).toMatchObject({ rows: [{ id: LATER_ITEM.id }] });

      signedIn = undefined;
      expect(slices()).toEqual([undefined, undefined, undefined, undefined, undefined]);
    }),
);

it.effect("a Later item put answered late never draws over a newer row the follow heard", () =>
  Effect.gen(function* () {
    const { acts, client, live, later } = yield* subject();

    live.later.set({ items: [] });
    yield* acts.LATER_FOLLOW.hold(undefined);
    yield* settled;
    const putAnswered = yield* Deferred.make<void>();

    vi.spyOn(client, "putLater").mockImplementation(() =>
      Effect.as(Deferred.await(putAnswered), { item: LATER_ITEM, txid: "1" }),
    );

    const putting = yield* Effect.forkChild(
      acts.LATER_PUT({
        subject: { kind: LATER_SUBJECT.MESSAGE, agentId: "agent-1", chatId: "chat-1" },
        remindAt: null,
      }),
    );

    yield* settled;
    live.later.set({ items: [{ ...LATER_ITEM, completedAt: NOW }] }, ["1", "2"]);
    yield* settled;
    yield* Deferred.succeed(putAnswered, undefined);
    yield* Fiber.join(putting);
    yield* settled;
    const told = later().at(-1);
    assert.ok(isRecord(told));
    const held = told["user-dana"];
    assert.ok(isRecord(held) && isWireArray(held.rows));

    assert.deepEqual(
      held.rows.map((row) => (isRecord(row) ? [row.id, row.completedAt] : row)),
      [[LATER_ITEM.id, NOW]],
    );
  }),
);

it.effect("the model list is read in each workspace followed and held apart per workspace", () =>
  Effect.gen(function* () {
    const { acts, client, models } = yield* subject();
    const readFor: (string | undefined)[] = [];

    vi.spyOn(client, "models").mockImplementation((workspaceId) =>
      Effect.sync(() => {
        readFor.push(workspaceId);

        return { models: [] };
      }),
    );

    yield* modelsFollowed(acts, "workspace-a");
    yield* modelsFollowed(acts, "workspace-b");

    expect(readFor).toEqual(["workspace-a", "workspace-b"]);

    expect(models().at(-1)).toEqual({
      "user-dana": {
        "workspace-a": { rows: { models: [] } },
        "workspace-b": { rows: { models: [] } },
      },
    });
  }),
);

const STREAM_STARTS = { signedIn: "user-dana", version: 1 };

const streamsApart = (
  harness: Effect.Success<ReturnType<typeof subject>>,
  follow: FollowedActs["PROVIDER_KEYS_FOLLOW"] | FollowedActs["AGENTS_MODELS_FOLLOW"],
  service: { signedIn: string | undefined; version: number },
) =>
  Effect.gen(function* () {
    const acme = { workspaceId: "workspace-a" };
    const other = { workspaceId: "workspace-b" };

    const streamOf = (key: typeof acme) => {
      const live = follow.live?.(key);
      assert.ok(live);
      const streamed: string[] = [];
      live.subscribe(() => streamed.push(JSON.stringify(live.read ?? null)));

      return { read: () => JSON.stringify(live.read ?? null), streamed };
    };

    const danas = streamOf(acme);
    const danasOther = streamOf(other);
    yield* follow.hold(acme);
    yield* settled;
    expect(danas.read()).toContain("user-dana workspace-a 1");
    expect(danasOther.streamed).toEqual([]);

    yield* follow.hold(other);
    yield* settled;
    expect(danasOther.read()).toContain("user-dana workspace-b 1");
    service.version = 2;
    yield* follow.retry?.(acme) ?? Effect.void;
    expect(danas.read()).toContain("user-dana workspace-a 2");
    expect(danasOther.read()).toContain("user-dana workspace-b 1");

    service.signedIn = "user-eve";
    const eves = streamOf(acme);
    expect(eves.read()).toBe("null");
    yield* harness.reset;
    yield* harness.open;
    yield* settled;

    expect(eves.read()).toContain("user-eve workspace-a 2");
    expect(streamOf(other).read()).toContain("user-eve workspace-b 2");
    expect([danas.read(), danasOther.read()]).toEqual(["null", "null"]);
    expect(danas.streamed.join()).not.toMatch(/user-eve|workspace-b/u);
    expect(danasOther.streamed.join()).not.toMatch(/user-eve|workspace-a/u);
    expect(eves.streamed.join()).not.toMatch(/user-dana|workspace-b/u);

    service.signedIn = undefined;
    expect(follow.live?.(acme)).toBeUndefined();
  });

it.effect("the keys stream each workspace apart, and never another account's across a switch", () =>
  Effect.gen(function* () {
    const service: Parameters<typeof streamsApart>[2] = { ...STREAM_STARTS };
    const harness = yield* subject({ accountId: () => service.signedIn });

    vi.spyOn(harness.client, "readProviderKeys").mockImplementation((workspaceId) =>
      Effect.sync(() => ({
        keys: [{ ...KEPT, hint: `${service.signedIn} ${workspaceId} ${service.version}` }],
      })),
    );

    yield* streamsApart(harness, harness.acts.PROVIDER_KEYS_FOLLOW, service);
  }),
);

it.effect(
  "the models stream each workspace apart, and never another account's across a switch",
  () =>
    Effect.gen(function* () {
      const service: Parameters<typeof streamsApart>[2] = { ...STREAM_STARTS };
      const harness = yield* subject({ accountId: () => service.signedIn });

      vi.spyOn(harness.client, "models").mockImplementation((workspaceId) =>
        Effect.sync(() => ({
          models: [
            {
              id: "anthropic/claude-opus-5.6",
              provider: MODEL_PROVIDER.ANTHROPIC,
              name: `${service.signedIn} ${workspaceId} ${service.version}`,
              efforts: ["high"],
            },
          ],
        })),
      );

      yield* streamsApart(harness, harness.acts.AGENTS_MODELS_FOLLOW, service);
    }),
);

it.effect("a model list the service refuses is held failed with why", () =>
  Effect.gen(function* () {
    const { acts, client, models } = yield* subject();
    const cause = { _tag: FAILURE_FACT.HOSTED_UNANSWERED, status: 426 } as const;

    vi.spyOn(client, "models").mockReturnValue(
      Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED, cause }),
    );

    yield* acts.AGENTS_MODELS_FOLLOW.hold({ workspaceId: KEYS_WORKSPACE });
    yield* settled;

    expect(models().at(-1)).toEqual({
      "user-dana": { [KEYS_WORKSPACE]: { failed: true, cause } },
    });
  }),
);

it.effect(
  "an answered ask is decided on the press, holds what the service took, and waits again where refused",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject();
      const { acts, client } = harness;

      const ask = {
        id: "5a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
        deviceId: "6b1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
        agentId: "agent-1",
        subject: { command: "ls" },
        askedAt: NOW,
        expiresAt: NOW + 60_000,
        lapsed: false,
        decision: null,
        note: null,
      };

      harness.live.machineAsks.set({ asks: [ask] });
      yield* acts.MACHINE_ASKS_FOLLOW.hold(undefined);
      yield* settled;
      const waiting = () => !JSON.stringify(harness.machineAsks().at(-1)).includes('"answer"');
      const before = waiting();
      const answered = yield* Deferred.make<void>();

      const send = vi
        .spyOn(client, "answerMachineAsk")
        .mockReturnValue(
          Effect.as(Deferred.await(answered), { failure: AGENT_CALL_FAILURE.NOT_FOUND }),
        );

      const press = acts.MACHINE_ASK_ANSWER({ id: ask.id, decision: MACHINE_ASK_DECISION.DENY });
      const answering = yield* Effect.forkChild(press);
      yield* settled;
      const pressed = waiting();
      yield* Deferred.succeed(answered, undefined);
      yield* Fiber.join(answering);
      yield* settled;
      const refused = waiting();
      send.mockReturnValue(Effect.succeed({ decision: MACHINE_ASK_DECISION.DENY }));
      yield* press;
      yield* settled;

      assert.deepEqual(
        { before, pressed, refused, taken: waiting() },
        { before: true, pressed: false, refused: true, taken: false },
      );
    }),
);

it.effect(
  "a message kept for Later stands on the press under the id it sends, and goes where refused or where one was kept already",
  () =>
    Effect.gen(function* () {
      const pool = yield* entityPool();
      const { acts, client, live, later } = yield* subject({ pool });

      const messages = yield* pool.stand(MESSAGE, {
        redraw: () => Effect.void,
        confirmation: () => undefined,
        kept: ephemeral(NOT_KEPT.PENDING),
      });

      const message = pooled(messageRow("message-1", 1, { text: "Ship it?" }), []);
      yield* messages.answer([message]);

      const agents = yield* pool.stand(AGENT, {
        redraw: () => Effect.void,
        confirmation: () => undefined,
        kept: ephemeral(NOT_KEPT.PENDING),
      });

      yield* agents.answer([{ ...agentListRow("task-1", 1), id: "manager-a" }]);
      live.later.set({ items: [] });
      yield* acts.LATER_FOLLOW.hold(undefined);
      yield* settled;

      const ids = () => {
        const told = later().at(-1);
        const held = isRecord(told) ? told["user-dana"] : undefined;
        assert.ok(isRecord(held) && isWireArray(held.rows));

        return held.rows.map((row) => (isRecord(row) ? row.id : row));
      };

      const put = acts.LATER_PUT({
        subject: {
          kind: LATER_SUBJECT.MESSAGE,
          agentId: "manager-a",
          chatId: message.chatId ?? "",
        },
        remindAt: null,
      });

      const refusing = yield* Deferred.make<void>();

      const send = vi
        .spyOn(client, "putLater")
        .mockReturnValue(
          Effect.as(Deferred.await(refusing), { failure: AGENT_CALL_FAILURE.NOT_FOUND }),
        );

      const putting = yield* Effect.forkChild(put);
      yield* settled;
      const pressed = ids();
      const sentId = send.mock.calls.at(-1)?.[0].id;
      yield* Deferred.succeed(refusing, undefined);
      yield* Fiber.join(putting);
      yield* settled;
      const refused = ids();

      send.mockImplementation(({ id }) =>
        Effect.succeed({ item: { ...LATER_ITEM, id: id ?? "" }, txid: "1" }),
      );
      yield* put;
      yield* settled;
      const taken = ids();
      const takenId = send.mock.calls.at(-1)?.[0].id;
      send.mockReturnValue(Effect.succeed({ item: LATER_ITEM, txid: "2" }));
      live.later.set({ items: [] }, ["1"]);
      yield* put;
      yield* settled;

      assert.ok(sentId !== undefined && takenId !== undefined);
      assert.deepEqual(
        { pressed, refused, taken, already: ids() },
        { pressed: [sentId], refused: [], taken: [takenId], already: [LATER_ITEM.id] },
      );
    }),
);

it.effect("two first choices of one key and place are written to one row", () =>
  Effect.gen(function* () {
    const { acts, client } = yield* subject();
    const answered = yield* Deferred.make<void>();

    const sent = vi
      .spyOn(client, "writeViewChoice")
      .mockImplementation(() => Effect.as(Deferred.await(answered), {}));

    const choice = { key: VIEW_CHOICE_KEY.SIDEBAR_FOLDED_GROUPS, workspaceId: null };

    const choose = (id: string, value: readonly string[]) =>
      Effect.tap(Effect.forkChild(acts.VIEW_CHOICE_WRITE({ id, ...choice, value })), () => settled);

    const first = yield* choose("row-1", ["a"]);
    const second = yield* choose("row-2", ["a", "b"]);
    yield* Deferred.succeed(answered, undefined);
    yield* Fiber.join(first);
    yield* Fiber.join(second);

    assert.deepEqual(
      sent.mock.calls.map(([write]) => write),
      [
        { id: "row-1", ...choice, value: ["a"] },
        { id: "row-1", ...choice, value: ["a", "b"] },
      ],
    );
  }),
);

const SENT_ROW: SentRow = {
  id: "sent-1",
  place: SENT_PLACE.CHAT,
  text: "Ship it",
  sentAt: NOW,
  agentId: "8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21",
  agentTitle: "Release manager",
  taskId: null,
  taskName: null,
  itemId: null,
  itemTitle: null,
  chatId: "chat-1",
  threadRoot: null,
};

it.effect(
  "the messages a member sent are answered from the device after a relaunch, though the service does not answer, and never to another member",
  () =>
    Effect.gen(function* () {
      const held = heldInMemory();
      const read = { workspaceId: "workspace-a" };

      yield* Effect.scoped(
        Effect.gen(function* () {
          const { acts, client } = yield* subject({ held });
          vi.spyOn(client, "listSent").mockReturnValue(Effect.succeed({ messages: [SENT_ROW] }));
          yield* acts.SENT_LIST(read);
        }),
      );

      let signedIn = "user-dana";
      const { acts, client } = yield* subject({ held, accountId: () => signedIn });
      vi.spyOn(client, "listSent").mockReturnValue(Effect.succeed(OFFLINE));

      expect(yield* acts.SENT_LIST(read)).toEqual(OFFLINE);
      expect(yield* acts.SENT_LIST({ ...read, kept: true })).toEqual({ messages: [SENT_ROW] });
      expect(yield* acts.SENT_LIST({ workspaceId: "workspace-b", kept: true })).toEqual({
        failure: AGENT_CALL_FAILURE.UNANSWERED,
      });

      signedIn = "user-reader";
      expect(yield* acts.SENT_LIST({ ...read, kept: true })).toEqual({
        failure: AGENT_CALL_FAILURE.UNANSWERED,
      });
      vi.spyOn(client, "listSent").mockReturnValue(Effect.succeed({ messages: [] }));
      yield* acts.SENT_LIST(read);

      signedIn = "user-dana";
      expect(yield* acts.SENT_LIST({ ...read, kept: true })).toEqual({ messages: [SENT_ROW] });
    }),
);

it.effect(
  "the 32 reads last let go stay in the app state, a read over its share of the bytes does not, and those no longer followed are drawn as kept",
  () =>
    Effect.gen(function* () {
      const { acts, client, shownAgents } = yield* subject();

      vi.spyOn(client, "agent").mockImplementation((agentId) =>
        Effect.succeed({
          agent: agentId === "large" ? { ...PAGE, title: "x".repeat(2 * 1024 * 1024) } : PAGE,
        }),
      );
      const names = Array.from({ length: 34 }, (_, at) => `agent-${at}`);

      yield* Effect.forEach([...names, "large"], (agentId) =>
        Effect.scoped(Effect.andThen(acts.AGENTS_SHOWN_FOLLOW.hold({ agentId }), settled)),
      );

      const shown = shownAgents().at(-1);
      const reads = isRecord(shown) ? Object.entries(shown) : [];

      expect(reads.map(([name]) => name)).toEqual(names.slice(2));
      expect(reads.flatMap(([name, read]) => (isRecord(read) && read.kept ? [name] : []))).toEqual(
        names.slice(2, -8),
      );
    }),
);

it.effect("a read that grows after it is let go is held to its share of the bytes", () =>
  Effect.gen(function* () {
    const { acts, client, shownAgents } = yield* subject();
    let title = "small";
    vi.spyOn(client, "agent").mockImplementation(() =>
      Effect.succeed({ agent: { ...PAGE, title } }),
    );

    const visit = (agentId: string) =>
      Effect.scoped(Effect.andThen(acts.AGENTS_SHOWN_FOLLOW.hold({ agentId }), settled));

    yield* visit("grown");
    title = "x".repeat(2 * 1024 * 1024);
    yield* acts.AGENTS_SHOWN_FOLLOW.retry({ agentId: "grown" });
    title = "small";
    yield* visit("next");

    expect(Object.keys(shownAgents().at(-1) ?? {})).toEqual(["next"]);
  }),
);
