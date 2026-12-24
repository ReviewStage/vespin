import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import type { SplitTab } from "./split-route.js";

const picked = new Map<SplitTab, string>();

const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

function told(): void {
  for (const listener of listeners) listener();
}

export function pickOf(tab: SplitTab): string | undefined {
  return picked.get(tab);
}

export function keepPick(tab: SplitTab, id: string | undefined): void {
  if (picked.get(tab) === id) return;

  if (id === undefined) picked.delete(tab);
  else picked.set(tab, id);

  told();
}

export function useSplitPicked(tab: SplitTab): string | undefined {
  return useSyncExternalStore(subscribe, () => picked.get(tab));
}

export function useSplitPicksSignOut(signedIn: boolean): void {
  useEffect(() => {
    if (signedIn) return;
    picked.clear();
    told();
  }, [signedIn]);
}

type TransitionEnd = { readonly data: { readonly closing: boolean } };

export type ArrivingNavigation = {
  readonly addListener: (
    type: "transitionEnd",
    listener: (event: TransitionEnd) => void,
  ) => () => void;
};

export type UseNextArrivalResult = {
  readonly wait: (arrived: () => void) => void;
  readonly drop: () => void;
};

export function useNextArrival(navigation: ArrivingNavigation): UseNextArrivalResult {
  const pending = useRef<(() => void) | undefined>(undefined);

  const drop = useCallback(() => {
    pending.current?.();
    pending.current = undefined;
  }, []);

  const wait = useCallback(
    (arrived: () => void) => {
      drop();
      pending.current = navigation.addListener("transitionEnd", (event) => {
        if (event.data.closing) return;
        drop();
        arrived();
      });
    },
    [drop, navigation],
  );

  useEffect(() => drop, [drop]);

  return { wait, drop };
}
