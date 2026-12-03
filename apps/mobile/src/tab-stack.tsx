import { iosRouteHidesTabs } from "@repo/features/ios-app-links";
import {
  BAR_TITLE,
  type BarAction,
  glyphSymbol,
  StackSubtitle,
  useBarScheme,
  useColors,
  useSideRail,
  useWindowSizeClass,
  WINDOW_SIZE_CLASS,
} from "@repo/ui-native";
import { Stack } from "expo-router";
import type { ReactElement } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useInboxChoosingOn } from "./inbox/inbox-choosing.js";
import { standsAsDetailRoot } from "./menu-commands/window-back.js";
import { agentRouteBar, useAgentRouteBarReads } from "./screens/agent-screens.js";
import { threadRouteBar } from "./screens/inbox-screens.js";
import { APP_SIDEBAR } from "./sidebar-shown.js";
import { showPickedPage, useShowSidebarAct } from "./split-columns.js";

const COVERED_SCREENS_REST = 2;

const SPLIT_ROOT = {
  INBOX: "inbox/index",
  TASKS: "tasks/index",
} as const;

const SPLIT_ROOTS: ReadonlySet<string> = new Set(Object.values(SPLIT_ROOT));

const TAB_ROOT = {
  ...SPLIT_ROOT,
  SEARCH: "search/index",
  AUTOMATIONS: "automations/index",
} as const;

const TAB_ROOTS: ReadonlySet<string> = new Set(Object.values(TAB_ROOT));

const INDEX_SEGMENT = /(^|\/)index$/u;

function hidesTabs(routeName: string, choosing: boolean): boolean {
  if (routeName === SPLIT_ROOT.INBOX) return choosing;

  return iosRouteHidesTabs(`/${routeName.replace(INDEX_SEGMENT, "")}`);
}

function leadingItem(act: BarAction, tint: string) {
  const item = {
    type: "button" as const,
    label: act.label,
    accessibilityLabel: act.label,
    tintColor: tint,
    onPress: act.onPress,
  };

  if (act.symbol === undefined) return item;

  return { ...item, icon: { type: "sfSymbol" as const, name: glyphSymbol(act.symbol) } };
}

function leadingTitleLayout({
  options,
  children,
}: {
  readonly options: { readonly headerLargeTitleEnabled?: boolean | undefined };
  readonly children: ReactElement;
}): ReactElement {
  return (
    <>
      {options.headerLargeTitleEnabled === true ? null : <StackSubtitle words="" leading />}
      {children}
    </>
  );
}

export function TabStack() {
  const colors = useColors();
  const scheme = useBarScheme();
  const agentBarReads = useAgentRouteBarReads();
  const rail = useSideRail();
  const compact = useWindowSizeClass() === WINDOW_SIZE_CLASS.COMPACT;
  const choosing = useInboxChoosingOn();
  const pagesLead = useShowSidebarAct();

  const stack = (
    <Stack
      activityEnabled={COVERED_SCREENS_REST}
      screenListeners={({ navigation, route }) => ({
        transitionStart: (event) => {
          if (event.data.closing || navigation.getState().routes[0]?.key === route.key) return;

          showPickedPage();
        },
      })}
      {...(APP_SIDEBAR ? { screenLayout: leadingTitleLayout } : {})}
      screenOptions={({ route }) => ({
        headerUserInterfaceStyle: scheme,
        headerTintColor: colors.TEXT,
        headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
        headerBackButtonDisplayMode: "minimal",
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.GROUND },
        ...(TAB_ROOTS.has(route.name) &&
          !APP_SIDEBAR && {
            headerLargeTitleEnabled: true,
            headerLargeTitleStyle: { color: colors.TEXT },
            headerLargeTitleShadowVisible: false,
          }),
        ...(SPLIT_ROOTS.has(route.name) && { headerShown: false }),
        ...(compact &&
          hidesTabs(route.name, choosing) && {
            unstable_nativeProps: { hidesBottomBarWhenPushed: true },
          }),
        ...(pagesLead !== undefined &&
          !TAB_ROOTS.has(route.name) && {
            headerBackVisible: true,
            unstable_headerLeftItems: () => [leadingItem(pagesLead, colors.TEXT)],
          }),
        ...(standsAsDetailRoot(route, APP_SIDEBAR && !compact) && {
          headerBackVisible: false,
          gestureEnabled: false,
        }),
      })}
    >
      {agentRouteBar(agentBarReads)}
      {threadRouteBar(rail)}
    </Stack>
  );

  return APP_SIDEBAR ? <SafeAreaProvider>{stack}</SafeAreaProvider> : stack;
}
