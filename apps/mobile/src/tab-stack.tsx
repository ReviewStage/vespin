import { iosRouteHidesTabs } from "@repo/features/ios-app-links";
import { IOS_PLACE_WORDS } from "@repo/features/ios-place-words";
import {
  BAR_TITLE,
  type BarAction,
  FailureNoticeScreen,
  glyphSymbol,
  StackSubtitle,
  useBarScheme,
  useColors,
  useSideRail,
  useWindowSizeClass,
  WINDOW_SIZE_CLASS,
} from "@repo/ui-native";
import { Stack, useIsFocused } from "expo-router";
import { type ReactElement, type ReactNode, useCallback } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { standsAsDetailRoot } from "./menu-commands/window-back.js";
import { agentRouteBar, useAgentRouteBarReads } from "./screens/agent-screens.js";
import { threadRouteBar } from "./screens/inbox-screens.js";
import { APP_SIDEBAR } from "./sidebar-shown.js";
import { useShowSidebarAct } from "./split-columns.js";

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

const AGENTS_ROOT = "agents/index";

const ROOT_TITLES: ReadonlyMap<string, string> = new Map([
  [AGENTS_ROOT, IOS_PLACE_WORDS.HOME],
  [TAB_ROOT.INBOX, APP_SIDEBAR ? IOS_PLACE_WORDS.ACTIVITY : IOS_PLACE_WORDS.INBOX],
  [TAB_ROOT.TASKS, IOS_PLACE_WORDS.TASKS],
  [TAB_ROOT.SEARCH, IOS_PLACE_WORDS.SEARCH],
  [TAB_ROOT.AUTOMATIONS, IOS_PLACE_WORDS.AUTOMATIONS],
]);

const INDEX_SEGMENT = /(^|\/)index$/u;

function rootTitle(routeName: string, regular: boolean): string {
  const columnBarTitled =
    APP_SIDEBAR && (routeName === AGENTS_ROOT || (routeName === TAB_ROOT.SEARCH && regular));

  return columnBarTitled ? "" : (ROOT_TITLES.get(routeName) ?? "");
}

function drawsLargeTitle(routeName: string, compact: boolean): boolean {
  if (!TAB_ROOTS.has(routeName)) return false;

  return !APP_SIDEBAR || (routeName === TAB_ROOT.INBOX && compact);
}

function hidesTabs(routeName: string): boolean {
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

function TabScreenNotice({
  tabsShown,
  children,
}: {
  readonly tabsShown: boolean;
  readonly children: ReactNode;
}) {
  return (
    <FailureNoticeScreen inFront={useIsFocused()} tabsShown={tabsShown}>
      {children}
    </FailureNoticeScreen>
  );
}

export function TabStack() {
  const colors = useColors();
  const scheme = useBarScheme();
  const agentBarReads = useAgentRouteBarReads();
  const rail = useSideRail();
  const sizeClass = useWindowSizeClass();
  const compact = sizeClass === WINDOW_SIZE_CLASS.COMPACT;
  const regular = sizeClass === WINDOW_SIZE_CLASS.REGULAR;
  const pagesLead = useShowSidebarAct();

  const screenLayout = useCallback(
    ({
      route,
      options,
      children,
    }: {
      readonly route: { readonly name: string };
      readonly options: { readonly headerLargeTitleEnabled?: boolean | undefined };
      readonly children: ReactElement;
    }): ReactElement => (
      <TabScreenNotice tabsShown={compact && !APP_SIDEBAR && !hidesTabs(route.name)}>
        {APP_SIDEBAR && options.headerLargeTitleEnabled !== true ? (
          <StackSubtitle words="" leading />
        ) : null}
        {children}
      </TabScreenNotice>
    ),
    [compact],
  );

  const stack = (
    <Stack
      activityEnabled={COVERED_SCREENS_REST}
      screenLayout={screenLayout}
      screenOptions={({ route }) => ({
        title: rootTitle(route.name, regular),
        headerUserInterfaceStyle: scheme,
        headerTintColor: colors.TEXT,
        headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
        headerBackButtonDisplayMode: "minimal",
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.GROUND },
        ...(drawsLargeTitle(route.name, compact) && {
          headerLargeTitleEnabled: true,
          headerLargeTitleStyle: { color: colors.TEXT },
          headerLargeTitleShadowVisible: false,
        }),
        ...(SPLIT_ROOTS.has(route.name) && !compact && !APP_SIDEBAR && { headerShown: false }),
        ...(compact &&
          hidesTabs(route.name) && {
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
