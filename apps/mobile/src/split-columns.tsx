// split-columns.tsx -- a tab's list and its page in a regular window: beside each other in the tab's own split view, or on an iPad the page alone in the last column of the system's split view at the root, whose middle column draws the list itself.

import {
  type BarAction,
  type ColumnWidth,
  GLYPH,
  ListComposeContext,
  listColumnWidth,
  PAGE_LEAST_WIDTH,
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
  useSyncExternalStore,
} from "react";
import { Dimensions, useWindowDimensions } from "react-native";
import type {
  SplitColumnMetrics,
  SplitDisplayMode,
  SplitHostCommands,
  SplitNavigableColumn,
} from "react-native-screens/experimental";
import { APP_SIDEBAR } from "./sidebar-shown.js";
import { StackColumnBar } from "./stack-column-bar.js";

/** How wide the sidebar stands up to the accessibility sizes, and how far a person drags it, as Mail's mailboxes do. */
const SIDEBAR_WIDTH = { min: 260, ideal: 320, max: 380 } as const;

/** How wide the list stands up to the accessibility sizes, and how far a person drags it, as Mail's messages do: it can't be folded away, but its edge moves. */
const LIST_WIDTH = { min: 280, ideal: 340, max: 480 } as const;

/**
 * How wide the inspector stands, holding a Manager chat's open thread
 * beside the chat (`thread-panel.tsx`), as the desktop's thread pane opens
 * no narrower than its own least width (`THREAD_PANE` in
 * `desktop-agent-page.tsx`): wide enough for the thread's composer, its
 * field, Dictate and Send in a row, which the system's own 280 pt left
 * past the screen's edge, and no wider than the pane opens at, so a
 * portrait window still leaves the chat beside it more than the desktop's
 * least chat width.
 */
const INSPECTOR_WIDTH = { min: 320, ideal: 320, max: 420 } as const;

/** The inspector's widths, the same in every display mode, as the split view's bridge names them. */
const INSPECTOR_METRICS = {
  minimumInspectorColumnWidth: INSPECTOR_WIDTH.min,
  preferredInspectorColumnWidthOrFraction: INSPECTOR_WIDTH.ideal,
  maximumInspectorColumnWidth: INSPECTOR_WIDTH.max,
} as const satisfies SplitColumnMetrics;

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

/**
 * Whether the window stands the sidebar beside the list: one wider than
 * tall, as the system's split view stands them; an upright one folds the
 * sidebar over the list, as does a wide one whose list an accessibility
 * size widened (`listColumnWidth`) past where the sidebar and the page
 * still fit beside it, since the page holds its least width there
 * (`columnMetrics`). Note that a place standing no list, the Inbox feed
 * alone (`feedAloneMetrics`), takes no room of the list's, so a wide
 * window stands its sidebar beside the feed whatever the list's width.
 */
function sidebarBeside(listStands = true): boolean {
  const { width, height, fontScale } = Dimensions.get("window");
  const screen = Dimensions.get("screen");
  const sidebar = listColumnWidth(SIDEBAR_WIDTH, fontScale, width, screen);
  const list = listColumnWidth(LIST_WIDTH, fontScale, width, screen);
  const widened = list !== LIST_WIDTH && listStands;

  if (width < height) return false;

  return !widened || sidebar.min + list.ideal + PAGE_LEAST_WIDTH <= width;
}

/** Keeps the root split view's commands, as its `ref`. */
export function keepSplitHost(commands: SplitHostCommands | null): void {
  splitHost = commands;
}

/** Whether the app's places stand, as the screens under the root say it (`useHoldPlacesStanding`); none until they say so. */
let placesStanding = false;

const placesListeners = new Set<() => void>();

function subscribePlaces(listener: () => void): () => void {
  placesListeners.add(listener);

  return () => placesListeners.delete(listener);
}

function readPlacesStanding(): boolean {
  return placesStanding;
}

/**
 * Says whether the app's places, the tabs, stand under the root split view,
 * from the screens that choose them (`(app)/_layout.tsx`), which stand
 * below the split view; the root reads it (`usePlacesStanding`). Note that
 * the screens hold the answer rather than the root reading the account
 * again, since the setup gate holds a follow and a state of its own, which
 * a second read would hold twice.
 */
export function useHoldPlacesStanding(standing: boolean): void {
  useEffect(() => {
    placesStanding = standing;

    for (const listener of placesListeners) listener();
  }, [standing]);
}

/** Whether the app's places stand, so the root split view stands its sidebar and list beside them; false while the sign-in, setup, the update screen, or a scratch page stands alone. */
export function usePlacesStanding(): boolean {
  return useSyncExternalStore(subscribePlaces, readPlacesStanding);
}

/**
 * Brings the picked row's page forward on an iPad held upright, where the
 * system's split view stands the sidebar and the list over the page rather
 * than beside it, as Mail's list steps aside once a message is picked, or
 * on a wide one whose sidebar folds for a list widened at an accessibility
 * size. Note that a window standing the sidebar beside the list leaves the
 * columns as they stand, since its page already stands beside the list.
 */
export function showPickedPage(): void {
  if (!APP_SIDEBAR || sidebarBeside()) return;

  splitHost?.show(SPLIT_COLUMN.PAGE);
}

/** The display mode an upright iPad's sidebar steps aside to once a pick is made in it: the list beside the page, as Mail's mailboxes step aside once a mailbox is picked. */
const SIDEBAR_ASIDE_MODE = DISPLAY_MODE.ONE_BESIDE;

/** Asks the root split view to stand in a display mode, once it stands (`useSplitSidebar`). */
let preferMode: ((mode: typeof SIDEBAR_ASIDE_MODE) => void) | null = null;

/**
 * Steps the sidebar aside on an iPad held upright, or a wide one whose
 * sidebar folds for a list widened at an accessibility size, where the
 * system's split view stands it over the list, once a place or a task is
 * picked in it.
 * Note that it asks for the display mode through the split view's own
 * `preferredDisplayMode`, since `show()` does nothing for a column already
 * visible under the overlay, which left the sidebar over the list after a
 * place was picked again (vjipadmain's failure-notice lane); a window
 * standing the sidebar beside the list leaves it standing there, read for
 * the place picked (`listStands`), so the Inbox feed, standing no list,
 * keeps a wide window's sidebar beside it.
 */
export function stepSidebarAside(listStands: boolean): void {
  if (!APP_SIDEBAR || sidebarBeside(listStands)) return;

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

/**
 * The least width the page is held at while nothing is widened, once a
 * widened list has held it at `PAGE_LEAST_WIDTH`: none. Note that the
 * split view's bridge skips a width it is handed none of, so the floor would
 * otherwise outlast the accessibility size that set it.
 */
const PAGE_FLOOR_LIFTED = 0;

/**
 * The root split view's column widths (`columnMetrics`) with the sidebar's
 * and the list's as the reader's text size stands them
 * (`useRootColumnWidth`), so past the accessibility sizes a place's or a
 * group's name wraps between its words in either ("Automations",
 * "Managers" whole). Note that a list widened there holds the page at least
 * `PAGE_LEAST_WIDTH`, so where the sidebar, the list and the page no longer
 * fit side by side the system folds the sidebar over the list, as it does
 * in an upright window, rather than squeezing the page; once that floor
 * was set (`floored`), a list no longer widened lifts it, and a split view
 * that never set one leaves the page's least width the system's own.
 */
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

/**
 * The widths while the Inbox feed stands alone in the page column beside
 * the sidebar (`useFeedStandsAlone`), as Reminders stands a list beside its
 * lists: the sidebar's as the reader's text size stands them, and the list
 * column at no width, which a person cannot drag open, with no floor of the
 * page's set beside it. Note that the split view stays three columns and its
 * list column only stands aside, because UIKit's three-column split view has
 * no display mode that stands the sidebar beside the page without the list,
 * and a split view of two columns is another split view, built anew with the
 * whole window whenever the root's count of columns changes; and that the
 * list's preferred width is left unset, which the split view's bridge skips,
 * so its maximum alone holds it at none and it comes back at its own width,
 * since a preferred width of none would be read as a fraction.
 */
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

/** A root split view's column's widths at the reader's text size in the window, no wider than the screen held upright leaves room for (`listColumnWidth`), so a turn of a full-screen iPad changes none of them. */
function useRootColumnWidth(base: ColumnWidth): ColumnWidth {
  const { width, fontScale } = useWindowDimensions();

  return listColumnWidth(base, fontScale, width, Dimensions.get("screen"));
}

/** The root split view's column widths as the window and the reader's text size stand, the list column standing aside while the Inbox feed stands alone (`feedAlone`). */
export function useColumnWidths(feedAlone: boolean) {
  const sidebar = useRootColumnWidth(SIDEBAR_WIDTH);
  const list = useRootColumnWidth(LIST_WIDTH);
  const widened = list !== LIST_WIDTH && !feedAlone;
  const [floored, setFloored] = useState(false);

  // Note that the page's floor is known set from the first widened layout on, for as long as the split view stands, so a return to a standard size, or the feed standing alone, lifts it.
  useEffect(() => {
    if (widened) setFloored(true);
  }, [widened]);

  if (feedAlone) return feedAloneMetrics(sidebar, floored);

  return columnMetrics(sidebar, list, floored);
}

/** The display mode a split view opens in, which no event reports: the sidebar beside the list where the window stands it there (`sidebarBeside`), and folded otherwise. */
function openingMode(): string {
  return sidebarBeside() ? DISPLAY_MODE.TWO_BESIDE : DISPLAY_MODE.ONE_BESIDE;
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
