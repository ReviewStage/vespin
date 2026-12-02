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
import { type NativeStackNavigationProp, Stack, useIsFocused, useNavigation } from "expo-router";
import {
  type ComponentProps,
  createContext,
  type ReactNode,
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
  /** The sidebar and the list over the page. */
  TWO_OVER: "twoOverSecondary",
  /** The sidebar and the list pushing the page aside. */
  TWO_DISPLACE: "twoDisplaceSecondary",
  /** The page alone. */
  PAGE_ALONE: "secondaryOnly",
  /** The system's own choice for the window. */
  AUTOMATIC: "automatic",
} as const satisfies Record<string, SplitDisplayMode>;

/** The system split view's columns the app brings forward, as react-native-screens names them. */
const SPLIT_COLUMN = {
  SIDEBAR: "primary",
  LIST: "supplementary",
  PAGE: "secondary",
} as const satisfies Record<string, SplitNavigableColumn>;

/**
 * How the system's split view stands its sidebar and list beside the page,
 * by the window's shape: over the page in an upright window, which stands
 * the page alone at its full width, as Mail and Notes stand a message or a
 * note held upright; the system's own choice in a wide one, the columns
 * beside each other.
 */
const SPLIT_BEHAVIOR = {
  UPRIGHT: "overlay",
  WIDE: "automatic",
} as const satisfies Record<string, SplitBehavior>;

/** Where a pick in an upright iPad's sidebar steps it aside to: the place's list, over the page, or the page itself. */
export const SIDEBAR_STEP = {
  /** A place with a list, which stands over the page, as Mail's mailboxes give way to a mailbox's messages. */
  LIST: "list",
  /** A task, an agent, or a place whose page stands beside a list in a wide window, whose page stands alone upright. */
  PAGE: "page",
  /** A place whose list stands aside at no width, as the Inbox feed's, whose page stands alone upright and beside the sidebar in a wide window. */
  LIST_ASIDE: "list-aside",
} as const;

export type SidebarStep = (typeof SIDEBAR_STEP)[keyof typeof SIDEBAR_STEP];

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

/** How many times a place's list was asked over an upright page (`askForList`), each shown by the root split view once the place stands its own column widths (`useSplitSidebar`). */
let listAsks = 0;

/** Who hears a place's list asked for. */
const listAskListeners = new Set<() => void>();

function hearListAsks(listener: () => void): () => void {
  listAskListeners.add(listener);

  return () => {
    listAskListeners.delete(listener);
  };
}

/** Asks for the place's list over the page, telling the root split view, which shows it once the place's column widths stand. */
function askForList(): void {
  listAsks += 1;

  for (const listener of listAskListeners) listener();
}

/** Whether the window stands upright, taller than wide, where the system's split view stands the page alone and the sidebar and the list over it. */
function isUpright(): boolean {
  const { width, height } = Dimensions.get("window");

  return width < height;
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

/**
/** The display mode a wide iPad's folded sidebar steps aside to once a pick is made in it: the list beside the page, as Mail's mailboxes step aside once a mailbox is picked. */
const SIDEBAR_ASIDE_MODE = DISPLAY_MODE.ONE_BESIDE;

/** Asks the root split view to stand in a display mode, once it stands (`useSplitSidebar`). */
let preferMode: ((mode: typeof SIDEBAR_ASIDE_MODE) => void) | null = null;

/**
 * Steps the sidebar aside once a place or a task is picked in it, where the
 * system's split view stands it over the page or the list. On an iPad held
 * upright, to the place's list over the page, as Mail's mailboxes give way
 * to a mailbox's messages, or to the page alone for a task, an agent, or a
 * place whose list stands aside; the list is shown by the split view's own
 * `show`, which hides the sidebar standing over it (react-native-screens'
 * patch, since UIKit's own does nothing for a column already visible under
 * another). On a wide one whose sidebar folds for a list widened at an
 * accessibility size, to the list beside the page, asked through the split
 * view's own `preferredDisplayMode`; a wide window standing the sidebar
 * beside the list leaves it standing there, read for the place picked, so
 * the Inbox feed, standing no list, keeps a wide window's sidebar beside it.
 */
export function stepSidebarAside(step: SidebarStep): void {
  if (!APP_SIDEBAR) return;

  if (!isUpright()) {
    if (!sidebarBeside(step !== SIDEBAR_STEP.LIST_ASIDE)) preferMode?.(SIDEBAR_ASIDE_MODE);

    return;
  }

  if (step === SIDEBAR_STEP.LIST) askForList();
  else splitHost?.show(SPLIT_COLUMN.PAGE);
}

/**
 * Brings the place's list over an upright iPad's page, as a pick of the
 * place in its sidebar does (`stepSidebarAside`), for a way into a place
 * that is its list, such as ⌘F into Search's field; a window wider than tall
 * already stands the list beside the page.
 */
export function showPlaceList(): void {
  stepSidebarAside(SIDEBAR_STEP.LIST);
}

/**
 * Brings the place's list over an upright iPad's page while the page has
 * nothing to show, such as the Inbox with no thread picked, or Search with
 * nothing found opened, as Mail opens a mailbox on its messages rather than
 * on an empty message: as the page first stands empty, as when the app
 * opens on it, as it comes back to empty, and as the window turns upright
 * over it, or as the split view expands from one column, but never again
 * while the reader keeps the page alone after
 * putting the list away. Note that an ask made while the empty page is
 * covered, such as a turn upright under a person opened from Search, waits
 * until the page is in front again, since the list then came over the page
 * covering it; that a page pushed over it and gone back from, such as a
 * person opened from Search's results or a conversation from DMs, brings the
 * list back as the page's own transition back in ends, since the push had
 * put the list away to stand the page (`TabStack`), and the reader goes back
 * to the list it came from, as Mail's Back returns to its messages, read
 * once that transition's other listeners have drawn, so a pick from the list
 * that waited on the same end, as `useSplitSelection`'s does, stands the
 * picked item rather than the list over it; and that coming back in front
 * alone, as a sheet over it such as Settings closes, asks nothing, since the
 * reader had put the list away and a sheet ends no transition of the page's
 * own.
 */
export function useListOverEmptyPage(empty: boolean): void {
  const { width, height } = useWindowDimensions();
  const upright = width < height;
  const inFront = useIsFocused();
  const expanded = useContext(SplitExpandedContext);
  const navigation = useNavigation<NativeStackNavigationProp<Record<string, undefined>>>();
  const asked = useRef(false);
  const [returns, setReturns] = useState(0);
  const answeredReturns = useRef(0);

  useEffect(
    () =>
      navigation.addListener("transitionEnd", (event) => {
        if (!event.data.closing) setReturns((count) => count + 1);
      }),
    [navigation],
  );

  // Note that a return is read in the draw after it, where a pick that waited on the same transition's end already stands, so the page it picked is never covered by the list.
  useEffect(() => {
    if (returns === answeredReturns.current) return;

    answeredReturns.current = returns;

    if (empty && upright && expanded) showPlaceList();
  }, [returns, empty, upright, expanded]);

  // Note that the split view expanding from one column, as a narrow window widens, asks as a turn upright does, since a list asked while it was collapsed was never shown.
  useEffect(() => {
    asked.current = empty && upright && expanded;
  }, [empty, upright, expanded]);

  useEffect(() => {
    if (!asked.current || !inFront) return;

    asked.current = false;
    showPlaceList();
  }, [empty, upright, expanded, inFront]);
}

/** The system split view's display modes that stand its list with the sidebar folded, beside the page or over it, where the system would stand its own sidebar button in the list's bar. */
const LIST_ALONE_MODES: ReadonlySet<string> = new Set<SplitDisplayMode>([
  DISPLAY_MODE.ONE_BESIDE,
  DISPLAY_MODE.ONE_OVER,
]);

/** The system split view's display modes that stand its list beside the page, holding New task's compose in its bar beside the page's (`ListComposeContext`), rather than over it or folded away. */
const LIST_BESIDE_MODES: ReadonlySet<string> = new Set<SplitDisplayMode>([
  DISPLAY_MODE.ONE_BESIDE,
  DISPLAY_MODE.TWO_BESIDE,
  DISPLAY_MODE.TWO_DISPLACE,
]);

/** The system split view's display modes that stand its sidebar beside the page, or pushing it aside, holding the system's own sidebar button in its bar. */
const SIDEBAR_BESIDE_MODES: ReadonlySet<string> = new Set<SplitDisplayMode>([
  DISPLAY_MODE.TWO_BESIDE,
  DISPLAY_MODE.TWO_DISPLACE,
]);

/**
 * Whether the list stands with the sidebar folded, its bar holding Show
 * Sidebar: in an upright window, whose list only ever stands over the page,
 * whenever the sidebar does not stand over it, so the list brought over the
 * page leads with it from its first frame rather than once the display mode
 * it went to is heard; in a wide one, while the display mode stands it alone.
 */
function listAlone(mode: string, upright: boolean): boolean {
  return upright ? mode !== DISPLAY_MODE.TWO_OVER : LIST_ALONE_MODES.has(mode);
}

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

/**
 * The system's sidebar button as it stands in the page column's bar while
 * the page stands alone, in its words and symbol, showing the list over the
 * page as the system's own does there; the list's own bar then leads with
 * Show Sidebar, as the system's does, for the sidebar over both. Note that
 * it stands in the page's own bar because the UIKit bar that would hold the
 * system's is hidden (react-native-screens' patch).
 */
const SHOW_LIST: BarAction = {
  label: "Show Sidebar",
  symbol: GLYPH.SHOW_SIDEBAR,
  onPress: () => splitHost?.show(SPLIT_COLUMN.LIST),
};

/**
 * The system's sidebar button as the page column's bar would hold it, for
 * every page of the column to lead with: none while the list stands beside
 * the page, whose bar holds it; Show Sidebar, showing the list over the
 * page, while the page stands alone or under the overlay, as an upright
 * window stands it; and where the list column stands aside at no width, as
 * the Inbox feed's does, Show Sidebar for the sidebar itself, unless the
 * sidebar stands beside the page.
 */
function pageButton(mode: string, listAside: boolean): BarAction | undefined {
  if (listAside) return SIDEBAR_BESIDE_MODES.has(mode) ? undefined : SHOW_SIDEBAR;

  return LIST_BESIDE_MODES.has(mode) ? undefined : SHOW_LIST;
}

/** The system's sidebar button as a page column's pages lead with it (`pageButton`); none wherever no system split view stands, or it is collapsed. */
const PageButtonContext = createContext<BarAction | undefined>(undefined);

/** Whether the root split view stands its list beside the page, holding New task's compose (`ListComposeContext`); false wherever none stands, while it is collapsed to one column, and while the list stands over the page, aside, or folded away. */
const ListStandsContext = createContext(false);

/** Whether the root split view stands its columns rather than collapsed to one, as in Slide Over; true wherever none stands. */
const SplitExpandedContext = createContext(true);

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

/** The display mode a split view opens in, which no event reports: the page alone in an upright window, under the overlay split behavior; the sidebar beside the list where a wide window stands it there (`sidebarBeside`), and folded otherwise. */
function openingMode(): string {
  if (isUpright()) return DISPLAY_MODE.PAGE_ALONE;

  return sidebarBeside() ? DISPLAY_MODE.TWO_BESIDE : DISPLAY_MODE.ONE_BESIDE;
}

/**
 * The root split view's display, by the window's shape and its list column's:
 * an upright window stands the page alone at its full width, the list and
 * the sidebar over it (`SPLIT_BEHAVIOR`), as Mail and Notes stand theirs,
 * and a wide one the system's own choice; and what each column's bar leads
 * with where the system's own sidebar button can't stand, read from the
 * system's display mode as it changes (the toggle, the swipe, a turn of the
 * iPad) and from its collapse to one column, where the system's own bar
 * holds it. Note that an upright window asks only for the page alone, which
 * changes only as it turns, because the split view applies an asked mode
 * whenever it changes, and asking again for the page alone after the list
 * was shown over it put the list away under the reader; a wide one asks for
 * the list beside the page only as a pick steps its folded sidebar aside
 * (`stepSidebarAside`), until the split view stands in it.
 */
export function useSplitSidebar(listAside: boolean) {
  const { width, height } = useWindowDimensions();
  const upright = width < height;
  const [mode, setMode] = useState(openingMode);
  const [collapsed, setCollapsed] = useState(false);
  // The display mode a pick in a wide window's folded sidebar asked for, held only until the split view stands in it, so the toggle, the swipe, and a turn of the iPad keep the system's own choice after it.
  const [aside, setAside] = useState<typeof SIDEBAR_ASIDE_MODE | undefined>(undefined);

  useEffect(() => {
    preferMode = setAside;

    return () => {
      preferMode = null;
    };
  }, []);

  const asks = useSyncExternalStore(hearListAsks, () => listAsks);
  const answered = useRef(0);

  // Note that a list asked for is shown only once the place it belongs to stands its own column widths, since one asked from a place whose list stands aside at no width, as Tasks' does, came over the page at no width and the split view stood the page alone (vjnat11855, run 46781997565); and never while the split view is collapsed to one column, as in Slide Over, where showing the list would take the page away.
  useEffect(() => {
    if (asks === answered.current || listAside) return;

    answered.current = asks;

    if (isUpright() && !collapsed) splitHost?.show(SPLIT_COLUMN.LIST);
  }, [asks, listAside, collapsed]);

  return {
    /** Show Sidebar while the list stands with the sidebar folded, for its bar to lead with; none otherwise. */
    showSidebar: !collapsed && listAlone(mode, upright) ? SHOW_SIDEBAR : undefined,
    /** The system's sidebar button as the page column's bar would hold it, for its pages to lead with; none while collapsed. */
    pageButton: collapsed ? undefined : pageButton(mode, listAside),
    /** Whether the split view stands its columns rather than collapsed to one. */
    expanded: !collapsed,
    /** Whether the list stands beside the page with New task in its bar, rather than over it, aside, folded away, or the split view collapsed to one column. */
    listStands: !collapsed && !listAside && LIST_BESIDE_MODES.has(mode),
    /** How the split view stands its sidebar and list beside the page, by the window's shape. */
    behavior: upright ? SPLIT_BEHAVIOR.UPRIGHT : SPLIT_BEHAVIOR.WIDE,
    /** Whether a swipe brings the sidebar and the list in and out, as the system's own does: never while the list alone stands over the page, so a swipe across a row reaches the row's own swipe acts, as Mail's list over a message keeps them, rather than bringing the sidebar over the list (run 46914533565's managers lane). */
    presentsWithGesture: mode !== DISPLAY_MODE.ONE_OVER,
    /** The display mode the window's shape asks for: the page alone upright; wide, the one a pick in a folded sidebar asked for, or the system's own choice. */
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

/**
 * What the root split view tells the columns under it, from its display
 * mode as `useSplitSidebar` reads it: what the list column's bar leads with,
 * Show Sidebar while the list stands with the sidebar folded
 * (`ShowSidebarContext`), then New task's `compose` (`ListComposeContext`);
 * and what the page column's pages lead with, the system's sidebar button
 * where its bar would hold it (`useShowSidebarAct`), and New task's compose
 * where no list stands beside them (`useListStands`).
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
    <SplitExpandedContext value={sidebar.expanded}>
      <ListStandsContext value={sidebar.listStands}>
        <PageButtonContext value={sidebar.pageButton}>
          <ShowSidebarContext value={sidebar.showSidebar}>
            <ListComposeContext value={compose}>{children}</ListComposeContext>
          </ShowSidebarContext>
        </PageButtonContext>
      </ListStandsContext>
    </SplitExpandedContext>
  );
}

/** Whether the root split view stands its list beside the page, whose bar then holds New task's compose; false wherever no system split view stands. */
export function useListStands(): boolean {
  return useContext(ListStandsContext);
}

/** The system's sidebar button as the page column's bar would hold it, for a page to lead with where the system's own can't stand: Show Sidebar, showing the list over a page standing alone, or the sidebar beside a list standing aside; none while the list stands beside the page, while the split view is collapsed, and wherever none stands. */
export function useShowSidebarAct(): BarAction | undefined {
  return useContext(PageButtonContext);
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
