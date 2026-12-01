// split-columns.tsx -- a tab's list and its page in a regular window: beside each other in the tab's own split view, or on an iPad the page alone in the last column of the system's split view at the root, whose middle column draws the list itself.

import { IOS_TAB, type IosTab } from "@repo/features/ios-app-links";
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
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Dimensions, useWindowDimensions } from "react-native";
import type {
  SplitBehavior,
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
  /** A task, an agent, or a place whose list stands aside, whose page stands alone. */
  PAGE: "page",
} as const;

export type SidebarStep = (typeof SIDEBAR_STEP)[keyof typeof SIDEBAR_STEP];

/** The system's split view at the root, once it stands, for the page to be brought forward. */
let splitHost: SplitHostCommands | null = null;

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

/**
 * Brings the picked row's page forward on an iPad held upright, where the
 * system's split view stands the sidebar and the list over the page rather
 * than beside it, as Mail's list steps aside once a message is picked.
 * Note that a window wider than tall leaves the columns as they stand,
 * since its page already stands beside the list.
 */
export function showPickedPage(): void {
  if (!APP_SIDEBAR || !isUpright()) return;

  splitHost?.show(SPLIT_COLUMN.PAGE);
}

/**
 * Steps the sidebar aside on an iPad held upright, where the system's split
 * view stands it over the page, once a place or a task is picked in it: to
 * the place's list over the page, as Mail's mailboxes give way to a
 * mailbox's messages, or to the page alone for a task, an agent, or a place
 * whose list stands aside. Note that the list is shown by the split view's
 * own `show`, which hides the sidebar standing over it (react-native-screens'
 * patch, since UIKit's own does nothing for a column already visible under
 * another); a window wider than tall leaves the sidebar standing beside the
 * list.
 */
export function stepSidebarAside(step: SidebarStep): void {
  if (!APP_SIDEBAR || !isUpright()) return;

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
 * over it, but never again while the reader keeps the page alone after
 * putting the list away.
 */
export function useListOverEmptyPage(empty: boolean): void {
  const { width, height } = useWindowDimensions();
  const upright = width < height;

  useEffect(() => {
    if (empty && upright) showPlaceList();
  }, [empty, upright]);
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

/** The system split view's display modes that stand its list over the page, under the sidebar or not, as an upright window stands it. */
const LIST_OVER_MODES: ReadonlySet<string> = new Set<SplitDisplayMode>([
  DISPLAY_MODE.ONE_OVER,
  DISPLAY_MODE.TWO_OVER,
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

/** Where the root split view stands its list for the page: beside it or over it, its bar holding New task's compose (`ListComposeContext`), or away, aside at no width, folded away, or with no list column at all. */
export const LIST_PLACE = {
  BESIDE: "beside",
  OVER: "over",
  AWAY: "away",
} as const;

type ListPlace = (typeof LIST_PLACE)[keyof typeof LIST_PLACE];

/** Where the list column stands for the page (`LIST_PLACE`); away wherever no system split view stands, or it is collapsed to one column. */
const ListPlaceContext = createContext<ListPlace>(LIST_PLACE.AWAY);

/** Where the list stands for the page in a display mode: away while collapsed or aside at no width, else beside or over the page as the mode stands it, or away while the page stands alone. */
function listPlace(mode: string, listAside: boolean, collapsed: boolean): ListPlace {
  if (collapsed || listAside) return LIST_PLACE.AWAY;

  if (LIST_BESIDE_MODES.has(mode)) return LIST_PLACE.BESIDE;

  return LIST_OVER_MODES.has(mode) ? LIST_PLACE.OVER : LIST_PLACE.AWAY;
}

/** The display mode a split view held upright or wide opens in, which no event reports: the page alone in an upright window, under the overlay split behavior, and the sidebar beside a wide window's list. */
function openingMode(): string {
  return isUpright() ? DISPLAY_MODE.PAGE_ALONE : DISPLAY_MODE.TWO_BESIDE;
}

/**
 * The root split view's display, by the window's shape and its list column's:
 * an upright window stands the page alone at its full width, the list and
 * the sidebar over it (`SPLIT_BEHAVIOR`), as Mail and Notes stand theirs,
 * and a wide one the system's own choice; and what each column's bar leads
 * with where the system's own sidebar button can't stand, read from the
 * system's display mode as it changes (the toggle, the swipe, a turn of the
 * iPad) and from its collapse to one column, where the system's own bar
 * holds it. Note that the display mode is asked only by the window's shape,
 * which changes only as it turns, because the split view applies an asked
 * mode whenever it changes, and asking again for the page alone after the
 * list was shown over it put the list away under the reader.
 */
export function useSplitSidebar(listAside: boolean) {
  const { width, height } = useWindowDimensions();
  const upright = width < height;
  const [mode, setMode] = useState(openingMode);
  const [collapsed, setCollapsed] = useState(false);
  const asks = useSyncExternalStore(hearListAsks, () => listAsks);
  const answered = useRef(0);

  // Note that a list asked for is shown only once the place it belongs to stands its own column widths, since one asked from a place whose list stands aside at no width, as Tasks' does, came over the page at no width and the split view stood the page alone (vjnat11855, run 46781997565).
  useEffect(() => {
    if (asks === answered.current || listAside) return;

    answered.current = asks;

    if (isUpright()) splitHost?.show(SPLIT_COLUMN.LIST);
  }, [asks, listAside]);

  return {
    /** Show Sidebar while the list stands with the sidebar folded, for its bar to lead with; none otherwise. */
    showSidebar: !collapsed && listAlone(mode, upright) ? SHOW_SIDEBAR : undefined,
    /** The system's sidebar button as the page column's bar would hold it, for its pages to lead with; none while collapsed. */
    pageButton: collapsed ? undefined : pageButton(mode, listAside),
    /** Where the list stands for the page, its bar holding New task while it stands beside or over it. */
    listPlace: listPlace(mode, listAside, collapsed),
    /** How the split view stands its sidebar and list beside the page, by the window's shape. */
    behavior: upright ? SPLIT_BEHAVIOR.UPRIGHT : SPLIT_BEHAVIOR.WIDE,
    /** The display mode the window's shape asks for: the page alone upright, the system's own choice wide. */
    preferred: upright ? DISPLAY_MODE.PAGE_ALONE : DISPLAY_MODE.AUTOMATIC,
    props: {
      onDisplayModeWillChange: (event: { nativeEvent: { nextDisplayMode: string } }) =>
        setMode(event.nativeEvent.nextDisplayMode),
      onCollapse: () => setCollapsed(true),
      onExpand: () => setCollapsed(false),
    },
  };
}

/**
 * Whether a place stands its page alone in an iPad's page column beside the
 * sidebar, the root split view's list column standing aside at no width
 * while it stands: Tasks, whose tree the sidebar draws, as the desktop
 * stands a task beside its sidebar's tree (Dean's P1, Dec 1, 2026); and the
 * Inbox with its feed on (`EXPERIMENT.INBOX_FEED`), whose cards have no row
 * to open beside them. Note that it takes the place, so a pick can ask it of
 * the place it goes to before that place stands.
 */
export function listStandsAside(place: IosTab | undefined, feedOn: boolean): boolean {
  return place === IOS_TAB.TASKS || (place === IOS_TAB.INBOX && feedOn);
}

/**
 * What the root split view tells the columns under it, from its display
 * mode as `useSplitSidebar` reads it: what the list column's bar leads with,
 * Show Sidebar while the list stands with the sidebar folded
 * (`ShowSidebarContext`), then New task's `compose` (`ListComposeContext`);
 * and what the page column's pages lead with, the system's sidebar button
 * where its bar would hold it (`useShowSidebarAct`), and New task's compose
 * where no list stands beside or over them (`useListPlace`).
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
    <ListPlaceContext value={sidebar.listPlace}>
      <PageButtonContext value={sidebar.pageButton}>
        <ShowSidebarContext value={sidebar.showSidebar}>
          <ListComposeContext value={compose}>{children}</ListComposeContext>
        </ShowSidebarContext>
      </PageButtonContext>
    </ListPlaceContext>
  );
}

/** Where the root split view stands its list for the page, whose bar holds New task's compose while it stands beside or over it; away wherever no system split view stands. */
export function useListPlace(): ListPlace {
  return useContext(ListPlaceContext);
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
