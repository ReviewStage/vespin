import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { RUNNER_TRANSCRIPTS } from "@repo/agent-runner/protocol";
import { TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { Database } from "../../core/query.js";
import { turns } from "../../schemas/storage.js";
import { getTestDB, openAccount, openManagerAgent } from "../../testing/index.js";
import { forkUnder } from "../agent-forks.js";
import type { Agent } from "../agent-store.js";
import {
  appendSessionEntries,
  deleteSessionEntries,
  listSessionEntrySessions,
} from "../claude-session-entries.js";
import {
  beginForkCheckpoint,
  currentForkCheckpoint,
  deleteUnusedForkCheckpoints,
  publishForkCheckpoint,
} from "../fork-checkpoints.js";
import { settledForkTurnsOf } from "../message-reads.js";

const SESSION = "agy-session";

const settledTurn = (fork: Agent) =>
  Effect.gen(function* () {
    const id = randomUUID();
    yield* Database.use((db) =>
      db.insert(turns).values({
        id,
        userId: fork.userId,
        conversationId: fork.conversationId,
        origin: TURN_ORIGIN.TYPED,
        status: TURN_STATUS.SETTLED,
        queuedAt: new Date(1),
        settledAt: new Date(1),
      }),
    );

    return id;
  });

const saved = (manager: Agent, follows: string | null, turnIds: readonly string[]) =>
  Effect.gen(function* () {
    const version = randomUUID();
    yield* beginForkCheckpoint(manager, { version, follows, turnIds });
    yield* appendSessionEntries(
      manager.userId,
      manager.conversationId,
      { projectKey: RUNNER_TRANSCRIPTS.AGY_PROJECT, sessionId: version },
      [{ entry: { type: "base64", data: "" }, blobKeys: [], blobBytes: 0 }],
    );

    return { version, session: SESSION };
  });

const versionsHeld = (manager: Agent) =>
  Effect.map(
    listSessionEntrySessions(
      manager.userId,
      manager.conversationId,
      RUNNER_TRANSCRIPTS.AGY_PROJECT,
    ),
    (held) => new Set(held.map(({ sessionId }) => sessionId)),
  );

it.layer(getTestDB())("a Manager's checkpoints", (it) => {
  it.effect("of two that follow the same one, the first published stands, with its turns", () =>
    Effect.gen(function* () {
      const manager = yield* openManagerAgent(yield* openAccount);
      const fork = Option.getOrThrow(yield* forkUnder(manager, "thread:a"));
      const [early, late] = [yield* settledTurn(fork), yield* settledTurn(fork)];
      expect(Option.isNone(yield* currentForkCheckpoint(manager))).toBe(true);

      const winner = yield* saved(manager, null, [early]);
      const loser = yield* saved(manager, null, [early, late]);
      expect(yield* publishForkCheckpoint(manager, winner)).toBe(true);
      expect(yield* publishForkCheckpoint(manager, loser)).toBe(false);

      expect(Option.getOrThrow(yield* currentForkCheckpoint(manager))).toEqual(winner);
      expect((yield* settledForkTurnsOf(manager, [])).map(({ id }) => id)).toEqual([late]);

      const next = yield* saved(manager, winner.version, [late]);
      expect(yield* publishForkCheckpoint(manager, next)).toBe(true);
      expect(Option.getOrThrow(yield* currentForkCheckpoint(manager))).toEqual(next);
      expect(yield* settledForkTurnsOf(manager, [])).toEqual([]);
    }),
  );

  it.effect("one no longer current is kept an hour for a launch that is loading it", () =>
    Effect.gen(function* () {
      const manager = yield* openManagerAgent(yield* openAccount);
      const first = yield* saved(manager, null, []);
      const lost = yield* saved(manager, null, []);
      yield* publishForkCheckpoint(manager, first);
      const second = yield* saved(manager, first.version, []);
      yield* publishForkCheckpoint(manager, second);
      yield* deleteUnusedForkCheckpoints(manager);
      expect(yield* versionsHeld(manager)).toEqual(
        new Set([first.version, lost.version, second.version]),
      );

      const late = yield* saved(manager, second.version, []);
      yield* TestClock.adjust("90 minutes");
      expect(yield* publishForkCheckpoint(manager, late)).toBe(false);

      yield* TestClock.adjust("1 hour");
      const third = yield* saved(manager, second.version, []);
      yield* publishForkCheckpoint(manager, third);
      yield* deleteUnusedForkCheckpoints(manager);
      expect(yield* versionsHeld(manager)).toEqual(new Set([second.version, third.version]));

      yield* TestClock.adjust("3 hours");
      yield* deleteUnusedForkCheckpoints(yield* openManagerAgent(yield* openAccount));
      expect((yield* versionsHeld(manager)).size).toBe(2);
    }),
  );

  it.effect(
    "one whose session was deleted no longer stands, and the log lists its turns again",
    () =>
      Effect.gen(function* () {
        const manager = yield* openManagerAgent(yield* openAccount);
        const fork = Option.getOrThrow(yield* forkUnder(manager, "thread:a"));
        const turn = yield* settledTurn(fork);
        const first = yield* saved(manager, null, [turn]);
        yield* publishForkCheckpoint(manager, first);
        yield* deleteSessionEntries(manager.userId, manager.conversationId, {
          projectKey: RUNNER_TRANSCRIPTS.AGY_PROJECT,
          sessionId: first.version,
        });

        expect(Option.isNone(yield* currentForkCheckpoint(manager))).toBe(true);
        expect((yield* settledForkTurnsOf(manager, [])).map(({ id }) => id)).toEqual([turn]);

        const unsaved = { version: randomUUID(), session: SESSION };
        yield* beginForkCheckpoint(manager, {
          version: unsaved.version,
          follows: null,
          turnIds: [turn],
        });
        expect(yield* publishForkCheckpoint(manager, unsaved)).toBe(false);

        const rebuilt = yield* saved(manager, null, [turn]);
        expect(yield* publishForkCheckpoint(manager, rebuilt)).toBe(true);
        expect(Option.getOrThrow(yield* currentForkCheckpoint(manager))).toEqual(rebuilt);
      }),
  );

  it.effect("another Manager's is neither read nor published", () =>
    Effect.gen(function* () {
      const manager = yield* openManagerAgent(yield* openAccount);
      const stranger = yield* openManagerAgent(yield* openAccount);
      const sibling = yield* openManagerAgent(manager.userId);
      const siblingFork = Option.getOrThrow(yield* forkUnder(sibling, "thread:a"));
      const siblingTurn = yield* settledTurn(siblingFork);
      const begun = yield* saved(manager, null, [siblingTurn]);

      expect(yield* publishForkCheckpoint(stranger, begun)).toBe(false);
      expect(yield* publishForkCheckpoint(manager, begun)).toBe(true);
      expect(Option.isNone(yield* currentForkCheckpoint(stranger))).toBe(true);

      const siblingFirst = yield* saved(sibling, null, []);
      expect(yield* publishForkCheckpoint(sibling, siblingFirst)).toBe(true);
      expect((yield* settledForkTurnsOf(sibling, [])).map(({ id }) => id)).toEqual([siblingTurn]);
    }),
  );
});
