import {
  EVERYONES,
  INBOX_WHOSE,
  type InboxAnyHolder,
  type InboxGroup,
  type InboxListView,
  type InboxPlace,
  type InboxRun,
  type InboxWhose,
  inboxList,
  inboxPlaces,
  listedItems,
  NO_PLACES,
} from "@repo/features/inbox-list-model";
import { useCallback, useLayoutEffect, useReducer, useRef } from "react";
import { type HeldOrder, useHeldOrder } from "./use-held-order.js";

type InboxFilter = Omit<Parameters<typeof inboxList>[1], "chosen" | "places">;

interface Drawn<Holder extends InboxAnyHolder> {
  readonly list: InboxListView<Holder>;
  readonly steps: InboxListView<Holder>;
  readonly kept: string | undefined;
  readonly heldBack: boolean;
}

interface DrawnFrom<Holder extends InboxAnyHolder> {
  readonly groups: readonly InboxGroup<Holder>[];
  readonly filter: InboxFilter;
  readonly chosen: string | undefined;
  readonly pointing: boolean;
  readonly shown: boolean;
}

const NO_RUNS: ReadonlySet<InboxRun> = new Set();

function heldPlaces(
  places: ReadonlyMap<string, InboxPlace>,
  chosen: string | undefined,
  pointing: boolean,
): ReadonlyMap<string, InboxPlace> {
  if (pointing) return places;
  const place = chosen === undefined ? undefined : places.get(chosen);

  return chosen === undefined || place === undefined ? NO_PLACES : new Map([[chosen, place]]);
}

function sameWhose(a: InboxWhose = EVERYONES, b: InboxWhose = EVERYONES): boolean {
  if (a.kind !== INBOX_WHOSE.PERSON || b.kind !== INBOX_WHOSE.PERSON) return a.kind === b.kind;

  return a.userId === b.userId;
}

function sameSearch(a: readonly string[] = [], b: readonly string[] = []): boolean {
  return a.length === b.length && a.every((word, at) => word === b[at]);
}

function sameFolds(
  a: ReadonlySet<InboxRun> = NO_RUNS,
  b: ReadonlySet<InboxRun> = NO_RUNS,
): boolean {
  return a.size === b.size && [...a].every((run) => b.has(run));
}

function sameScope(was: InboxFilter | undefined, now: InboxFilter): boolean {
  return (
    was !== undefined &&
    was.show === now.show &&
    was.readerId === now.readerId &&
    sameWhose(was.whose, now.whose) &&
    sameSearch(was.search?.tokens, now.search?.tokens)
  );
}

function sameOrder(was: InboxFilter | undefined, now: InboxFilter): boolean {
  return (
    was !== undefined &&
    sameScope(was, now) &&
    was.pinnedFirst === now.pinnedFirst &&
    sameFolds(was.folded, now.folded)
  );
}

function sameDraw(
  was: DrawnFrom<InboxAnyHolder> | undefined,
  now: DrawnFrom<InboxAnyHolder>,
): boolean {
  return (
    was !== undefined &&
    was.groups === now.groups &&
    sameOrder(was.filter, now.filter) &&
    was.chosen === now.chosen &&
    was.pointing === now.pointing &&
    was.shown === now.shown
  );
}

function holdsBack(
  list: InboxListView<InboxAnyHolder>,
  held: ReadonlyMap<string, InboxPlace>,
): boolean {
  if (held.size === 0) return false;

  for (const [id, now] of inboxPlaces(list, NO_PLACES)) {
    const place = held.get(id);

    if (place !== undefined && place.at !== now.at) return true;
  }

  return false;
}

type UseHeldInboxListResult<Holder extends InboxAnyHolder> = {
  readonly list: InboxListView<Holder>;
  readonly steps: InboxListView<Holder>;
  readonly onPointing: (pointing: boolean) => void;
};

export function useHeldInboxList<Holder extends InboxAnyHolder>(
  groups: readonly InboxGroup<Holder>[],
  filter: InboxFilter,
  chosen: string | undefined,
  shown: boolean,
): UseHeldInboxListResult<Holder> {
  const keptLast = useRef<string | undefined>(undefined);
  const pointer = useRef(false);
  const pointing = pointer.current;

  const last = useRef<{ readonly from: DrawnFrom<Holder>; readonly drawn: Drawn<Holder> }>(
    undefined,
  );

  const placed = useRef<{
    readonly drawn: Drawn<Holder>;
    readonly places: ReadonlyMap<string, InboxPlace>;
  }>(undefined);

  const [, redraw] = useReducer((count: number) => count + 1, 0);
  const from: DrawnFrom<Holder> = { groups, filter, chosen, pointing, shown };

  const order: HeldOrder<InboxFilter, InboxPlace, Drawn<Holder>> = {
    sameOrder,
    draw: (held, was) => {
      if (last.current !== undefined && sameDraw(last.current.from, from))
        return last.current.drawn;
      const places = heldPlaces(held, chosen, pointing);
      const matching = inboxList(groups, { ...filter, chosen: undefined, places });
      const listed = listedItems(matching).some(({ item }) => item.id === chosen);
      const chosenNow = last.current === undefined || last.current.from.chosen !== chosen;

      const kept =
        chosen !== undefined &&
        (listed ||
          chosenNow ||
          (keptLast.current === chosen && (was === undefined || sameScope(was, filter))))
          ? chosen
          : undefined;

      const list =
        kept === undefined || listed
          ? matching
          : inboxList(groups, { ...filter, chosen: kept, places });

      const steps = inboxList(groups, { ...filter, chosen, places });

      return { list, steps, kept, heldBack: pointing && holdsBack(list, places) };
    },
    placesOf: (drawn, held) => {
      if (placed.current?.drawn === drawn && placed.current.places === held) return held;
      const places = inboxPlaces(drawn.list, heldPlaces(held, chosen, pointing));
      placed.current = { drawn, places };

      return places;
    },
  };

  const drawn = useHeldOrder(filter, shown, order);
  useLayoutEffect(() => {
    keptLast.current = drawn.kept;
    last.current = { from, drawn };
  });

  const onPointing = useCallback((now: boolean) => {
    pointer.current = now;

    if (!now && last.current?.drawn.heldBack === true) redraw();
  }, []);

  return { list: drawn.list, steps: drawn.steps, onPointing };
}
