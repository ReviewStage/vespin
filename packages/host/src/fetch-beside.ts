import {
  type EntityPool,
  ephemeral,
  NOT_KEPT,
  type RowKind,
  type WriteDeclaration,
} from "@repo/sync";
import { Effect, type Scope } from "effect";
import type { AppHostRead } from "./app-state.js";

export type FetchedChange<Rows> = (rows: Rows) => Rows;

interface UnheldRow {
  readonly key: string;
}

export type FetchedKind<Rows> = RowKind<UnheldRow, FetchedChange<Rows>>;

export type FetchedWrite<Rows, Input, Answer> = WriteDeclaration<
  UnheldRow,
  FetchedChange<Rows>,
  Input,
  Answer
>;

type FetchedSlice<Rows> = Readonly<Record<string, AppHostRead<Rows>>>;

export function fetchedKind<Rows>(): FetchedKind<Rows> {
  return { key: (row) => row.key, drawn: () => undefined };
}

function heldAfter<Rows>(
  held: AppHostRead<Rows>,
  changes: readonly FetchedChange<Rows>[],
): AppHostRead<Rows> {
  const { rows } = held;

  if (rows === undefined) return held;
  const changed = changes.reduce<Rows>((was, change) => change(was), rows);

  return changed === rows ? held : { ...held, rows: changed };
}

function drawnSlice<Rows>(
  slice: FetchedSlice<Rows>,
  standing: readonly FetchedChange<Rows>[],
): FetchedSlice<Rows> {
  if (standing.length === 0) return slice;

  return Object.fromEntries(
    Object.entries(slice).map(([key, held]) => [key, heldAfter(held, standing)]),
  );
}

export function besidePool<Rows>(
  pool: EntityPool,
  kind: FetchedKind<Rows>,
  tell: (slice: FetchedSlice<Rows>) => void,
): Effect.Effect<(slice: FetchedSlice<Rows>) => void, never, Scope.Scope> {
  return Effect.gen(function* () {
    let told: FetchedSlice<Rows> | undefined;
    let standing: () => readonly FetchedChange<Rows>[] = () => [];

    const toldNow = () => {
      if (told !== undefined) tell(drawnSlice(told, standing()));
    };

    const writes = yield* pool.stand(kind, {
      kept: ephemeral(NOT_KEPT.HOLDER),
      redraw: () => Effect.sync(toldNow),
      confirmation: () => undefined,
      beside: { shows: () => true, take: () => undefined },
    });

    standing = writes.standing;

    return (slice) => {
      told = slice;
      toldNow();
    };
  });
}

export interface KeyedChange<Rows> {
  readonly key: string;
  readonly change: FetchedChange<Rows>;
}

export function drawnByKey<Rows>(
  slice: FetchedSlice<Rows>,
  standing: readonly KeyedChange<Rows>[],
): FetchedSlice<Rows> {
  if (standing.length === 0) return slice;

  return Object.fromEntries(
    Object.entries(slice).map(([key, held]) => [
      key,
      heldAfter(
        held,
        standing.flatMap((each) => (each.key === key ? [each.change] : [])),
      ),
    ]),
  );
}

export type KeyedFetchedKind<Rows> = RowKind<UnheldRow, KeyedChange<Rows>>;

export type KeyedFetchedWrite<Rows, Input, Answer> = WriteDeclaration<
  UnheldRow,
  KeyedChange<Rows>,
  Input,
  Answer
>;

export function keyedFetchedKind<Rows>(): KeyedFetchedKind<Rows> {
  return { key: (row) => row.key, drawn: () => undefined };
}

function besidePoolDrawn<Slice, Rows>(
  pool: EntityPool,
  kind: KeyedFetchedKind<Rows>,
  tell: (slice: Slice) => void,
  drawn: (slice: Slice, standing: readonly KeyedChange<Rows>[]) => Slice,
): Effect.Effect<(slice: Slice) => void, never, Scope.Scope> {
  return Effect.gen(function* () {
    let told: Slice | undefined;
    let standing: () => readonly KeyedChange<Rows>[] = () => [];

    const toldNow = () => {
      if (told !== undefined) tell(drawn(told, standing()));
    };

    const writes = yield* pool.stand(kind, {
      kept: ephemeral(NOT_KEPT.HOLDER),
      redraw: () => Effect.sync(toldNow),
      confirmation: () => undefined,
      beside: { shows: () => true, take: () => undefined },
    });

    standing = writes.standing;

    return (slice) => {
      told = slice;
      toldNow();
    };
  });
}

export function besidePoolByKey<Rows>(
  pool: EntityPool,
  kind: KeyedFetchedKind<Rows>,
  tell: (slice: FetchedSlice<Rows>) => void,
): Effect.Effect<(slice: FetchedSlice<Rows>) => void, never, Scope.Scope> {
  return besidePoolDrawn(pool, kind, tell, drawnByKey);
}

type NestedFetchedSlice<Rows> = Readonly<Record<string, FetchedSlice<Rows>>>;

export function besidePoolByInnerKey<Rows>(
  pool: EntityPool,
  kind: KeyedFetchedKind<Rows>,
  tell: (slice: NestedFetchedSlice<Rows>) => void,
): Effect.Effect<(slice: NestedFetchedSlice<Rows>) => void, never, Scope.Scope> {
  return besidePoolDrawn(pool, kind, tell, (slice, standing) =>
    standing.length === 0
      ? slice
      : Object.fromEntries(
          Object.entries(slice).map(([outer, inner]) => [outer, drawnByKey(inner, standing)]),
        ),
  );
}
