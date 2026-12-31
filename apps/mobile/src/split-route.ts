import {
  IOS_AGENTS_ROUTE,
  iosRouteAgent,
  iosRouteOnTab,
  iosRouteTab,
} from "@repo/features/ios-app-links";
import { useWindowSizeClass, WINDOW_SIZE_CLASS } from "@repo/ui-native";
import {
  type NativeStackNavigationProp,
  useLocalSearchParams,
  useNavigation,
  usePathname,
  useRouter,
} from "expo-router";
import { useFocusEffect } from "expo-router/react-navigation";
import { useCallback, useEffect, useState } from "react";
import { lowerKeyboard } from "./native-interactions-module.js";
import { useAppSidebar } from "./sidebar-shown.js";
import { showPickedPage } from "./split-columns.js";
import { keepPick, pickOf, useNextArrival, useSplitPicked } from "./split-picks.js";
import { useOwnTab } from "./tab-route.js";

export const SPLIT_TAB = {
  TASKS: "/tasks",
  AGENTS: IOS_AGENTS_ROUTE,
} as const;

export type SplitTab = (typeof SPLIT_TAB)[keyof typeof SPLIT_TAB];

export { STAYS_PAGE } from "@repo/features/ios-chat-ask-route";

function itemRoute(tab: SplitTab, id: string): string {
  return iosRouteOnTab(`${tab}/${encodeURIComponent(id)}`, undefined);
}

const rootPicks = new Map<SplitTab, (id: string) => void>();

export function usePickInPlace(tab: SplitTab): (id: string) => void {
  const router = useRouter();

  return useCallback(
    (id) => {
      const pick = rootPicks.get(tab);

      lowerKeyboard();

      if (pick !== undefined) return pick(id);

      keepPick(tab, id);
      router.navigate({ pathname: tab, params: { selected: id } });
      showPickedPage();
    },
    [router, tab],
  );
}

export function useShownAgent(): string | undefined {
  const pathname = usePathname();
  const picked = useSplitPicked(SPLIT_TAB.AGENTS);

  return iosRouteAgent(pathname) ?? (pathname === SPLIT_TAB.AGENTS ? picked : undefined);
}

type RootNavigation = NativeStackNavigationProp<
  Record<string, { selected?: string; message?: string | undefined } | undefined>
>;

type HeldPick = { readonly id: string; readonly over: string | undefined };

export type UseSplitSelectionResult = {
  readonly selected: string | undefined;
  readonly select: (id: string) => void;
  readonly unselect: (id: string) => void;
};

export function useSplitSelection(tab: SplitTab, pushed = false): UseSplitSelectionResult {
  const router = useRouter();
  const { selected } = useLocalSearchParams<{ selected?: string }>();
  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;
  const beside = regular && !pushed;
  const navigation = useNavigation<RootNavigation>();
  const [held, hold] = useState<HeldPick | undefined>(undefined);
  const arrival = useNextArrival(navigation);
  const routed = selected ?? (beside ? pickOf(tab) : undefined);

  useEffect(() => hold(undefined), [routed]);

  useEffect(() => {
    if (beside && selected !== undefined) keepPick(tab, selected);
  }, [beside, selected, tab]);

  useFocusEffect(
    useCallback(() => {
      if (beside) return;

      const shown = selected ?? pickOf(tab);

      if (shown === undefined) return;
      keepPick(tab, undefined);

      if (selected !== undefined) router.setParams({ selected: undefined });
      router.push(itemRoute(tab, shown));
    }, [beside, selected, router, tab]),
  );

  const pick = (id: string) => {
    hold({ id, over: routed });
    keepPick(tab, id);
  };

  const unselect = useCallback(
    (id: string) => {
      if (pickOf(tab) !== id) return;
      hold(undefined);
      keepPick(tab, undefined);
      router.setParams({ selected: undefined });
    },
    [router, tab],
  );

  const select = (id: string) => {
    arrival.drop();

    if (navigation.isFocused()) {
      pick(id);
      router.setParams({ selected: id, message: undefined });
      showPickedPage();

      return;
    }

    arrival.wait(() => {
      pick(id);
      navigation.setParams({ selected: id, message: undefined });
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

  return {
    selected: held !== undefined && held.over === routed ? held.id : routed,
    select,
    unselect,
  };
}

export function useHandToSplit(tab: SplitTab, id: string | undefined): boolean {
  const router = useRouter();
  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;
  const own = useOwnTab();
  const handing = !useAppSidebar() && regular && (own === undefined || own === iosRouteTab(tab));

  useFocusEffect(
    useCallback(() => {
      if (!handing || id === undefined) return;

      router.dismissTo({ pathname: tab, params: { selected: id } });
      showPickedPage();
    }, [handing, router, tab, id]),
  );

  return handing;
}
