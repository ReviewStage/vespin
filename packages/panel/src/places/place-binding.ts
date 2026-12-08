import { type RouterHistory, useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { RoutedPlace } from "./routed-places.js";

export const PLACE_BINDING = {
  NONE: "none",
  TASK: "task",
  KEPT: "kept",
} as const;

export type PlaceBinding = (typeof PLACE_BINDING)[keyof typeof PLACE_BINDING];

interface BindingReading {
  readonly place: RoutedPlace | undefined;
  readonly task: string | undefined;
  readonly page: string | undefined;
  readonly bound: string | undefined;
}

const BINDING_MOVE = {
  STAY: "stay",
  UNBIND: "unbind",
  SELECT: "select",
  TO_BOUND: "to-bound",
  TO_UNBOUND: "to-unbound",
} as const;

type BindingMove = (typeof BINDING_MOVE)[keyof typeof BINDING_MOVE];

function bindingOf(place: RoutedPlace | undefined): PlaceBinding {
  return place?.binding ?? PLACE_BINDING.TASK;
}

function holdsNone(place: RoutedPlace | undefined): boolean {
  return bindingOf(place) === PLACE_BINDING.NONE;
}

function holdsTask(place: RoutedPlace | undefined): boolean {
  return bindingOf(place) === PLACE_BINDING.TASK;
}

function arrived(before: BindingReading, now: BindingReading): boolean {
  return now.place !== before.place || now.task !== before.task || now.page !== before.page;
}

function bindingMove(before: BindingReading, now: BindingReading): BindingMove {
  if (now.place !== before.place && holdsNone(now.place)) {
    return now.bound === undefined ? BINDING_MOVE.STAY : BINDING_MOVE.UNBIND;
  }

  if (arrived(before, now) && holdsTask(now.place) && now.task !== undefined) {
    return now.task === now.bound ? BINDING_MOVE.STAY : BINDING_MOVE.SELECT;
  }

  if (now.bound === before.bound) return BINDING_MOVE.STAY;

  if (now.bound !== undefined && holdsNone(now.place)) return BINDING_MOVE.TO_BOUND;

  if (now.bound !== undefined && holdsTask(now.place) && now.task !== undefined) {
    return now.task === now.bound ? BINDING_MOVE.STAY : BINDING_MOVE.TO_BOUND;
  }

  if (now.bound === undefined && holdsTask(now.place)) return BINDING_MOVE.TO_UNBOUND;

  return BINDING_MOVE.STAY;
}

function firstMove(now: BindingReading): BindingMove {
  if (now.bound === undefined && holdsTask(now.place) && now.task !== undefined) {
    return BINDING_MOVE.SELECT;
  }

  return bindingMove({ ...now, bound: undefined }, now);
}

interface Arrivals {
  count: number;
  following: { readonly binding: PlaceBinding; readonly task: string | undefined } | undefined;
}

const arrivalsBeside = new WeakMap<RouterHistory, Arrivals>();

function arrivalsOf(history: RouterHistory): Arrivals {
  const kept = arrivalsBeside.get(history);

  if (kept !== undefined) return kept;
  const made: Arrivals = { count: 0, following: undefined };
  arrivalsBeside.set(history, made);

  return made;
}

function countArrival(counted: Arrivals, before: BindingReading, now: BindingReading): void {
  if (!arrived(before, now)) return;
  const { following } = counted;
  counted.following = undefined;

  if (following?.binding === bindingOf(now.place) && following.task === now.task) return;
  counted.count += 1;
}

export function usePlaceArrivals(): () => number {
  const { history } = useRouter();

  return useCallback(() => arrivalsOf(history).count, [history]);
}

export interface PlaceBindingInput {
  readonly known: boolean;
  readonly place: RoutedPlace | undefined;
  readonly task: string | undefined;
  readonly page: string | undefined;
  readonly bound: string | undefined;
  readonly onUnbind: () => void;
  readonly onSelect: (taskId: string) => void;
  readonly onToBound: () => void;
  readonly onToUnbound: () => void;
}

export function usePlaceBinding(input: PlaceBindingInput): void {
  const { known, place, task, page, bound } = input;
  const { history } = useRouter();
  const doors = useRef(input);
  doors.current = input;
  const read = useRef<BindingReading | undefined>(undefined);
  useEffect(() => {
    if (!known) {
      read.current = undefined;

      return;
    }

    const now = { place, task, page, bound };
    const before = read.current;
    read.current = now;
    const counted = arrivalsOf(history);

    if (before !== undefined) countArrival(counted, before, now);

    switch (before === undefined ? firstMove(now) : bindingMove(before, now)) {
      case BINDING_MOVE.UNBIND:
        doors.current.onUnbind();

        return;
      case BINDING_MOVE.SELECT:
        if (task !== undefined) doors.current.onSelect(task);

        return;
      case BINDING_MOVE.TO_BOUND:
        counted.following = { binding: PLACE_BINDING.TASK, task: bound };
        doors.current.onToBound();

        return;
      case BINDING_MOVE.TO_UNBOUND:
        counted.following = { binding: PLACE_BINDING.NONE, task: undefined };
        doors.current.onToUnbound();

        return;
      case BINDING_MOVE.STAY:
        return;
    }
  }, [known, place, task, page, bound, history]);
}

interface TaskAsk {
  readonly taskId: string | undefined;
  readonly over: string | undefined;
  readonly passing: readonly (string | undefined)[];
  readonly ticket: object;
}

export interface TaskAsking {
  readonly boundFor: string | undefined;
  readonly ask: (taskId: string | undefined) => () => void;
  readonly boundNow: (taskId: string) => boolean;
  readonly boundForNow: () => string | undefined;
}

function askOver(made: TaskAsk | undefined, open: string | undefined): TaskAsk | undefined {
  if (made === undefined || made.over === open) return made;
  const at = made.passing.indexOf(open);

  return at === -1 ? undefined : { ...made, over: open, passing: made.passing.slice(at + 1) };
}

export function useTaskAsk(open: string | undefined): TaskAsking {
  const [asked, setAsked] = useState<TaskAsk | undefined>(undefined);
  const latest = useRef<TaskAsk | undefined>(undefined);

  if (asked !== undefined && asked.over !== open) setAsked(askOver(asked, open));
  useLayoutEffect(() => {
    latest.current = askOver(latest.current, open);
  }, [open]);
  const carried = askOver(asked, open);
  const boundFor = carried === undefined ? open : carried.taskId;
  const openNow = useRef(open);
  openNow.current = open;

  const ask = useCallback((taskId: string | undefined) => {
    const prior = askOver(latest.current, openNow.current);
    const ticket = {};

    const made: TaskAsk = {
      taskId,
      over: openNow.current,
      passing: prior === undefined ? [] : [...prior.passing, prior.taskId],
      ticket,
    };

    latest.current = made;
    setAsked(made);

    return () => {
      if (latest.current?.ticket === ticket) latest.current = undefined;
      setAsked((held) => (held?.ticket === ticket ? undefined : held));
    };
  }, []);

  const boundForNow = useCallback(() => {
    const made = askOver(latest.current, openNow.current);

    return made === undefined ? openNow.current : made.taskId;
  }, []);

  const boundNow = useCallback((taskId: string) => boundForNow() === taskId, [boundForNow]);

  return { boundFor, ask, boundNow, boundForNow };
}
