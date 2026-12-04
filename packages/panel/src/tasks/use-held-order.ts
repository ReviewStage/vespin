import { useLayoutEffect, useMemo, useRef } from "react";

const NO_PLACES: ReadonlyMap<string, never> = new Map<string, never>();

function samePlaces<P>(was: ReadonlyMap<string, P>, now: ReadonlyMap<string, P>): boolean {
  if (was.size !== now.size) return false;

  for (const [row, place] of now) if (was.get(row) !== place) return false;

  return true;
}

interface Held<V, P> {
  readonly view: V;
  readonly places: ReadonlyMap<string, P>;
}

export interface HeldOrder<V, P, L> {
  readonly sameOrder: (was: V, now: V) => boolean;
  readonly draw: (places: ReadonlyMap<string, P>, was: V | undefined) => L;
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
  const held = useRef<Held<V, P> | undefined>(undefined);
  const holding = shown && (pointer === undefined || pointer.over.current);
  const last = holding ? held.current : undefined;
  const places = last !== undefined && order.sameOrder(last.view, view) ? last.places : NO_PLACES;
  const was = last?.view;
  const { draw } = order;
  const drawn = useMemo(() => draw(places, was), [draw, places, was]);
  useLayoutEffect(() => {
    const now = order.placesOf(drawn, places);
    held.current = shown ? { view, places: samePlaces(places, now) ? places : now } : undefined;

    if (pointer !== undefined) pointer.heldBack.current = places.size > 0;

    return () => {
      held.current = undefined;
    };
  });

  return drawn;
}
