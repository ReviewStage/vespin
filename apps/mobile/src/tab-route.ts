import {
  type IosTab,
  iosRouteOnTab,
  iosRouteStanding,
  iosTabOfGroup,
} from "@repo/features/ios-app-links";
import { useWindowSizeClass, WINDOW_SIZE_CLASS } from "@repo/ui-native";
import { useNavigation, useRoute, useSegments } from "expo-router";
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useSyncExternalStore,
} from "react";
import { standingWithoutInbox, useInboxShown } from "./inbox/inbox-shown.js";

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
  const shown = useInboxShown();

  return useCallback(
    (route) =>
      iosRouteOnTab(
        route,
        standingWithoutInbox(iosRouteStanding(route, iosTabOfGroup(standingGroup), compact), shown),
      ),
    [compact, shown],
  );
}

export function useOnOwnTab(): (route: string) => string {
  const own = standingWithoutInbox(useOwnTab(), useInboxShown());

  return useCallback((route) => iosRouteOnTab(route, own), [own]);
}
