// @vitest-environment jsdom

import assert from "node:assert/strict";
import type { UnparsedWireValue } from "@repo/wire";
import {
  defineOperations,
  mutation,
  OPERATION_SCOPE,
  type OperationTransport,
  query,
} from "@repo/wire/operation";
import { Data, Deferred, Effect, Exit, PubSub, Schema, Scope, Stream } from "effect";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, test } from "vitest";
import { anyWrite, entityPool, type FieldChange, fieldKind } from "./entity-pool.js";
import { OperationReplicaContext, useMutation, useQuery } from "./operation-hooks.js";
import {
  MUTATION_STATUS,
  type MutationAnswer,
  mutationWrite,
  type OperationReplica,
  operationReplica,
  QUERY_STATUS,
  type QueryState,
  replicaMutation,
  replicaQuery,
  sendMutation,
  subscribeQuery,
  type TransportFailure,
} from "./operations.js";

const noteSchema = Schema.Struct({ id: Schema.String, name: Schema.String });

type Note = typeof noteSchema.Type;

const NOTE = fieldKind((note: Note) => note.id);

const operations = defineOperations([
  query({
    name: "notes.list",
    scope: OPERATION_SCOPE.TASK,
    since: 38,
    method: "GET",
    path: "/fixture/notes/{folder}",
    input: Schema.Struct({ folder: Schema.String }),
    output: Schema.Struct({
      notes: Schema.Array(noteSchema),
      gone: Schema.optionalKey(Schema.Array(Schema.String)),
    }),
  }),
  mutation({
    name: "notes.save",
    scope: OPERATION_SCOPE.TASK,
    since: 38,
    method: "PATCH",
    path: "/fixture/notes/{id}",
    input: noteSchema,
    output: noteSchema,
  }),
]);

const LIST = replicaQuery({
  operation: operations["notes.list"],
  kind: NOTE,
  answer: ({ notes, gone }) => ({ rows: notes, ...(gone && { answered: { gone } }) }),
  adopts: (note, { folder }) => note.id.startsWith(folder),
});

const SAVE = replicaMutation({
  operation: operations["notes.save"],
  kind: NOTE,
  keys: (note) => [note.id],
  change: (note): FieldChange<Note> => Object.assign(() => ({ name: note.name }), { made: note }),
  taken: (note): FieldChange<Note> => Object.assign(() => note, { made: note }),
});

class Failed extends Data.TaggedError("Failed")<{ readonly unanswered: boolean }> {}

const UUIDV7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

const FOLDER = { folder: "a" };
const TRIAGE = { id: "a1", name: "Triage" };
const RENAMED = { id: "a1", name: "Triage issues" };

const ticks = Effect.repeat(
  Effect.promise(() => Promise.resolve()),
  { times: 40 },
);

let scope: Scope.Closeable;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  scope = Effect.runSync(Scope.make());
});

afterEach(async () => {
  await act(() => Effect.runPromise(Scope.close(scope, Exit.void)));
  document.body.innerHTML = "";
});

async function staged() {
  const asked: unknown[] = [];
  const ended: unknown[] = [];
  const keys: (string | undefined)[] = [];
  const answers = Effect.runSync(PubSub.unbounded<unknown>());
  const saves: Deferred.Deferred<unknown, Failed>[] = [];

  const transport: OperationTransport<Failed, never> = (_operation, _input, sent) =>
    Effect.suspend(() => {
      const save = Deferred.makeUnsafe<unknown, Failed>();
      keys.push(sent.idempotencyKey);
      saves.push(save);

      return Deferred.await(save);
    });

  const pool = await Effect.runPromise(
    Scope.provide(scope)(
      entityPool({
        replayRefused: Effect.void,
      }),
    ),
  );

  const replica = await Effect.runPromise(
    Scope.provide(scope)(
      operationReplica<Failed>({
        pool,
        transport,
        live: (_operation, input) =>
          Stream.suspend(() => {
            asked.push(input);

            return Stream.fromPubSub(answers);
          }).pipe(Stream.ensuring(Effect.sync(() => ended.push(input)))),
      }),
    ),
  );

  const settle = (step: Effect.Effect<unknown> = Effect.void) =>
    act(() => Effect.runPromise(Effect.andThen(step, ticks)));

  return {
    pool,
    replica,
    transport,
    asked,
    ended,
    keys,
    saves,
    settle,
    answer: (value: UnparsedWireValue) => settle(PubSub.publish(answers, value)),
  };
}

function drawn(replica: OperationReplica<TransportFailure>, places: number) {
  const states: QueryState<Note>[] = [];
  let save: ((note: Note) => Promise<MutationAnswer<Note, TransportFailure>>) | undefined;

  const List = ({ place }: { readonly place: number }) => {
    states[place] = useQuery(LIST, { ...FOLDER });
    save = useMutation(SAVE);

    return null;
  };

  const root = createRoot(document.body.appendChild(document.createElement("div")));

  const render = (count: number) =>
    act(() =>
      root.render(
        createElement(
          OperationReplicaContext,
          { value: replica },
          Array.from({ length: count }, (_, place) => createElement(List, { key: place, place })),
        ),
      ),
    );

  render(places);

  return {
    states,
    render,
    save: (note: Note) => {
      const saved = act(() => save?.(note));
      assert.ok(saved);

      return saved;
    },
  };
}

test("two components on one query share one subscription, redraw on each delta, and end it with the last", async () => {
  const { replica, asked, ended, answer, settle } = await staged();
  const { states, render } = drawn(replica, 2);
  await settle();
  assert.deepEqual(states[0], { status: QUERY_STATUS.PENDING, data: undefined });

  await answer({ notes: [TRIAGE, { id: "a2", name: "Billing" }] });
  await answer({ notes: [RENAMED, { id: "a3", name: "Invites" }], gone: ["a2"] });

  const ready = { status: QUERY_STATUS.READY, data: [RENAMED, { id: "a3", name: "Invites" }] };
  assert.deepEqual(states, [ready, ready]);
  assert.deepEqual(asked, [FOLDER]);

  render(1);
  await settle();
  assert.deepEqual(ended, []);
  render(0);
  await settle();
  assert.deepEqual(ended, [FOLDER]);
});

test("a mutation is drawn at once, and settles on the answer", async () => {
  const { replica, keys, saves, answer, settle } = await staged();
  const { states, save } = drawn(replica, 1);
  await settle();
  await answer({ notes: [TRIAGE] });

  const saved = save(RENAMED);
  await settle();
  assert.deepEqual(states[0]?.data, [RENAMED]);
  assert.equal(keys.length, 1);

  const output = { id: "a1", name: "Triage issues, trimmed" };
  assert.ok(saves[0]);
  await settle(Deferred.succeed(saves[0], output));

  assert.deepEqual(await saved, { status: MUTATION_STATUS.DONE, output });
  assert.deepEqual(states[0]?.data, [output]);
});

test("a refused mutation is taken back, a made row with it", async () => {
  const { replica, saves, answer, settle } = await staged();
  const { states, save } = drawn(replica, 1);
  await settle();
  await answer({ notes: [TRIAGE] });
  const made = { id: "a2", name: "Billing" };

  const answered = Promise.all([save(RENAMED), save(made)]);
  await settle();
  assert.deepEqual(states[0]?.data, [RENAMED, made]);

  const failure = new Failed({ unanswered: false });
  await settle(Effect.forEach(saves, (each) => Deferred.fail(each, failure)));

  const refused = { status: MUTATION_STATUS.REFUSED, failure };
  assert.deepEqual(await answered, [refused, refused]);
  assert.deepEqual(states[0]?.data, [TRIAGE]);
});

test("an unanswered mutation waits in the queue, and a later pool sends it again under its key", async () => {
  const before = await staged();
  const sent = Effect.runPromise(sendMutation(before.replica, SAVE, RENAMED));
  await before.settle();
  assert.ok(before.saves[0]);
  Effect.runSync(Deferred.fail(before.saves[0], new Failed({ unanswered: true })));
  assert.deepEqual(await sent, { status: MUTATION_STATUS.QUEUED });

  const after = await staged();
  await Effect.runPromise(
    after.pool.requeue(before.pool.queued(), [anyWrite(mutationWrite(after.transport, SAVE))]),
  );
  const resent = Effect.runPromise(after.pool.resend);
  await after.settle();
  assert.equal(before.keys.length, 1);
  assert.deepEqual(after.keys, before.keys);
  assert.ok(after.saves[0]);
  Effect.runSync(Deferred.succeed(after.saves[0], RENAMED));
  await resent;
  assert.deepEqual(after.pool.queued(), []);
});

test("each mutation is sent under a UUIDv7 of its own, which sort in the order they were made", async () => {
  const { replica, keys, settle } = await staged();
  const save = (note: Note) => void Effect.runFork(sendMutation(replica, SAVE, note));
  const made = Array.from({ length: 20 }, (_, at) => ({ id: `a${at}`, name: "Triage" }));

  for (const note of made) save(note);
  await settle();

  const sent = keys.filter((key) => key !== undefined);
  assert.equal(new Set(sent).size, made.length);
  assert.deepEqual(sent, sent.toSorted());

  for (const key of sent) assert.match(key, UUIDV7);
});

test("a mutation held behind another is keyed when it is made, not when it is sent", async () => {
  const { replica, keys, saves, settle } = await staged();
  const save = (note: Note) => void Effect.runFork(sendMutation(replica, SAVE, note));
  save(TRIAGE);
  save(RENAMED);
  await settle();
  assert.equal(keys.length, 1);

  save({ id: "a2", name: "Billing" });
  await settle();
  assert.ok(saves[0]);
  await settle(Deferred.succeed(saves[0], TRIAGE));

  const [first, later, held] = keys;
  assert.ok(first && later && held);
  assert.deepEqual([first, later, held].toSorted(), [first, held, later]);
});

test("a query whose answer its schema refuses fails, and keeps the rows it had", async () => {
  const { replica, answer, settle } = await staged();
  const heard: QueryState<Note>[] = [];
  const stop = subscribeQuery(replica, LIST, FOLDER, (state) => heard.push(state));
  await settle();
  await answer({ notes: [TRIAGE] });
  await answer({ notes: "none" });
  stop();

  assert.deepEqual(heard, [
    { status: QUERY_STATUS.PENDING, data: undefined },
    { status: QUERY_STATUS.READY, data: [TRIAGE] },
    { status: QUERY_STATUS.FAILED, data: [TRIAGE] },
  ]);
});

test("a query asked with no input is read, whether or not it declares one", async () => {
  const { replica, asked, answer, settle } = await staged();
  const { input: _input, ...undeclared } = operations["notes.list"];
  const heard: QueryState<Note>[] = [];

  for (const operation of [undeclared, { ...undeclared, input: Schema.Undefined }]) {
    const all = replicaQuery({ operation, kind: NOTE, answer: ({ notes }) => ({ rows: notes }) });
    const stop = subscribeQuery(replica, all, undefined, (state) => heard.push(state));
    await settle();
    await answer({ notes: [TRIAGE] });
    stop();
  }

  const pending = { status: QUERY_STATUS.PENDING, data: undefined };
  const ready = { status: QUERY_STATUS.READY, data: [TRIAGE] };
  assert.deepEqual(heard, [pending, ready, pending, ready]);
  assert.deepEqual(asked, [undefined, undefined]);
});

test("a query whose stream closes before it answers fails, and one that answered stays ready", async () => {
  const { replica, settle } = await staged();
  const ends: QueryState<Note>[] = [];

  for (const live of [Stream.empty, Stream.succeed({ notes: [TRIAGE] })]) {
    const stop = subscribeQuery({ ...replica, live: () => live }, LIST, FOLDER, (state) => {
      ends.push(state);
    });

    await settle();
    stop();
  }

  assert.deepEqual(
    [...new Set(ends)].filter(({ status }) => status !== QUERY_STATUS.PENDING),
    [
      { status: QUERY_STATUS.FAILED, data: undefined },
      { status: QUERY_STATUS.READY, data: [TRIAGE] },
    ],
  );
});
