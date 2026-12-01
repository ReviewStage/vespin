// split-columns.tsx -- a tab's list and its page in a regular window: beside each other in the tab's own split view, or on an iPad the page alone in the last column of the system's split view at the root, whose middle column draws the list itself.

import {
  type BarAction,
  GLYPH,
  ListComposeContext,
  Screen,
  ShowSidebarContext,
  SplitView,
} from "@repo/ui-native";
import { Stack } from "expo-router";
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useState,
} from "react";
import { Dimensions } from "react-native";
import type {
  SplitDisplayMode,
  SplitHostCommands,
  SplitNavigableColumn,
} from "react-native-screens/experimental";
import { APP_SIDEBAR } from "./sidebar-shown.js";
import { StackColumnBar } from "./stack-column-bar.js";

/** The system split view's display modes the app names, as react-native-screens names UISplitViewController's. */
const DISPLAY_MODE = {
  /** The list beside the page, the sidebar folded. */
  ONE_BESIDE: "oneBesideSecondary",
  /** The list over the page, the sidebar folded. */
  ONE_OVER: "oneOverSecondary",
  /** The sidebar and the list beside the page. */
  TWO_BESIDE: "twoBesideSecondary",
  /** The page alone. */
  PAGE_ALONE: "secondaryOnly",
} as const satisfies Record<string, SplitDisplayMode>;

/** The system split view's columns the app brings forward, as react-native-screens names them. */
const SPLIT_COLUMN = {
  SIDEBAR: "primary",
  PAGE: "secondary",
} as const satisfies Record<string, SplitNavigableColumn>;

/** The system's split view at the root, once it stands, for the page to be brought forward. */
let splitHost: SplitHostCommands | null = null;

/** Keeps the root split view's commands, as its `ref`. */
export function keepSplitHost(commands: SplitHostCommands | null): void {
  splitHost = commands;
}

/**
 * Brings the picked row's page forward on an iPad held upright, where the
 * system's split view stands the sidebar and the list over the page rather
 * than beside it, as Mail's list steps aside once a message is picked.
 * Note that a window wider than tall leaves the columns as they stand,
 * since its page already stands beside the list.
 */
export function showPickedPage(): void {
  const { width, height } = Dimensions.get("window");

  if (!APP_SIDEBAR || width >= height) return;

  splitHost?.show(SPLIT_COLUMN.PAGE);
}

/** The display mode an upright iPad's sidebar steps aside to once a pick is made in it: the list beside the page, as Mail's mailboxes step aside once a mailbox is picked. */
const SIDEBAR_ASIDE_MODE = DISPLAY_MODE.ONE_BESIDE;

/** Asks the root split view to stand in a display mode, once it stands (`useSplitSidebar`). */
let preferMode: ((mode: typeof SIDEBAR_ASIDE_MODE) => void) | null = null;

/**
 * Steps the sidebar aside on an iPad held upright, where the system's split
 * view stands it over the list, once a place or a task is picked in it.
 * Note that it asks for the display mode through the split view's own
 * `preferredDisplayMode`, since `show()` does nothing for a column already
 * visible under the overlay, which left the sidebar over the list after a
 * place was picked again (vjipadmain's failure-notice lane); a window wider
 * than tall leaves the sidebar standing beside the list.
 */
export function stepSidebarAside(): void {
  const { width, height } = Dimensions.get("window");

  if (!APP_SIDEBAR || width >= height) return;

  preferMode?.(SIDEBAR_ASIDE_MODE);
}

/** The system split view's display modes that stand its list with the sidebar folded, beside the page or over it, where the system would stand its own sidebar button in the list's bar. */
const LIST_ALONE_MODES: ReadonlySet<string> = new Set<SplitDisplayMode>([
  DISPLAY_MODE.ONE_BESIDE,
  DISPLAY_MODE.ONE_OVER,
]);

/**
 * Show Sidebar, in the system's own words and symbol, asking the root split
 * view to show its sidebar as the system's own button does. Note that it
 * stands only where that button can't (`ShowSidebarContext`): the list's
 * own bar, since the UIKit bar that would hold the system's is hidden, or a
 * page's bar where the list column stands no wider than nothing.
 */
const SHOW_SIDEBAR: BarAction = {
  label: "Show Sidebar",
  symbol: GLYPH.SHOW_SIDEBAR,
  onPress: () => splitHost?.show(SPLIT_COLUMN.SIDEBAR),
};

/** Whether the root split view stands its list beside or over the page, which holds New task's compose (`ListComposeContext`); false wherever none stands, and while it is collapsed to one column or stands the page alone. */
const ListStandsContext = createContext(false);

/** The display mode a split view held upright or wide opens in, which no event reports: the sidebar beside a wide window's list, and folded in an upright one's. */
function openingMode(): string {
  const { width, height } = Dimensions.get("window");

  return width >= height ? DISPLAY_MODE.TWO_BESIDE : DISPLAY_MODE.ONE_BESIDE;
}

/**
 * Whether the root split view stands its list with the sidebar folded, read
 * from the system's own display mode as it changes (the toggle, the swipe, a
 * turn of the iPad) and from its collapse to one column, where no list
 * stands beside the page, as the split view's props to hand it and the
 * Show Sidebar its list's bar leads with.
 */
export function useSplitSidebar() {
  const [mode, setMode] = useState(openingMode);
  const [collapsed, setCollapsed] = useState(false);
  // The display mode a pick in the sidebar asked for, held only until the split view stands in it, so the toggle, the swipe, and a turn of the iPad keep the system's own choice after it.
  const [preferred, setPreferred] = useState<typeof SIDEBAR_ASIDE_MODE | undefined>(undefined);

  useEffect(() => {
    preferMode = setPreferred;

    return () => {
      preferMode = null;
    };
  }, []);

  return {
    /** Show Sidebar while the list stands with the sidebar folded, for its bar to lead with; none otherwise. */
    showSidebar: !collapsed && LIST_ALONE_MODES.has(mode) ? SHOW_SIDEBAR : undefined,
    /** Whether the list stands beside or over the page, rather than the page alone or the split view collapsed to one column. */
    listStands: !collapsed && mode !== DISPLAY_MODE.PAGE_ALONE,
    /** The display mode a pick asked for, or the system's own choice. */
    preferred: preferred ?? ("automatic" as const),
    props: {
      onDisplayModeWillChange: (event: { nativeEvent: { nextDisplayMode: string } }) => {
        setMode(event.nativeEvent.nextDisplayMode);
        setPreferred(undefined);
      },
      onCollapse: () => setCollapsed(true),
      onExpand: () => setCollapsed(false),
    },
  };
}

/**
 * What the root split view tells the columns under it, from its display
 * mode as `useSplitSidebar` reads it: what the list column's bar leads with,
 * Show Sidebar while the list stands with the sidebar folded
 * (`ShowSidebarContext`), then New task's `compose` (`ListComposeContext`).
 */
export function SplitSidebarProvider({
  sidebar,
  compose,
  children,
}: {
  readonly sidebar: ReturnType<typeof useSplitSidebar>;
  readonly compose: BarAction;
  readonly children: ReactNode;
}) {
  return (
    <ListStandsContext value={sidebar.listStands}>
      <ShowSidebarContext value={sidebar.showSidebar}>
        <ListComposeContext value={compose}>{children}</ListComposeContext>
      </ShowSidebarContext>
    </ListStandsContext>
  );
}

/** Whether the root split view stands its list beside or over the page, whose bar then holds New task's compose; false wherever no system split view stands. */
export function useListStands(): boolean {
  return useContext(ListStandsContext);
}

/** Show Sidebar while the root split view stands its list with the sidebar folded, for a bar to lead with where the system's own button can't stand, as `ListColumn`'s does; none while the sidebar stands, while the split view is collapsed, and wherever none stands. */
export function useShowSidebarAct(): BarAction | undefined {
  return useContext(ShowSidebarContext);
}

/** A list that keeps no say over whether it stands, such as one only an iPad draws, which always stands. */
function keepListShown(): void {}

type SplitProps = ComponentProps<typeof SplitView>;

type TabColumnsProps = Omit<SplitProps, "sidebarShown" | "onSidebarShownChange"> &
  Partial<Pick<SplitProps, "sidebarShown" | "onSidebarShownChange">> & {
    /** Which build of the split view stands (`useSplitBuild`), as the key of the screen hosting it. */
    readonly build: number;
  };

/**
 * A tab's list and the picked row's page in a regular window: both in the
 * tab's own split view beside the system's tab sidebar, as on the unfolded
 * iPhone Duo; on an iPad, the page alone, in the last column of the system's
 * split view at the root, whose middle column draws the place's list from
 * what the place shares above the split view (`PlaceListColumn`).
 */
export function TabColumns({
  build,
  sidebarShown = true,
  onSidebarShownChange = keepListShown,
  ...split
}: TabColumnsProps) {
  if (!APP_SIDEBAR) {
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

  // Note that the page stands bare in its screen's host under its screen's own header, as an iPhone's pushed page does, and a page that holds acts of its own, such as a thread's, stands them there itself (`StackColumnBar`).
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
