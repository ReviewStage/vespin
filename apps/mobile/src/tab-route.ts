import {
  IOS_TAB,
  type IosTab,
  iosRouteOnTab,
  iosRouteStanding,
  iosRouteTab,
  iosTabOfGroup,
} from "@repo/features/ios-app-links";
import { useWindowSizeClass, WINDOW_SIZE_CLASS } from "@repo/ui-native";
import { useSegments } from "expo-router";
import { createContext, useCallback, useContext, useLayoutEffect } from "react";
import { standingWithoutInbox, useInboxShown } from "./inbox/inbox-shown.js";
import { APP_SIDEBAR } from "./sidebar-shown.js";

export const OwnTabContext = createContext<IosTab | undefined>(undefined);

export function useOwnTab(): IosTab | undefined {
  return useContext(OwnTabContext);
}

const TABS_SEGMENT = "(tabs)";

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

function opensFrom(route: string, standing: IosTab | undefined, compact: boolean) {
  if (!APP_SIDEBAR && iosRouteTab(route) === IOS_TAB.AUTOMATIONS) return standing;

  return iosRouteStanding(route, standing, compact);
}

export function useOnTab(): (route: string) => string {
  const compact = useWindowSizeClass() === WINDOW_SIZE_CLASS.COMPACT;
  const shown = useInboxShown();

  return useCallback(
    (route) =>
      iosRouteOnTab(
        route,
        standingWithoutInbox(opensFrom(route, iosTabOfGroup(standingGroup), compact), shown),
      ),
    [compact, shown],
  );
}

export function useOnOwnTab(): (route: string) => string {
  const own = standingWithoutInbox(useOwnTab(), useInboxShown());

  return useCallback((route) => iosRouteOnTab(route, own), [own]);
}
