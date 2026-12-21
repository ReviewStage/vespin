import {
  type BarAction,
  type ColumnWidth,
  GLYPH,
  listColumnWidth,
  PAGE_LEAST_WIDTH,
  Screen,
  ShowSidebarContext,
  SplitView,
} from "@repo/ui-native";
import {
  type NativeStackNavigationProp,
  Stack,
  useFocusEffect,
  useNavigation,
  usePathname,
  useSegments,
} from "expo-router";
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Dimensions, useWindowDimensions } from "react-native";
import type {
  SplitBehavior,
  SplitColumnMetrics,
  SplitDisplayMode,
  SplitHostCommands,
  SplitNavigableColumn,
} from "react-native-screens/experimental";
import { appSidebarNow, useAppSidebar } from "./sidebar-shown.js";
import { StackColumnBar } from "./stack-column-bar.js";
import { tabSegmentsOf } from "./tab-route.js";

const SIDEBAR_WIDTH = { min: 260, ideal: 320, max: 380 } as const;

const LIST_WIDTH = { min: 280, ideal: 340, max: 480 } as const;

const INSPECTOR_WIDTH = { min: 320, ideal: 320, max: 420 } as const;

const INSPECTOR_METRICS = {
  minimumInspectorColumnWidth: INSPECTOR_WIDTH.min,
  preferredInspectorColumnWidthOrFraction: INSPECTOR_WIDTH.ideal,
  maximumInspectorColumnWidth: INSPECTOR_WIDTH.max,
} as const satisfies SplitColumnMetrics;

const DISPLAY_MODE = {
  ONE_BESIDE: "oneBesideSecondary",
  ONE_OVER: "oneOverSecondary",
  TWO_BESIDE: "twoBesideSecondary",
  TWO_OVER: "twoOverSecondary",
  TWO_DISPLACE: "twoDisplaceSecondary",
  PAGE_ALONE: "secondaryOnly",
  AUTOMATIC: "automatic",
} as const satisfies Record<string, SplitDisplayMode>;

const SPLIT_COLUMN = {
  SIDEBAR: "primary",
  LIST: "supplementary",
  PAGE: "secondary",
} as const satisfies Record<string, SplitNavigableColumn>;

const SPLIT_BEHAVIOR = {
  UPRIGHT: "overlay",
  WIDE: "automatic",
} as const satisfies Record<string, SplitBehavior>;

export const SIDEBAR_STEP = {
  LIST: "list",
  PAGE: "page",
  LIST_ASIDE: "list-aside",
} as const;

export type SidebarStep = (typeof SIDEBAR_STEP)[keyof typeof SIDEBAR_STEP];

let splitHost: SplitHostCommands | null = null;

function sidebarBeside(listStands = true): boolean {
  const { width, height, fontScale } = Dimensions.get("window");
  const screen = Dimensions.get("screen");
  const sidebar = listColumnWidth(SIDEBAR_WIDTH, fontScale, width, screen);
  const list = listColumnWidth(LIST_WIDTH, fontScale, width, screen);
  const widened = list !== LIST_WIDTH && listStands;

  if (width < height) return false;

  return !widened || sidebar.min + list.ideal + PAGE_LEAST_WIDTH <= width;
}

export function keepSplitHost(commands: SplitHostCommands | null): void {
  splitHost = commands;
}

let listAsks = 0;

const listAskListeners = new Set<() => void>();

function hearListAsks(listener: () => void): () => void {
  listAskListeners.add(listener);

  return () => {
    listAskListeners.delete(listener);
  };
}

function askForList(): void {
  listAsks += 1;

  for (const listener of listAskListeners) listener();
}

function isUpright(): boolean {
  const { width, height } = Dimensions.get("window");

  return width < height;
}

let placesStanding = false;

const placesListeners = new Set<() => void>();

function subscribePlaces(listener: () => void): () => void {
  placesListeners.add(listener);

  return () => placesListeners.delete(listener);
}

function readPlacesStanding(): boolean {
  return placesStanding;
}

export function useHoldPlacesStanding(standing: boolean): void {
  useEffect(() => {
    placesStanding = standing;

    for (const listener of placesListeners) listener();
  }, [standing]);
}

export function usePlacesStanding(): boolean {
  return useSyncExternalStore(subscribePlaces, readPlacesStanding);
}

let sheetCovers = false;

const sheetCoverListeners = new Set<() => void>();

function subscribeSheetCovers(listener: () => void): () => void {
  sheetCoverListeners.add(listener);

  return () => sheetCoverListeners.delete(listener);
}

function readSheetCovers(): boolean {
  return sheetCovers;
}

function standSheetCovers(covered: boolean): void {
  sheetCovers = covered;

  for (const listener of sheetCoverListeners) listener();
}

export function useHoldSheetCovers(covered: boolean): void {
  useEffect(() => {
    standSheetCovers(covered);

    return () => standSheetCovers(false);
  }, [covered]);
}

export function useSheetCovers(): boolean {
  return useSyncExternalStore(subscribeSheetCovers, readSheetCovers);
}

export function showPickedPage(): void {
  if (!appSidebarNow() || sidebarBeside()) return;

  splitHost?.show(SPLIT_COLUMN.PAGE);
}

const PLACE_ROOT_SEGMENTS = 2;

type TabPlace = { readonly group: string; readonly path: string };

export function useShowPushedPage(): void {
  const inTab = tabSegmentsOf(useSegments());
  const pathname = usePathname();
  const group = inTab[0];
  const pushed = inTab.length > PLACE_ROOT_SEGMENTS;
  const last = useRef<TabPlace | undefined>(undefined);

  useEffect(() => {
    if (group === undefined) return;

    if (last.current?.group === group && last.current.path === pathname) return;

    last.current = { group, path: pathname };

    if (pushed) showPickedPage();
  }, [group, pathname, pushed]);
}

const SIDEBAR_ASIDE_MODE = DISPLAY_MODE.ONE_BESIDE;

let preferMode: ((mode: typeof SIDEBAR_ASIDE_MODE) => void) | null = null;

export function stepSidebarAside(step: SidebarStep): void {
  if (!appSidebarNow()) return;

  if (!isUpright()) {
    if (!sidebarBeside(step !== SIDEBAR_STEP.LIST_ASIDE)) preferMode?.(SIDEBAR_ASIDE_MODE);

    return;
  }

  if (step === SIDEBAR_STEP.LIST) askForList();
  else splitHost?.show(SPLIT_COLUMN.PAGE);
}

export function showPlaceList(): void {
  stepSidebarAside(SIDEBAR_STEP.LIST);
}

export function useListOverEmptyPage(empty: boolean): void {
  const { width, height } = useWindowDimensions();
  const upright = width < height;
  const expanded = useContext(SplitExpandedContext);
  const navigation = useNavigation<NativeStackNavigationProp<Record<string, undefined>>>();
  const shouldShow = empty && upright && expanded;
  const shouldShowRef = useRef(shouldShow);
  const asked = useRef(false);

  useEffect(() => {
    shouldShowRef.current = shouldShow;
    asked.current = shouldShow;
  }, [shouldShow]);

  useEffect(
    () =>
      navigation.addListener("transitionEnd", (event) => {
        if (!event.data.closing && shouldShowRef.current) showPlaceList();
      }),
    [navigation],
  );

  useFocusEffect(
    useCallback(() => {
      if (!asked.current) return;

      asked.current = false;
      showPlaceList();
    }, [shouldShow]),
  );
}

const LIST_ALONE_MODES: ReadonlySet<string> = new Set<SplitDisplayMode>([
  DISPLAY_MODE.ONE_BESIDE,
  DISPLAY_MODE.ONE_OVER,
]);

const LIST_BESIDE_MODES: ReadonlySet<string> = new Set<SplitDisplayMode>([
  DISPLAY_MODE.ONE_BESIDE,
  DISPLAY_MODE.TWO_BESIDE,
  DISPLAY_MODE.TWO_DISPLACE,
]);

const SIDEBAR_BESIDE_MODES: ReadonlySet<string> = new Set<SplitDisplayMode>([
  DISPLAY_MODE.TWO_BESIDE,
  DISPLAY_MODE.TWO_DISPLACE,
]);

function listAlone(mode: string, upright: boolean): boolean {
  return upright ? mode !== DISPLAY_MODE.TWO_OVER : LIST_ALONE_MODES.has(mode);
}

const SHOW_SIDEBAR: BarAction = {
  label: "Show Sidebar",
  symbol: GLYPH.SHOW_SIDEBAR,
  onPress: () => splitHost?.show(SPLIT_COLUMN.SIDEBAR),
};

const SHOW_LIST: BarAction = {
  label: "Show Sidebar",
  symbol: GLYPH.SHOW_SIDEBAR,
  onPress: () => splitHost?.show(SPLIT_COLUMN.LIST),
};

function pageButton(mode: string, listAside: boolean): BarAction | undefined {
  if (listAside) return SIDEBAR_BESIDE_MODES.has(mode) ? undefined : SHOW_SIDEBAR;

  return LIST_BESIDE_MODES.has(mode) ? undefined : SHOW_LIST;
}

const PageButtonContext = createContext<BarAction | undefined>(undefined);

const ListStandsContext = createContext(false);

const SplitExpandedContext = createContext(true);

const PAGE_FLOOR_LIFTED = 0;

function columnMetrics(
  sidebar: ColumnWidth,
  list: ColumnWidth,
  floored: boolean,
): SplitColumnMetrics {
  const metrics: SplitColumnMetrics = {
    minimumPrimaryColumnWidth: sidebar.min,
    preferredPrimaryColumnWidthOrFraction: sidebar.ideal,
    maximumPrimaryColumnWidth: sidebar.max,
    minimumSupplementaryColumnWidth: list.min,
    preferredSupplementaryColumnWidthOrFraction: list.ideal,
    maximumSupplementaryColumnWidth: list.max,
    ...INSPECTOR_METRICS,
  };

  if (list !== LIST_WIDTH) return { ...metrics, minimumSecondaryColumnWidth: PAGE_LEAST_WIDTH };

  if (!floored) return metrics;

  return { ...metrics, minimumSecondaryColumnWidth: PAGE_FLOOR_LIFTED };
}

function feedAloneMetrics(sidebar: ColumnWidth, floored: boolean): SplitColumnMetrics {
  const metrics: SplitColumnMetrics = {
    minimumPrimaryColumnWidth: sidebar.min,
    preferredPrimaryColumnWidthOrFraction: sidebar.ideal,
    maximumPrimaryColumnWidth: sidebar.max,
    minimumSupplementaryColumnWidth: 0,
    maximumSupplementaryColumnWidth: 0,
    ...INSPECTOR_METRICS,
  };

  if (!floored) return metrics;

  return { ...metrics, minimumSecondaryColumnWidth: PAGE_FLOOR_LIFTED };
}

function useRootColumnWidth(base: ColumnWidth): ColumnWidth {
  const { width, fontScale } = useWindowDimensions();

  return listColumnWidth(base, fontScale, width, Dimensions.get("screen"));
}

export function useColumnWidths(feedAlone: boolean) {
  const sidebar = useRootColumnWidth(SIDEBAR_WIDTH);
  const list = useRootColumnWidth(LIST_WIDTH);
  const widened = list !== LIST_WIDTH && !feedAlone;
  const [floored, setFloored] = useState(false);

  useEffect(() => {
    if (widened) setFloored(true);
  }, [widened]);

  if (feedAlone) return feedAloneMetrics(sidebar, floored);

  return columnMetrics(sidebar, list, floored);
}

function openingMode(): string {
  if (isUpright()) return DISPLAY_MODE.PAGE_ALONE;

  return sidebarBeside() ? DISPLAY_MODE.TWO_BESIDE : DISPLAY_MODE.ONE_BESIDE;
}

export function useSplitSidebar(listAside: boolean) {
  const { width, height } = useWindowDimensions();
  const upright = width < height;
  const [mode, setMode] = useState(openingMode);
  const [collapsed, setCollapsed] = useState(false);
  const [aside, setAside] = useState<typeof SIDEBAR_ASIDE_MODE | undefined>(undefined);

  useEffect(() => {
    preferMode = setAside;

    return () => {
      preferMode = null;
    };
  }, []);

  const asks = useSyncExternalStore(hearListAsks, () => listAsks);
  const answered = useRef(0);

  useEffect(() => {
    if (asks === answered.current || listAside) return;

    answered.current = asks;

    if (isUpright() && !collapsed) splitHost?.show(SPLIT_COLUMN.LIST);
  }, [asks, listAside, collapsed]);

  return {
    showSidebar: !collapsed && listAlone(mode, upright) ? SHOW_SIDEBAR : undefined,
    pageButton: collapsed ? undefined : pageButton(mode, listAside),
    expanded: !collapsed,
    listStands: !collapsed && !listAside && LIST_BESIDE_MODES.has(mode),
    behavior: upright ? SPLIT_BEHAVIOR.UPRIGHT : SPLIT_BEHAVIOR.WIDE,
    presentsWithGesture: mode !== DISPLAY_MODE.ONE_OVER,
    preferred: upright ? DISPLAY_MODE.PAGE_ALONE : (aside ?? DISPLAY_MODE.AUTOMATIC),
    props: {
      onDisplayModeWillChange: (event: { nativeEvent: { nextDisplayMode: string } }) => {
        setMode(event.nativeEvent.nextDisplayMode);
        setAside(undefined);
      },
      onCollapse: () => setCollapsed(true),
      onExpand: () => setCollapsed(false),
    },
  };
}

export function SplitSidebarProvider({
  sidebar,
  children,
}: {
  readonly sidebar: ReturnType<typeof useSplitSidebar>;
  readonly children: ReactNode;
}) {
  return (
    <SplitExpandedContext value={sidebar.expanded}>
      <ListStandsContext value={sidebar.listStands}>
        <PageButtonContext value={sidebar.pageButton}>
          <ShowSidebarContext value={sidebar.showSidebar}>{children}</ShowSidebarContext>
        </PageButtonContext>
      </ListStandsContext>
    </SplitExpandedContext>
  );
}

export function useListStands(): boolean {
  return useContext(ListStandsContext);
}

export function useShowSidebarAct(): BarAction | undefined {
  return useContext(PageButtonContext);
}

function keepListShown(): void {}

type SplitProps = ComponentProps<typeof SplitView>;

type TabColumnsProps = Omit<SplitProps, "sidebarShown" | "onSidebarShownChange"> &
  Partial<Pick<SplitProps, "sidebarShown" | "onSidebarShownChange">> & {
    readonly build: number;
  };

export function TabColumns({
  build,
  sidebarShown = true,
  onSidebarShownChange = keepListShown,
  ...split
}: TabColumnsProps) {
  if (!useAppSidebar()) {
    return (
      <Screen key={build}>
        <SplitView
          {...split}
          sidebarShown={sidebarShown}
          onSidebarShownChange={onSidebarShownChange}
        />
      </Screen>
    );
  }

  return (
    <>
      {split.detailBar === undefined ? (
        <Stack.Screen options={{ headerShown: true, headerLargeTitleEnabled: false, title: "" }} />
      ) : (
        <StackColumnBar bar={split.detailBar} />
      )}
      <Screen key={build}>{split.detail}</Screen>
    </>
  );
}
