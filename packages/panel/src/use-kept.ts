import { Option, Schema, SchemaTransformation } from "effect";
import { useCallback, useEffect, useRef, useState } from "react";
import { forgetKept, readKept, readKeptOption, readKeptText, writeKept } from "./kept-storage.js";

/**
 * use-kept.ts -- a view choice this window remembers across launches (a fold, a filter, a sort, where a list stood scrolled), read and written through one hook.
 *
 * A view choice is this window's alone, so it is kept in the renderer's own
 * storage (`kept-storage.ts`) rather than on the account. Each is declared
 * once as a `KeptKey` (`keptKey`), beside the surface that keeps it, in an
 * `as const` set of its keys: the name it is kept under and the Schema its
 * value reads and writes through, so the value `useKept` answers is the
 * type the key was declared with. A key is one fixed name, never one put
 * together from an id: a choice kept for each task, or each group, is one
 * value kept under one key, a record or a list by that id.
 */

/** Where a view choice is kept, and how its value reads and writes there. */
export interface KeptKey<A> {
  /** The name it is kept under in the window's storage. */
  readonly name: string;
  readonly schema: Schema.Codec<A, string>;
}

/** A view choice's key: kept under `name`, its value read and written through `schema`. */
export function keptKey<A>(name: string, schema: Schema.Codec<A, string>): KeptKey<A> {
  return { name, schema };
}

/** A flag kept as the word `true` or `false`; any other word no longer reads, and the flag stands at its initial value. */
export const keptFlag = Schema.Literals(["true", "false"]).pipe(
  Schema.decodeTo(
    Schema.Boolean,
    SchemaTransformation.transform({
      decode: (kept) => kept === "true",
      encode: (flag) => (flag ? "true" : "false"),
    }),
  ),
);

/** The keys whose last write storage refused, so what a surface draws is newer than what storage holds, each with the text storage held then. */
const UNWRITTEN = new Map<string, string | null>();

/** The surfaces drawn now that hold each key, so a choice made in one is drawn in every other. */
const HOLDERS = new Map<string, Set<(kept: never) => void>>();

/**
 * The choice kept under `key`, or `initial` where none was kept, it no
 * longer reads, or storage refuses the read; the door that chooses another
 * and keeps it; and the door that changes the choice over what is kept now.
 * Note that it is read once, as the surface is first drawn, so a surface
 * drawn again after it went opens at the choice it last kept; that a choice
 * made through any surface holding the same key is drawn at once in every
 * other; that the doors are the same doors across draws, so a row handed
 * one draws again only when the choice does; and that `change` hands its
 * function what storage holds now, so another window's choice for another
 * id of a record is kept over this one's own, and an answer that is what it
 * was handed keeps and says nothing.
 */
export function useKept<A>(
  key: KeptKey<A>,
  initial: A,
): readonly [A, (next: A) => void, (change: (kept: A) => A) => void] {
  return useKeptHeld(key, initial, false);
}

/**
 * The choice kept under `key`, as `useKept` answers it, drawn again as
 * another window of this origin (a second tab, another of the desktop's
 * windows) keeps one under it: for a choice that is the device's rather
 * than the window's, such as a fold, so a press here acts on the choice
 * standing rather than on one another window has since changed.
 */
export function useKeptFollowed<A>(
  key: KeptKey<A>,
  initial: A,
): readonly [A, (next: A) => void, (change: (kept: A) => A) => void] {
  return useKeptHeld(key, initial, true);
}

/** `useKept`, following what another window keeps under `key` where `follows`. */
function useKeptHeld<A>(
  key: KeptKey<A>,
  initial: A,
  follows: boolean,
): readonly [A, (next: A) => void, (change: (kept: A) => A) => void] {
  const [value, setValue] = useState<A>(() => readKept(key.name, key.schema, initial));
  // What this surface draws, for the doors, which outlive a draw.
  const drawn = useRef(value);
  useEffect(() => {
    const held = (next: A) => {
      drawn.current = next;
      setValue(next);
    };

    const holders = HOLDERS.get(key.name) ?? new Set();
    holders.add(held);
    HOLDERS.set(key.name, holders);

    // Note that a surface drawn again after it stood hidden (a page kept under React's `Activity`) heard nothing while it was, so it reads what is kept now, unless storage refused the last write, whose choice it already draws.
    if (!UNWRITTEN.has(key.name)) {
      const kept = readKept(key.name, key.schema, drawn.current);

      if (Schema.encodeSync(key.schema)(kept) !== Schema.encodeSync(key.schema)(drawn.current)) {
        held(kept);
      }
    }

    return () => {
      holders.delete(held);
    };
  }, [key.name]);

  // The value drawn before any was kept, for a key another window let go.
  const unkept = useRef(initial);

  // Note that storage tells a window only of what another window kept, never of its own writes, so a choice is drawn here once.
  useEffect(() => {
    if (!follows) return;

    const heard = (event: StorageEvent) => {
      if (event.key !== null && event.key !== key.name) return;
      const next = readKept(key.name, key.schema, unkept.current);
      drawn.current = next;
      setValue(next);
    };

    window.addEventListener("storage", heard);

    return () => window.removeEventListener("storage", heard);
  }, [follows, key]);

  const choose = useCallback(
    (next: A) => {
      drawn.current = next;
      setValue(next);

      if (writeKept(key.name, key.schema, next)) UNWRITTEN.delete(key.name);
      else UNWRITTEN.set(key.name, readKeptText(key.name));

      for (const holder of HOLDERS.get(key.name) ?? []) {
        // SAFETY: what a holder is told was kept through this key's own schema, so it is this key's type.
        (holder as (kept: A) => void)(next);
      }
    },
    [key],
  );

  const change = useCallback(
    (changed: (kept: A) => A) => {
      // Note that where storage refused the last write, the choice drawn is newer than the one it holds, so it is changed instead, unless another window has kept one since.
      const refused = UNWRITTEN.has(key.name) && UNWRITTEN.get(key.name) === readKeptText(key.name);
      const was = refused ? drawn.current : readKept(key.name, key.schema, drawn.current);
      const next = changed(was);

      if (!Object.is(next, was)) choose(next);
    },
    [key, choose],
  );

  return [value, choose, change];
}

/**
 * What an earlier build kept under `key` for a choice that has since moved
 * onto the account (`view-choices.ts`), read once as the surface is first
 * drawn, none where nothing reads; and the door that forgets it here, after
 * which it answers none.
 */
export function useKeptLeaving<A>(key: KeptKey<A>): readonly [A | undefined, () => void] {
  const [left, setLeft] = useState(() =>
    Option.getOrUndefined(readKeptOption(key.name, key.schema)),
  );

  const forget = useCallback(() => {
    forgetKept(key.name);
    setLeft(undefined);
  }, [key.name]);

  return [left, forget];
}

/** Whether a choice this build reads is kept under `key` now, such as one another window kept since a surface was drawn. */
export function isKept<A>(key: KeptKey<A>): boolean {
  return Option.isSome(readKeptOption(key.name, key.schema));
}
