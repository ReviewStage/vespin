import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import type { WireBoundaryInput } from "@repo/wire";
import { Effect } from "effect";
import { type SpawnAskedProcess, startedEarly } from "./process-asking.js";

function processes() {
  const spawned: {
    readonly sent: string[];
    readonly says: (message: WireBoundaryInput) => void;
    readonly exits: () => void;
    killed: boolean;
  }[] = [];

  const spawn: SpawnAskedProcess<string> = (listeners) => {
    const sent: string[] = [];

    const child = {
      sent,
      says: listeners.onMessage,
      exits: listeners.onExit,
      killed: false,
    };

    spawned.push(child);

    return {
      send: (message) => child.sent.push(message),
      kill: () => {
        child.killed = true;
      },
    };
  };

  return { spawned, spawn };
}

function asker() {
  const heard: WireBoundaryInput[] = [];
  let exits = 0;

  return {
    heard,
    exits: () => exits,
    listeners: {
      onMessage: (message: WireBoundaryInput) => void heard.push(message),
      onExit: () => {
        exits += 1;
      },
    },
  };
}

it.effect("hands the process started early to the first asker, and a new one to the next", () =>
  Effect.gen(function* () {
    const { spawned, spawn } = processes();
    const first = asker();
    const second = asker();

    yield* Effect.scoped(
      Effect.gen(function* () {
        const taken = yield* startedEarly(spawn);
        assert.equal(spawned.length, 1);

        taken(first.listeners).send("open");
        assert.equal(spawned.length, 1);
        assert.deepEqual(spawned[0]?.sent, ["open"]);

        taken(second.listeners);
        assert.equal(spawned.length, 2);

        spawned[0]?.says("opened");
        spawned[0]?.exits();
        assert.deepEqual([first.heard, first.exits()], [["opened"], 1]);
        assert.deepEqual([second.heard, second.exits()], [[], 0]);
      }),
    );

    assert.equal(spawned[0]?.killed, false);
  }),
);

it.effect("starts a new process where the early one exited before anyone asked", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const { spawned, spawn } = processes();
      const taken = yield* startedEarly(spawn);
      spawned[0]?.exits();
      const late = asker();
      taken(late.listeners).send("open");

      assert.equal(late.exits(), 0);
      assert.deepEqual(spawned[1]?.sent, ["open"]);
    }),
  ),
);

it.effect("kills a process no one asked when its scope closes", () =>
  Effect.gen(function* () {
    const { spawned, spawn } = processes();
    yield* Effect.scoped(startedEarly(spawn));
    assert.equal(spawned[0]?.killed, true);
  }),
);
