import { iosRouteOnTab, iosRouteTab } from "@repo/features/ios-app-links";
import { useWindowSizeClass, WINDOW_SIZE_CLASS } from "@repo/ui-native";
import {
  type NativeStackNavigationProp,
  useFocusEffect,
  useLocalSearchParams,
  useNavigation,
  useRouter,
} from "expo-router";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { lowerKeyboard } from "./native-interactions-module.js";
import { showPickedPage } from "./split-columns.js";
import { useOwnTab } from "./tab-route.js";

export const SPLIT_TAB = {
  INBOX: "/inbox",
  TASKS: "/tasks",
} as const;

export type SplitTab = (typeof SPLIT_TAB)[keyof typeof SPLIT_TAB];

export const STAYS_PAGE = { PARAM: "stays", PAGE: "page" } as const;

function itemRoute(tab: SplitTab, id: string): string {
  return iosRouteOnTab(`${tab}/${encodeURIComponent(id)}`, undefined);
}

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

const landings = new Map<SplitTab, string>();

function letLandingGo(tab: SplitTab): void {
  if (landings.delete(tab)) told();
}

function chosen(tab: SplitTab, id: string): void {
  if (landings.get(tab) === id) letLandingGo(tab);
}

const handings = new Map<SplitTab, number>();

export function useHandings(tab: SplitTab): number {
  return useSyncExternalStore(subscribe, () => handings.get(tab) ?? 0);
}

export function landOn(tab: SplitTab, id: string): void {
  landings.set(tab, id);
  told();
}

export function useLanded(tab: SplitTab): string | undefined {
  return useSyncExternalStore(subscribe, () => landings.get(tab));
}

function keepPick(tab: SplitTab, id: string | undefined): void {
  const landing = landings.get(tab);

  if (landing !== undefined && landing !== id) landings.delete(tab);

  if (picked.get(tab) === id) {
    if (landing !== landings.get(tab)) told();

    return;
  }

  if (id === undefined) picked.delete(tab);
  else picked.set(tab, id);

  told();
}

const rootPicks = new Map<SplitTab, (id: string) => void>();

export function usePickInPlace(tab: SplitTab): (id: string) => void {
  const router = useRouter();

  return useCallback(
    (id) => {
      const pick = rootPicks.get(tab);

      lowerKeyboard();
      chosen(tab, id);

      if (pick !== undefined) return pick(id);

      keepPick(tab, id);
      router.navigate({ pathname: tab, params: { selected: id } });
      showPickedPage();
    },
    [router, tab],
  );
}

export function useSplitPicked(tab: SplitTab): string | undefined {
  return useSyncExternalStore(subscribe, () => picked.get(tab));
}

type RootNavigation = NativeStackNavigationProp<Record<string, { selected?: string } | undefined>>;

type HeldPick = { readonly id: string; readonly over: string | undefined };

type UseSplitSelectionResult = {
  readonly selected: string | undefined;
  readonly select: (id: string) => void;
};

export function useSplitSelection(tab: SplitTab, pushed = false): UseSplitSelectionResult {
  const router = useRouter();
  const { selected } = useLocalSearchParams<{ selected?: string }>();
  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;
  const beside = regular && !pushed;
  const navigation = useNavigation<RootNavigation>();
  const [held, hold] = useState<HeldPick | undefined>(undefined);
  const routed = selected ?? (beside ? picked.get(tab) : undefined);

  useEffect(() => hold(undefined), [routed]);

  useEffect(() => {
    if (beside && selected !== undefined) keepPick(tab, selected);
  }, [beside, selected, tab]);

  useFocusEffect(
    useCallback(() => {
      if (beside) return;

      const shown = selected ?? picked.get(tab);

      if (shown === undefined) return;

      const landed = landings.get(tab) === shown;
      keepPick(tab, undefined);

      if (selected !== undefined) router.setParams({ selected: undefined });

      if (!landed) router.push(itemRoute(tab, shown));
    }, [beside, selected, router, tab]),
  );

  const pick = (id: string) => {
    hold({ id, over: routed });
    keepPick(tab, id);
  };

  const select = (id: string) => {
    if (navigation.isFocused()) {
      pick(id);
      router.setParams({ selected: id });
      showPickedPage();

      return;
    }

    const stop = navigation.addListener("transitionEnd", (event) => {
      if (event.data.closing) return;
      stop();
      pick(id);
      navigation.setParams({ selected: id });
      showPickedPage();
    });

    router.dismissTo({ pathname: tab });
  };

  useEffect(() => {
    rootPicks.set(tab, select);

    return () => {
      if (rootPicks.get(tab) === select) rootPicks.delete(tab);
    };
  });

  return { selected: held !== undefined && held.over === routed ? held.id : routed, select };
}

export function useHandToSplit(tab: SplitTab, id: string | undefined): boolean {
  const router = useRouter();
  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;
  const own = useOwnTab();
  const handing = regular && (own === undefined || own === iosRouteTab(tab));

  useFocusEffect(
    useCallback(() => {
      if (!handing || id === undefined) return;

      chosen(tab, id);
      handings.set(tab, (handings.get(tab) ?? 0) + 1);
      told();
      router.dismissTo({ pathname: tab, params: { selected: id } });
      showPickedPage();
    }, [handing, router, tab, id]),
  );

  return handing;
}
