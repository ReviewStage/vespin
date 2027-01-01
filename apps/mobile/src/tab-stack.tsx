import { iosRouteHidesTabs } from "@repo/features/ios-app-links";
import { IOS_PLACE_WORDS } from "@repo/features/ios-place-words";
import {
  BAR_TITLE,
  type BarAction,
  DockGuestPage,
  glyphSymbol,
  MarksInFront,
  StackSideInset,
  StackSubtitle,
  useBarScheme,
  useColors,
  useWindowSizeClass,
  WINDOW_SIZE_CLASS,
} from "@repo/ui-native";
import { Stack, useIsFocused } from "expo-router";
import { type ComponentProps, type ReactElement, type ReactNode, useCallback } from "react";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { standsAsDetailRoot } from "./menu-commands/window-back.js";
import { agentRouteBar, useAgentRouteBarReads } from "./screens/agent-screens.js";
import { threadRouteBar } from "./screens/inbox-screens.js";
import { useAppSidebar } from "./sidebar-shown.js";
import { useShowSidebarAct } from "./split-columns.js";
import { deduplicatePushRouter } from "./stack-router.js";
import { useTransitionCount } from "./transition-count.js";

const COVERED_SCREENS_REST = 2;

const SPLIT_ROOT = {
  TASKS: "tasks/index",
} as const;

const SPLIT_ROOTS: ReadonlySet<string> = new Set(Object.values(SPLIT_ROOT));

const TAB_ROOT = {
  ...SPLIT_ROOT,
  SEARCH: "search/index",
  AUTOMATIONS: "automations/index",
} as const;

const TAB_ROOTS: ReadonlySet<string> = new Set(Object.values(TAB_ROOT));

const LARGE_TITLE_ROOTS: ReadonlySet<string> = new Set([TAB_ROOT.TASKS, TAB_ROOT.AUTOMATIONS]);

const AGENTS_ROOT = "agents/index";

const ROOT_TITLES: ReadonlyMap<string, string> = new Map([
  [AGENTS_ROOT, IOS_PLACE_WORDS.HOME],
  [TAB_ROOT.TASKS, IOS_PLACE_WORDS.TASKS],
  [TAB_ROOT.SEARCH, IOS_PLACE_WORDS.SEARCH],
  [TAB_ROOT.AUTOMATIONS, IOS_PLACE_WORDS.AUTOMATIONS],
]);

const NO_SHEETS: ReadonlySet<string> = new Set();

const INDEX_SEGMENT = /(^|\/)index$/u;

function rootTitle(routeName: string, regular: boolean, appSidebar: boolean): string {
  const columnBarTitled =
    appSidebar && (routeName === AGENTS_ROOT || (routeName === TAB_ROOT.SEARCH && regular));

  return columnBarTitled ? "" : (ROOT_TITLES.get(routeName) ?? "");
}

function drawsLargeTitle(routeName: string, appSidebar: boolean): boolean {
  return LARGE_TITLE_ROOTS.has(routeName) && !appSidebar;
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

type StackScreenOptions = Extract<
  NonNullable<ComponentProps<typeof Stack>["screenOptions"]>,
  (...args: never[]) => object
>;

type ScreenLayoutProps = {
  readonly options: { readonly headerLargeTitleEnabled?: boolean | undefined };
  readonly children: ReactElement;
};

function TabScreen({ children }: { readonly children: ReactNode }): ReactElement {
  const inFront = useIsFocused();

  return (
    <MarksInFront inFront={inFront}>
      <StackSideInset>
        <DockGuestPage inFront={inFront}>{children}</DockGuestPage>
      </StackSideInset>
    </MarksInFront>
  );
}

function insetLayout({ children }: ScreenLayoutProps): ReactElement {
  return <TabScreen>{children}</TabScreen>;
}

function leadingTitleLayout({ options, children }: ScreenLayoutProps): ReactElement {
  return (
    <TabScreen>
      {options.headerLargeTitleEnabled === true ? null : <StackSubtitle words="" leading />}
      {children}
    </TabScreen>
  );
}

export function TabStack() {
  const colors = useColors();
  const scheme = useBarScheme();
  const agentBarReads = useAgentRouteBarReads();
  const sizeClass = useWindowSizeClass();
  const compact = sizeClass === WINDOW_SIZE_CLASS.COMPACT;
  const regular = sizeClass === WINDOW_SIZE_CLASS.REGULAR;
  const appSidebar = useAppSidebar();
  const pagesLead = useShowSidebarAct();
  const { left, right } = useSafeAreaInsets();
  const transitions = useTransitionCount(NO_SHEETS);

  const screenOptions = useCallback<StackScreenOptions>(
    ({ route }) => ({
      title: rootTitle(route.name, regular, appSidebar),
      headerUserInterfaceStyle: scheme,
      headerTintColor: colors.TEXT,
      headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
      headerBackButtonDisplayMode: "minimal",
      headerShadowVisible: false,
      contentStyle: { backgroundColor: colors.GROUND, paddingLeft: left, paddingRight: right },
      ...(drawsLargeTitle(route.name, appSidebar) && {
        headerLargeTitleEnabled: true,
        headerLargeTitleStyle: { color: colors.TEXT },
        headerLargeTitleShadowVisible: false,
      }),
      ...(SPLIT_ROOTS.has(route.name) && !compact && !appSidebar && { headerShown: false }),
      ...(compact &&
        hidesTabs(route.name) && {
          unstable_nativeProps: { hidesBottomBarWhenPushed: true },
        }),
      ...(pagesLead !== undefined &&
        !TAB_ROOTS.has(route.name) && {
          headerBackVisible: true,
          unstable_headerLeftItems: () => [leadingItem(pagesLead, colors.TEXT)],
        }),
      ...(standsAsDetailRoot(route, appSidebar && !compact) && {
        headerBackVisible: false,
        gestureEnabled: false,
      }),
    }),
    [regular, compact, appSidebar, scheme, colors, left, right, pagesLead],
  );

  const stack = (
    <Stack
      UNSTABLE_router={deduplicatePushRouter}
      activityEnabled={COVERED_SCREENS_REST}
      screenLayout={appSidebar ? leadingTitleLayout : insetLayout}
      screenOptions={screenOptions}
      {...transitions}
    >
      {agentRouteBar(agentBarReads)}
      {threadRouteBar()}
    </Stack>
  );

  return appSidebar ? <SafeAreaProvider>{stack}</SafeAreaProvider> : stack;
}
