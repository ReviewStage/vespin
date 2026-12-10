import { useLayoutEffect, useRef } from "react";

const NO_PLACES: ReadonlyMap<string, never> = new Map<string, never>();

function samePlaces<P>(was: ReadonlyMap<string, P>, now: ReadonlyMap<string, P>): boolean {
  if (was.size !== now.size) return false;

  for (const [row, place] of now) if (was.get(row) !== place) return false;

  return true;
}

interface Held<V, P, L> {
  readonly view: V;
  readonly places: ReadonlyMap<string, P>;
  readonly from: L | undefined;
}

interface Drawn<P, L> {
  readonly inputs: readonly unknown[];
  readonly places: ReadonlyMap<string, P>;
  readonly drawn: L;
}

function sameInputs(was: readonly unknown[], now: readonly unknown[]): boolean {
  return was.length === now.length && was.every((input, at) => Object.is(input, now[at]));
}

export interface HeldOrder<V, P, L> {
  readonly sameOrder: (was: V, now: V) => boolean;
  readonly inputs: readonly unknown[];
  readonly draw: (places: ReadonlyMap<string, P>) => L;
  readonly placesOf: (drawn: L, held: ReadonlyMap<string, P>) => ReadonlyMap<string, P>;
}

export interface PointerHold {
  readonly over: React.RefObject<boolean>;
  readonly heldBack: React.RefObject<boolean>;
  readonly onPointerEnter: () => void;
  readonly onPointerLeave: () => void;
}

export function useHeldOrder<V, P, L>(
  view: V,
  shown: boolean,
  order: HeldOrder<V, P, L>,
  pointer?: PointerHold,
): L {
  const held = useRef<Held<V, P, L> | undefined>(undefined);
  const made = useRef<Drawn<P, L> | undefined>(undefined);
  const holding = shown && (pointer === undefined || pointer.over.current);
  const last = holding ? held.current : undefined;
  const places = last !== undefined && order.sameOrder(last.view, view) ? last.places : NO_PLACES;
  const kept = made.current;

  const drawn =
    kept !== undefined &&
    sameInputs(kept.inputs, order.inputs) &&
    (kept.places === places || (last?.places === places && last.from === kept.drawn))
      ? kept.drawn
      : order.draw(places);

  useLayoutEffect(() => {
    made.current = { inputs: order.inputs, places, drawn };
    const now = order.placesOf(drawn, places);
    const whole = [...places.keys()].every((row) => now.has(row));
    held.current = shown
      ? { view, places: samePlaces(places, now) ? places : now, from: whole ? drawn : undefined }
      : undefined;

    if (pointer !== undefined) pointer.heldBack.current = places.size > 0;

    return () => {
      held.current = undefined;
    };
  });

  return drawn;
}
