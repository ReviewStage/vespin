import {
  type IosTab,
  iosRouteOnTab,
  iosRouteStanding,
  iosTabOfGroup,
} from "@repo/features/ios-app-links";
import { useWindowSizeClass, WINDOW_SIZE_CLASS } from "@repo/ui-native";
import { useNavigation, useRoute, useRouter, useSegments } from "expo-router";
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useSyncExternalStore,
} from "react";

export const OwnTabContext = createContext<IosTab | undefined>(undefined);

export function useOwnTab(): IosTab | undefined {
  return useContext(OwnTabContext);
}

const TABS_SEGMENT = "(tabs)";

export function useTabSelected(): boolean {
  const navigation = useNavigation();
  const { key } = useRoute();

  const subscribe = useCallback(
    (heard: () => void) => navigation.addListener("state", heard),
    [navigation],
  );

  return useSyncExternalStore(subscribe, () => {
    const tabs = navigation.getState();

    return tabs !== undefined && tabs.routes[tabs.index]?.key === key;
  });
}

export function tabGroupOf(segments: readonly string[]): string | undefined {
  const at = segments.indexOf(TABS_SEGMENT);

  return at < 0 ? undefined : segments[at + 1];
}

export function tabSegmentsOf(segments: readonly string[]): readonly string[] {
  const at = segments.indexOf(TABS_SEGMENT);

  return at < 0 ? [] : segments.slice(at + 1);
}

let standingGroup: string | undefined;

export function useKeepStandingTab(): void {
  const group = tabGroupOf(useSegments());
  useLayoutEffect(() => {
    standingGroup = group;

    return () => {
      standingGroup = undefined;
    };
  }, [group]);
}

export function useOnTab(): (route: string) => string {
  const compact = useWindowSizeClass() === WINDOW_SIZE_CLASS.COMPACT;

  return useCallback(
    (route) => iosRouteOnTab(route, iosRouteStanding(route, iosTabOfGroup(standingGroup), compact)),
    [compact],
  );
}

export function useOnOwnTab(): (route: string) => string {
  const own = useOwnTab();

  return useCallback((route) => iosRouteOnTab(route, own), [own]);
}

export function usePushOnOwnTab(): (route: string) => void {
  const router = useRouter();
  const own = useOwnTab();

  return useCallback(
    (route) =>
      router.push(own === undefined ? iosRouteOnTab(route, undefined) : `/(${own})${route}`),
    [router, own],
  );
}
