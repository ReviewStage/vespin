import { expect, it } from "@effect/vitest";
import { accountPreferencesOfLiveRows } from "@repo/features/account-preferences-live";
import { CHAPTERS_MODEL } from "@repo/features/chapters-model-choice";
import { entityPool } from "@repo/sync";
import { Effect, PubSub, Stream } from "effect";
import { TestClock } from "effect/testing";
import {
  AccountPreferencesKey,
  heldAccountPreferences,
  holdToldPreferences,
  keptAccountPreferences,
} from "./account-preferences-follow.js";
import type { AppAccountPreferences } from "./app-state.js";
import type { HeldKeptStore } from "./held-kept.js";

const USER = "user-dana";

const WORKSPACE = { ACME: "workspace-acme", BRAMBLE: "workspace-bramble" } as const;

const NO_SOUNDS = { list: [], choices: { finish: undefined, ask: undefined } };

function preferencesOn(model: string) {
  return {
    ...accountPreferencesOfLiveRows([], NO_SOUNDS),
    agent: { model, effort: "high" },
    chaptersModel: CHAPTERS_MODEL.HAIKU,
  };
}

function memoryStore(): HeldKeptStore {
  const disk = new Map<string, Map<string, string>>();

  return {
    loaded: ({ read, key }) => Effect.sync(() => disk.get(read)?.get(key)),
    kept: ({ read, key }, json) =>
      Effect.sync(() => {
        const keys = disk.get(read) ?? new Map<string, string>();
        keys.set(key, json);
        disk.set(read, keys);
      }),
    forgotten: ({ read, key }) => Effect.sync(() => void disk.get(read)?.delete(key)),
  };
}

it.effect(
  "a workspace switch draws the kept model of the workspace switched to, never the last one's",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const store = memoryStore();
        const kept = keptAccountPreferences(store);
        const acme = new AccountPreferencesKey({ userId: USER, workspaceId: WORKSPACE.ACME });

        const bramble = new AccountPreferencesKey({
          userId: USER,
          workspaceId: WORKSPACE.BRAMBLE,
        });

        yield* kept.keep(acme, preferencesOn("anthropic/claude-opus-5.6"));
        yield* kept.keep(bramble, preferencesOn("openai/gpt-6"));

        let told: AppAccountPreferences = {};

        const pool = yield* entityPool({
          mintKey: () => "write-1",
          replayRefused: Effect.void,
        });

        const preferences = yield* heldAccountPreferences({
          seal: () => Effect.never,
          gate: () => true,
          pool,
          kept,
          tell: (held) => {
            told = held;
          },
        });

        yield* preferences.open;
        yield* preferences.hold(acme);
        yield* TestClock.adjust("1 second");
        expect(told[USER]?.[WORKSPACE.ACME]?.rows?.agent?.model).toBe("anthropic/claude-opus-5.6");

        yield* preferences.hold(bramble);
        yield* TestClock.adjust("1 second");
        expect(told[USER]?.[WORKSPACE.BRAMBLE]?.rows?.agent?.model).toBe("openai/gpt-6");
        expect(told[USER]?.[WORKSPACE.ACME]?.rows?.agent?.model).toBe("anthropic/claude-opus-5.6");
      }),
    ),
);

it.effect(
  "a workspace told after the reads open, and each one switched to after it, sends its preferences read",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const sealed: string[] = [];
        const told: string[] = [];
        const pulses = yield* PubSub.unbounded<void>();

        const pool = yield* entityPool({
          mintKey: () => "write-1",
          replayRefused: Effect.void,
        });

        const preferences = yield* heldAccountPreferences({
          seal: (key) =>
            Effect.andThen(
              Effect.sync(() => void sealed.push(key.workspaceId)),
              Effect.never,
            ),
          gate: () => true,
          pool,
          tell: () => undefined,
        });

        yield* preferences.open;
        yield* Effect.forkScoped(
          holdToldPreferences(
            preferences,
            { shown: () => told.slice(-1), held: () => [...told] },
            Effect.map(PubSub.subscribe(pulses), Stream.fromSubscription),
            USER,
          ),
        );
        yield* TestClock.adjust("1 second");
        expect(sealed).toEqual([]);

        told.push(WORKSPACE.ACME);
        yield* PubSub.publish(pulses, undefined);
        yield* TestClock.adjust("1 second");
        expect(sealed).toEqual([WORKSPACE.ACME]);

        told.push(WORKSPACE.BRAMBLE);
        yield* PubSub.publish(pulses, undefined);
        yield* TestClock.adjust("1 second");
        expect(sealed).toEqual([WORKSPACE.ACME, WORKSPACE.BRAMBLE]);
      }),
    ),
);
