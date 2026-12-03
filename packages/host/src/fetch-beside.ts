/**
 * fetch-beside.ts -- a fetched read stood beside the sync engine's pool, so a write declared on its kind is drawn over what the read tells the moment it is asked, and taken back where the service refuses it.
 *
 * A fetched read (`heldFetch`) holds one answer whole for each account,
 * never rows by key, so it holds none of the pool's rows: it stands beside
 * the pool (`PoolRead.beside`) for the composer's scope, and every change
 * standing over its kind is drawn over each answer it tells, oldest first.
 * A write here answers no transaction, so it stands until the service
 * answers it; a write whose answer is the whole read lays that answer
 * (`HeldFetch.answered`) before it answers, so as it stands down the read
 * already tells what the service said, and nothing is taken in its place.
 */

import {
  type EntityPool,
  ephemeral,
  NOT_KEPT,
  type RowKind,
  type WriteDeclaration,
} from "@repo/sync";
import { Effect, type Scope } from "effect";
import type { AppHostRead } from "./app-state.js";

/** A change to a fetched read's whole answer, drawn over it while its write stands. */
export type FetchedChange<Rows> = (rows: Rows) => Rows;

/** The pool's row of a kind beside it, which no read ever answers. */
interface UnheldRow {
  readonly key: string;
}

/** A kind a fetched read stands beside, whose every change is drawn over the read's whole answer. */
export type FetchedKind<Rows> = RowKind<UnheldRow, FetchedChange<Rows>>;

/** A write declared on a kind a fetched read stands beside. */
export type FetchedWrite<Rows, Input, Answer> = WriteDeclaration<
  UnheldRow,
  FetchedChange<Rows>,
  Input,
  Answer
>;

/** A fetched read's slice: each account's answer as the windows draw it. */
type FetchedSlice<Rows> = Readonly<Record<string, AppHostRead<Rows>>>;

/** A kind for a fetched read to stand beside; each read declares its own, once. */
export function fetchedKind<Rows>(): FetchedKind<Rows> {
  return { key: (row) => row.key, drawn: () => undefined };
}

/** `slice` with every change of `standing` drawn over each answer it holds, in order. */
function drawnSlice<Rows>(
  slice: FetchedSlice<Rows>,
  standing: readonly FetchedChange<Rows>[],
): FetchedSlice<Rows> {
  if (standing.length === 0) return slice;

  return Object.fromEntries(
    Object.entries(slice).map(([key, held]): [string, AppHostRead<Rows>] => {
      const { rows } = held;

      if (rows === undefined) return [key, held];

      return [key, { ...held, rows: standing.reduce<Rows>((was, change) => change(was), rows) }];
    }),
  );
}

/**
 * Stands beside `kind` on `pool` for the caller's scope, answering the
 * `tell` a fetched read is handed: it tells `tell` each slice the read
 * tells with the writes standing drawn over it, and again as a write is
 * asked or stands down.
 */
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
      // Note that the read's own answer is laid by the write before it answers, so nothing is taken in its place.
      beside: { shows: () => true, take: () => undefined },
    });

    standing = writes.standing;

    return (slice) => {
      told = slice;
      toldNow();
    };
  });
}

/** A change to one key's answer of a fetched read keyed by more than the account, such as a workspace's: drawn over that key's answer alone. */
export interface KeyedChange<Rows> {
  readonly key: string;
  readonly change: FetchedChange<Rows>;
}

/** A kind a fetched read keyed by more than the account stands beside, each change drawn over the answer of the key it names. */
export type KeyedFetchedKind<Rows> = RowKind<UnheldRow, KeyedChange<Rows>>;

/** A write declared on a kind a keyed fetched read stands beside. */
export type KeyedFetchedWrite<Rows, Input, Answer> = WriteDeclaration<
  UnheldRow,
  KeyedChange<Rows>,
  Input,
  Answer
>;

/** A kind for a keyed fetched read to stand beside; each read declares its own, once. */
export function keyedFetchedKind<Rows>(): KeyedFetchedKind<Rows> {
  return { key: (row) => row.key, drawn: () => undefined };
}

/**
 * `besidePool` for a read keyed by more than the account: each change
 * standing is drawn over the answer of the key it names alone, oldest first,
 * so a write to one workspace never draws over another's.
 */
export function besidePoolByKey<Rows>(
  pool: EntityPool,
  kind: KeyedFetchedKind<Rows>,
  tell: (slice: FetchedSlice<Rows>) => void,
): Effect.Effect<(slice: FetchedSlice<Rows>) => void, never, Scope.Scope> {
  return Effect.gen(function* () {
    let told: FetchedSlice<Rows> | undefined;
    let standing: () => readonly KeyedChange<Rows>[] = () => [];

    const toldNow = () => {
      if (told === undefined) return;
      const changes = standing();

      if (changes.length === 0) {
        tell(told);

        return;
      }

      tell(
        Object.fromEntries(
          Object.entries(told).map(([key, held]): [string, AppHostRead<Rows>] => [
            key,
            drawnSlice(
              { [key]: held },
              changes.filter((each) => each.key === key).map((each) => each.change),
            )[key] ?? held,
          ]),
        ),
      );
    };

    const writes = yield* pool.stand(kind, {
      kept: ephemeral(NOT_KEPT.HOLDER),
      redraw: () => Effect.sync(toldNow),
      confirmation: () => undefined,
      // Note that the read's own answer is laid by the write before it answers, so nothing is taken in its place.
      beside: { shows: () => true, take: () => undefined },
    });

    standing = writes.standing;

    return (slice) => {
      told = slice;
      toldNow();
    };
  });
}
