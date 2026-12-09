import { Option, Schema, SchemaTransformation } from "effect";
import { useCallback, useEffect, useRef, useState } from "react";
import { forgetKept, readKept, readKeptOption, readKeptText, writeKept } from "./kept-storage.js";

export interface KeptKey<A> {
  readonly name: string;
  readonly schema: Schema.Codec<A, string>;
}

export function keptKey<A>(name: string, schema: Schema.Codec<A, string>): KeptKey<A> {
  return { name, schema };
}

export const keptFlag = Schema.Literals(["true", "false"]).pipe(
  Schema.decodeTo(
    Schema.Boolean,
    SchemaTransformation.transform({
      decode: (kept) => kept === "true",
      encode: (flag) => (flag ? "true" : "false"),
    }),
  ),
);

const UNWRITTEN = new Map<string, string | null>();

const HOLDERS = new Map<string, Set<(kept: never) => void>>();

export function keptNow<A>(key: KeptKey<A>, initial: A): A {
  return readKept(key.name, key.schema, initial);
}

export function useKept<A>(
  key: KeptKey<A>,
  initial: A,
): readonly [A, (next: A) => void, (change: (kept: A) => A) => void] {
  return useKeptHeld(key, initial, false);
}

export function useKeptFollowed<A>(
  key: KeptKey<A>,
  initial: A,
): readonly [A, (next: A) => void, (change: (kept: A) => A) => void] {
  return useKeptHeld(key, initial, true);
}

function useKeptHeld<A>(
  key: KeptKey<A>,
  initial: A,
  follows: boolean,
): readonly [A, (next: A) => void, (change: (kept: A) => A) => void] {
  const [value, setValue] = useState<A>(() => readKept(key.name, key.schema, initial));
  const drawn = useRef(value);
  useEffect(() => {
    const held = (next: A) => {
      drawn.current = next;
      setValue(next);
    };

    const holders = HOLDERS.get(key.name) ?? new Set();
    holders.add(held);
    HOLDERS.set(key.name, holders);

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

  const unkept = useRef(initial);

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
      const refused = UNWRITTEN.has(key.name) && UNWRITTEN.get(key.name) === readKeptText(key.name);
      const was = refused ? drawn.current : readKept(key.name, key.schema, drawn.current);
      const next = changed(was);

      if (!Object.is(next, was)) choose(next);
    },
    [key, choose],
  );

  return [value, choose, change];
}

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

export function isKept<A>(key: KeptKey<A>): boolean {
  return Option.isSome(readKeptOption(key.name, key.schema));
}
