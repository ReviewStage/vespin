import { useWindowSizeClass, WINDOW_SIZE_CLASS } from "@repo/ui-native";
import { useEffect, useSyncExternalStore } from "react";
import { Platform, useWindowDimensions } from "react-native";

export const APP_SIDEBAR = Platform.OS === "ios" && Platform.isPad;

type Choice = { readonly landscape: boolean; readonly shown: boolean };

let held: Choice | undefined;

const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

function choose(choice: Choice | undefined): void {
  held = choice;

  for (const listener of listeners) listener();
}

type UseSidebarShownResult = {
  readonly shown: boolean;
  readonly setShown: (shown: boolean) => void;
  readonly toggle: () => void;
};

export function useSidebarShown(): UseSidebarShownResult {
  const { width, height } = useWindowDimensions();
  const landscape = width > height;
  const choice = useSyncExternalStore(subscribe, () => held);
  const shown = choice?.landscape === landscape ? choice.shown : true;
  const setShown = (next: boolean) => choose({ landscape, shown: next });

  return { shown, setShown, toggle: () => setShown(!shown) };
}

export function useSidebarChoiceLapse(): void {
  const compact = useWindowSizeClass() === WINDOW_SIZE_CLASS.COMPACT;

  useEffect(() => {
    if (compact && held !== undefined) choose(undefined);
  }, [compact]);
}
