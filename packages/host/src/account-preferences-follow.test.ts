import { expect, it } from "@effect/vitest";
import { accountPreferencesOfLiveRows } from "@repo/features/account-preferences-live";
import { CHAPTERS_MODEL } from "@repo/features/chapters-model-choice";
import { entityPool } from "@repo/sync";
import { Deferred, Effect, Fiber, PubSub, Stream } from "effect";
import { TestClock } from "effect/testing";
import {
  AccountPreferencesKey,
  agentDefaultWrite,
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

it.effect(
  "a workspace switched to while the first one's preferences still load sends its read",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const held: string[] = [];
        const told: string[] = [WORKSPACE.ACME];
        const pulses = yield* PubSub.unbounded<void>();
        const loaded = yield* Deferred.make<void>();

        yield* Effect.forkScoped(
          holdToldPreferences(
            {
              hold: (key) =>
                Effect.andThen(
                  Effect.sync(() => void held.push(key.workspaceId)),
                  key.workspaceId === WORKSPACE.ACME ? Deferred.await(loaded) : Effect.void,
                ),
            },
            { shown: () => told.slice(-1), held: () => [...told] },
            Effect.map(PubSub.subscribe(pulses), Stream.fromSubscription),
            USER,
          ),
        );
        yield* TestClock.adjust("1 second");
        expect(held).toEqual([WORKSPACE.ACME]);

        told.push(WORKSPACE.BRAMBLE);
        yield* PubSub.publish(pulses, undefined);
        yield* Deferred.succeed(loaded, undefined);
        yield* TestClock.adjust("1 second");
        expect(held).toEqual([WORKSPACE.ACME, WORKSPACE.BRAMBLE]);
      }),
    ),
);

it.effect(
  "a model chosen before a workspace switch is sent to the workspace it was chosen in",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        let shown: string = WORKSPACE.ACME;
        const sent: string[] = [];
        const first = yield* Deferred.make<void>();

        const pool = yield* entityPool({
          mintKey: () => "write-1",
          replayRefused: Effect.void,
        });

        const write = agentDefaultWrite(
          pool,
          () => Effect.sync(() => shown),
          ({ choice, workspaceId }) =>
            Effect.suspend(() => {
              sent.push(workspaceId ?? "home");

              return Effect.as(sent.length === 1 ? Deferred.await(first) : Effect.void, { choice });
            }),
        );

        const opus = { model: "anthropic/claude-opus-5.6", effort: "high" };
        const pressed = yield* Effect.forkScoped(write(opus));
        yield* TestClock.adjust("1 second");
        const second = yield* Effect.forkScoped(write({ model: "openai/gpt-6", effort: "high" }));
        yield* TestClock.adjust("1 second");

        shown = WORKSPACE.BRAMBLE;
        yield* Deferred.succeed(first, undefined);
        yield* Fiber.join(pressed);
        yield* Fiber.join(second);
        expect(sent).toEqual([WORKSPACE.ACME, WORKSPACE.ACME]);
      }),
    ),
);
