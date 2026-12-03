import { useSyncExternalStore } from "react";

export interface ChangeSignal {
  readonly subscribe: (listener: () => void) => () => void;
  readonly tell: () => void;
}

export interface HeldValue<T> extends ChangeSignal {
  readonly read: () => T;
  readonly set: (next: T) => void;
}

type Readable<T> = Pick<HeldValue<T>, "subscribe" | "read">;

export function changeSignal(): ChangeSignal {
  const listeners = new Set<() => void>();

  return {
    subscribe: (listener) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    tell: () => {
      for (const listener of listeners) listener();
    },
  };
}

export function heldValue<T>(initial: T): HeldValue<T> {
  const signal = changeSignal();
  let held = initial;

  return {
    ...signal,
    read: () => held,
    set: (next) => {
      held = next;
      signal.tell();
    },
  };
}

export function useHeldValue<T>(value: Readable<T>): T;
export function useHeldValue<T, S>(value: Readable<T>, select: (held: T) => S): S;
export function useHeldValue<T, S>(value: Readable<T>, select?: (held: T) => S): T | S {
  return useSyncExternalStore(value.subscribe, () =>
    select === undefined ? value.read() : select(value.read()),
  );
}
