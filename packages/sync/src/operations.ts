import type { UnparsedWireValue } from "@repo/wire";
import {
  type OPERATION_KIND,
  type Operation,
  OperationMismatch,
  type OperationTransport,
  operationCall,
} from "@repo/wire/operation";
import { Effect, Fiber, FiberSet, Result, Schema, type Scope, Stream } from "effect";
import type {
  Answered,
  EntityPool,
  HeldRows,
  RowKind,
  WriteDeclaration,
  Written,
} from "./entity-pool.js";
import { ephemeral, NOT_KEPT } from "./read-keeping.js";

type QueryOperation = Operation & { readonly kind: typeof OPERATION_KIND.QUERY };

type MutationOperation = Operation & { readonly kind: typeof OPERATION_KIND.MUTATION };

interface QueryAnswer<Row> {
  readonly rows: readonly Row[];
  readonly answered?: Answered;
}

export interface ReplicaQuery<Input, Output, Row extends object, Change> {
  readonly operation: QueryOperation & {
    readonly input?: Schema.Codec<Input, unknown>;
    readonly output: Schema.Codec<Output, unknown>;
  };
  readonly kind: RowKind<Row, Change>;
  readonly answer: (output: Output) => QueryAnswer<Row>;
  readonly adopts?: (row: Row, input: Input) => boolean;
}

export interface ReplicaMutation<Input, Output, Row extends object, Change> {
  readonly operation: MutationOperation & {
    readonly input: Schema.Codec<Input, unknown>;
    readonly output: Schema.Codec<Output, unknown>;
  };
  readonly kind: RowKind<Row, Change>;
  readonly keys: (input: Input) => readonly string[];
  readonly change: (input: Input) => Change;
  readonly taken?: (output: Output) => Change;
}

export function replicaQuery<Output, Row extends object, Change, Input = undefined>(
  query: ReplicaQuery<Input, Output, Row, Change>,
): ReplicaQuery<Input, Output, Row, Change> {
  return query;
}

export function replicaMutation<Input, Output, Row extends object, Change>(
  mutation: ReplicaMutation<Input, Output, Row, Change>,
): ReplicaMutation<Input, Output, Row, Change> {
  return mutation;
}

export const QUERY_STATUS = {
  PENDING: "pending",
  READY: "ready",
  FAILED: "failed",
} as const;

export type QueryState<Row> =
  | { readonly status: typeof QUERY_STATUS.PENDING; readonly data: undefined }
  | { readonly status: typeof QUERY_STATUS.READY; readonly data: readonly Row[] }
  | { readonly status: typeof QUERY_STATUS.FAILED; readonly data: readonly Row[] | undefined };

const NO_INPUT = "";

const PENDING = { status: QUERY_STATUS.PENDING, data: undefined } as const;

const UNREAD = { status: QUERY_STATUS.FAILED, data: undefined } as const;

export const MUTATION_STATUS = {
  DONE: "done",
  QUEUED: "queued",
  REFUSED: "refused",
} as const;

export type MutationAnswer<Output, Failure> =
  | { readonly status: typeof MUTATION_STATUS.DONE; readonly output: Output }
  | { readonly status: typeof MUTATION_STATUS.QUEUED }
  | {
      readonly status: typeof MUTATION_STATUS.REFUSED;
      readonly failure: Failure | OperationMismatch;
    };

export interface TransportFailure {
  readonly unanswered: boolean;
}

interface OperationReplicaOptions<Failure extends TransportFailure> {
  readonly transport: OperationTransport<Failure, never>;
  readonly pool: EntityPool;
  readonly live: (
    operation: QueryOperation,
    input: UnparsedWireValue,
  ) => Stream.Stream<unknown, Failure>;
}

interface SharedQuery {
  state: QueryState<unknown>;
  readonly heard: Set<() => void>;
  end: () => void;
}

type SharedQueries = Map<string, SharedQuery>;

export interface OperationReplica<Failure extends TransportFailure>
  extends OperationReplicaOptions<Failure> {
  readonly fork: (effect: Effect.Effect<void>) => Fiber.Fiber<void>;
  readonly shared: WeakMap<object, SharedQueries>;
}

export function operationReplica<Failure extends TransportFailure>(
  options: OperationReplicaOptions<Failure>,
): Effect.Effect<OperationReplica<Failure>, never, Scope.Scope> {
  return Effect.map(FiberSet.makeRuntime<never, void, never>(), (fork) => ({
    ...options,
    fork,
    shared: new WeakMap(),
  }));
}

export function queryKey<Input, Output, Row extends object, Change>(
  { operation }: ReplicaQuery<Input, Output, Row, Change>,
  input: Input,
): string | undefined {
  return Result.getOrUndefined(
    Result.map(Schema.encodeUnknownResult(operation.input ?? Schema.Undefined)(input), (encoded) =>
      encoded === undefined ? NO_INPUT : JSON.stringify(encoded),
    ),
  );
}

export function queryState<
  Input,
  Output,
  Row extends object,
  Change,
  Failure extends TransportFailure,
>(
  replica: OperationReplica<Failure>,
  query: ReplicaQuery<Input, Output, Row, Change>,
  key: string | undefined,
): QueryState<Row> {
  if (key === undefined) return UNREAD;

  // SAFETY: a shared query is held under its own declaration, whose rows alone it draws.
  return (replica.shared.get(query)?.get(key)?.state ?? PENDING) as QueryState<Row>;
}

function followed<Input, Output, Row extends object, Change, Failure extends TransportFailure>(
  { pool, live }: OperationReplica<Failure>,
  query: ReplicaQuery<Input, Output, Row, Change>,
  key: string,
  moved: (state: QueryState<Row>) => void,
): Effect.Effect<void> {
  const { operation, adopts } = query;
  let status: QueryState<Row>["status"] = QUERY_STATUS.PENDING;

  return Effect.gen(function* () {
    // SAFETY: a key is the JSON its query's input encoded to.
    const wire = key === NO_INPUT ? undefined : (JSON.parse(key) as UnparsedWireValue);

    const decoded = yield* Effect.orDie(
      Schema.decodeUnknownEffect(operation.input ?? Schema.Undefined)(wire),
    );

    // SAFETY: a query that declares no input is asked with none.
    const input = decoded as Input;

    const draw = Effect.sync(() => {
      if (status !== QUERY_STATUS.PENDING) moved({ status, data: held.rows() });
    });

    const held: HeldRows<Row, Change> = yield* pool.stand(query.kind, {
      redraw: () => draw,
      confirmation: () => undefined,
      kept: ephemeral(NOT_KEPT.NO_STORE),
      ...(adopts === undefined ? undefined : { adopts: (row: Row) => adopts(row, input) }),
    });

    const decode = Schema.decodeUnknownEffect(operation.output);

    yield* live(operation, wire).pipe(
      Stream.runForEach((answer) =>
        Effect.gen(function* () {
          const { rows, answered } = query.answer(yield* decode(answer));
          yield* held.answer(rows, answered);
          status = QUERY_STATUS.READY;
          yield* draw;
        }),
      ),
      Effect.andThen(
        Effect.sync(() => {
          if (status === QUERY_STATUS.PENDING) moved(UNREAD);
        }),
      ),
      Effect.catch(() =>
        Effect.suspend(() => {
          if (status === QUERY_STATUS.PENDING) {
            return Effect.sync(() => moved(UNREAD));
          }

          status = QUERY_STATUS.FAILED;

          return draw;
        }),
      ),
    );

    return yield* Effect.never;
  }).pipe(Effect.scoped);
}

function sharedQuery<Input, Output, Row extends object, Change, Failure extends TransportFailure>(
  replica: OperationReplica<Failure>,
  query: ReplicaQuery<Input, Output, Row, Change>,
  key: string,
): SharedQuery {
  const queries: SharedQueries = replica.shared.get(query) ?? new Map();
  replica.shared.set(query, queries);
  const standing = queries.get(key);

  if (standing !== undefined) return standing;
  const heard = new Set<() => void>();
  const shared: SharedQuery = { state: PENDING, heard, end: () => undefined };
  queries.set(key, shared);

  const fiber = replica.fork(
    followed(replica, query, key, (state) => {
      shared.state = state;

      for (const listener of heard) listener();
    }),
  );

  shared.end = () => {
    queries.delete(key);
    replica.fork(Fiber.interrupt(fiber));
  };

  return shared;
}

export function listenQuery<
  Input,
  Output,
  Row extends object,
  Change,
  Failure extends TransportFailure,
>(
  replica: OperationReplica<Failure>,
  query: ReplicaQuery<Input, Output, Row, Change>,
  key: string | undefined,
  heard: () => void,
): () => void {
  if (key === undefined) return () => undefined;
  const shared = sharedQuery(replica, query, key);
  const listener = () => heard();
  shared.heard.add(listener);

  return () => {
    if (shared.heard.delete(listener) && shared.heard.size === 0) shared.end();
  };
}

export function subscribeQuery<
  Input,
  Output,
  Row extends object,
  Change,
  Failure extends TransportFailure,
>(
  replica: OperationReplica<Failure>,
  query: ReplicaQuery<Input, Output, Row, Change>,
  input: Input,
  heard: (state: QueryState<Row>) => void,
): () => void {
  const key = queryKey(query, input);
  const tell = () => heard(queryState(replica, query, key));
  const stop = listenQuery(replica, query, key, tell);
  tell();

  return stop;
}

export function mutationWrite<
  Input,
  Output,
  Row extends object,
  Change,
  Failure extends TransportFailure,
>(
  transport: OperationTransport<Failure, never>,
  { operation, kind, keys, change, taken }: ReplicaMutation<Input, Output, Row, Change>,
): WriteDeclaration<Row, Change, Input, MutationAnswer<Output, Failure>> {
  const call = operationCall(operation, transport);

  return {
    kind,
    keys,
    change,
    send: (input, { key }) =>
      Effect.match(call(input, key === undefined ? {} : { idempotencyKey: key }), {
        onFailure: (failure) => ({
          refused: { status: MUTATION_STATUS.REFUSED, failure },
          ...(!(failure instanceof OperationMismatch) && failure.unanswered
            ? { unanswered: true as const }
            : undefined),
        }),
        onSuccess: (output): Written<Change, MutationAnswer<Output, Failure>> => ({
          answer: { status: MUTATION_STATUS.DONE, output },
          txid: undefined,
          ...(taken === undefined ? undefined : { taken: taken(output) }),
        }),
      }),
    queue: {
      name: operation.name,
      input: operation.input,
      queued: () => ({ status: MUTATION_STATUS.QUEUED }),
    },
  };
}

export function sendMutation<
  Input,
  Output,
  Row extends object,
  Change,
  Failure extends TransportFailure,
>(
  replica: OperationReplica<Failure>,
  mutation: ReplicaMutation<Input, Output, Row, Change>,
  input: Input,
): Effect.Effect<MutationAnswer<Output, Failure>> {
  return replica.pool.write(mutationWrite(replica.transport, mutation), input);
}
