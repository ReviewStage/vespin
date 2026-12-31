import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { inspect } from "node:util";
import { it } from "@effect/vitest";
import { Effect, Exit } from "effect";
import { SqlClient } from "effect/sql";
import { inTransaction } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { READ_STATE_TARGET } from "../../read-state-vocabulary.js";
import { getTestDB, openAccount, planOf } from "../../testing/index.js";
import {
  deleteReadStateForAgents,
  deleteReadStateForTargets,
  markTargetDone,
  markTargetRead,
  markTargetSeen,
  markTargetUnread,
  type ReadStateTarget,
  readReadState,
  readReadStates,
} from "../read-state.js";

const EARLIER = new Date("2026-12-30T12:00:00Z");
const LATER = new Date("2026-12-30T12:30:00Z");

const BLANK = { readThrough: null, markedUnread: false, doneThrough: null };

const { MANAGER_CHAT_THREAD, ...SINGLE_KEY } = READ_STATE_TARGET;

const openReader = Effect.flatMap(openAccount, memberDb);

const managerThread = (agentId: string): ReadStateTarget => ({
  kind: MANAGER_CHAT_THREAD,
  agentId,
  threadId: randomUUID(),
});

const TARGETS: readonly (readonly [string, () => ReadStateTarget])[] = [
  ...Object.values(SINGLE_KEY).map(
    (kind) => [kind, (): ReadStateTarget => ({ kind, id: randomUUID() })] as const,
  ),
  [MANAGER_CHAT_THREAD, () => managerThread(randomUUID())],
];

it.layer(getTestDB())("read_state", (it) => {
  it.effect.each(TARGETS)("%s: reading and seeing never move the cursor back", ([, target]) =>
    Effect.gen(function* () {
      const reader = yield* openReader;
      const on = target();
      assert.deepEqual(yield* readReadState(reader, on), BLANK);

      yield* markTargetRead(reader, on, LATER);
      yield* markTargetRead(reader, on, EARLIER);
      const seen = yield* markTargetSeen(reader, on, EARLIER);

      assert.deepEqual(seen, { ...BLANK, readThrough: LATER, txid: undefined });
      assert.deepEqual(yield* readReadState(reader, on), { ...BLANK, readThrough: LATER });
    }),
  );

  it.effect.each(TARGETS)("%s: a mark as unread stands until it is read", ([, target]) =>
    Effect.gen(function* () {
      const reader = yield* openReader;
      const on = target();

      yield* markTargetUnread(reader, on);
      assert.deepEqual(yield* readReadState(reader, on), { ...BLANK, markedUnread: true });

      yield* markTargetSeen(reader, on, LATER);
      yield* markTargetUnread(reader, on);
      const unread = { ...BLANK, readThrough: LATER, markedUnread: true };
      assert.deepEqual(yield* readReadState(reader, on), unread);

      yield* markTargetUnread(reader, on, EARLIER);
      assert.deepEqual(yield* readReadState(reader, on), { ...unread, readThrough: EARLIER });

      const read = yield* markTargetRead(reader, on, EARLIER);
      assert.notEqual(read.txid, undefined);
      assert.deepEqual(yield* readReadState(reader, on), { ...BLANK, readThrough: EARLIER });
    }),
  );

  it.effect.each(TARGETS)(
    "%s: the done cursor only moves forward, until null reopens it",
    ([, target]) =>
      Effect.gen(function* () {
        const reader = yield* openReader;
        const on = target();

        yield* markTargetUnread(reader, on, EARLIER);
        yield* markTargetDone(reader, on, LATER);
        const kept = yield* markTargetDone(reader, on, EARLIER);

        const unread = { ...BLANK, readThrough: EARLIER, markedUnread: true };
        assert.deepEqual(kept, { ...unread, doneThrough: LATER, txid: undefined });

        yield* markTargetDone(reader, on, null);
        assert.deepEqual(yield* readReadState(reader, on), unread);
      }),
  );

  it.effect.each(TARGETS)("%s: another user neither reads nor changes a mark", ([, target]) =>
    Effect.gen(function* () {
      const owner = yield* openReader;
      const other = yield* openReader;
      const on = target();

      yield* markTargetUnread(owner, on, EARLIER);
      yield* markTargetDone(owner, on, EARLIER);
      const owned = { readThrough: EARLIER, markedUnread: true, doneThrough: EARLIER };
      assert.deepEqual(yield* readReadState(other, on), BLANK);

      yield* markTargetRead(other, on, LATER);
      yield* markTargetSeen(other, on, LATER);
      yield* markTargetDone(other, on, LATER);
      yield* markTargetDone(other, on, null);

      assert.deepEqual(yield* readReadState(owner, on), owned);
      assert.deepEqual(yield* readReadState(other, on), { ...BLANK, readThrough: LATER });
    }),
  );

  it.effect("one id under several kinds and threads holds a mark for each, read in order", () =>
    Effect.gen(function* () {
      const reader = yield* openReader;
      const id = randomUUID();
      const agent: ReadStateTarget = { kind: READ_STATE_TARGET.AGENT, id };
      const task: ReadStateTarget = { kind: READ_STATE_TARGET.TASK, id };
      const thread = managerThread(id);
      const unmarked = managerThread(id);

      yield* markTargetRead(reader, agent, EARLIER);
      yield* markTargetRead(reader, task, LATER);
      yield* markTargetUnread(reader, thread);

      assert.deepEqual(yield* readReadStates(reader, [thread, unmarked, task, agent]), [
        { ...BLANK, markedUnread: true },
        BLANK,
        { ...BLANK, readThrough: LATER },
        { ...BLANK, readThrough: EARLIER },
      ]);
    }),
  );

  it.effect.each(TARGETS)("%s: a deleted target loses every reader's mark", ([, target]) =>
    Effect.gen(function* () {
      const readers = [yield* openReader, yield* openReader];
      const gone = target();
      const kept = target();
      const id = gone.kind === MANAGER_CHAT_THREAD ? gone.agentId : gone.id;

      for (const reader of readers) {
        yield* markTargetRead(reader, gone, LATER);
        yield* markTargetRead(reader, kept, LATER);
      }

      yield* deleteReadStateForTargets(gone.kind, []);
      yield* deleteReadStateForTargets(gone.kind, [id]);

      for (const reader of readers) {
        assert.deepEqual(yield* readReadStates(reader, [gone, kept]), [
          BLANK,
          { ...BLANK, readThrough: LATER },
        ]);
      }
    }),
  );

  it.effect("a deleted agent loses its own marks and its chat threads', and no other kind's", () =>
    Effect.gen(function* () {
      const reader = yield* openReader;
      const id = randomUUID();
      const agent: ReadStateTarget = { kind: READ_STATE_TARGET.AGENT, id };
      const task: ReadStateTarget = { kind: READ_STATE_TARGET.TASK, id };
      const all = [agent, managerThread(id), managerThread(id), task];

      for (const target of all) yield* markTargetRead(reader, target, LATER);

      yield* deleteReadStateForAgents([id]);

      assert.deepEqual(yield* readReadStates(reader, all), [
        BLANK,
        BLANK,
        BLANK,
        { ...BLANK, readThrough: LATER },
      ]);
    }),
  );

  it.effect("a delete rolls back with the transaction it runs in", () =>
    Effect.gen(function* () {
      const reader = yield* openReader;
      const task: ReadStateTarget = { kind: READ_STATE_TARGET.TASK, id: randomUUID() };
      yield* markTargetRead(reader, task, LATER);

      const exit = yield* Effect.exit(
        inTransaction(
          Effect.andThen(deleteReadStateForTargets(task.kind, [task.id]), Effect.fail("refused")),
        ),
      );

      assert(Exit.isFailure(exit));
      assert.deepEqual(yield* readReadState(reader, task), { ...BLANK, readThrough: LATER });
    }),
  );

  it.effect("a delete by target finds its rows through read_state_target", () =>
    Effect.gen(function* () {
      const plan = yield* planOf(
        "delete from read_state where target_kind in ($1, $2) and target_id in ($3)",
      );

      assert.match(plan, /read_state_target/);
    }),
  );

  it.effect("the database refuses a kind outside the vocabulary", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const sql = yield* SqlClient.SqlClient;

      const refused = yield* Effect.flip(
        sql`insert into read_state (user_id, target_kind, target_id) values (${userId}, 'page', ${randomUUID()})`,
      );

      assert.match(inspect(refused), /read_state_target_kind/);
    }),
  );
});
