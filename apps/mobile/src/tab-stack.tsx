// tab-stack.tsx -- a tab's native stack: a large title in the ink on its root and inline ones on its pages, round glass back buttons, its items in the brand's copper, its bar clear over the brand's ground, the tab bar stepping aside for a conversation pushed in a compact window, and on an iPad its safe area measured in the page column it stands in.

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

/**
 * How many screens pushed over a screen in its own tab's stack let it rest
 * in React's Activity: two, so a screen two pages back rests. Note that it
 * is never one, because Expo Router rests a screen at one on focus alone
 * rather than on the pages over it (`useActivityMode`), so a sheet over the
 * tab, such as Settings, rested its root too, and the root's bar items,
 * which its effects declare, left the bar under the sheet and came back with
 * a jump as it closed.
 */
const COVERED_SCREENS_REST = 2;

/** The tab roots that stand a split view under no header of the stack's: the Inbox's and Tasks', by their routes in the stack. */
const SPLIT_ROOT = {
  INBOX: "inbox/index",
  TASKS: "tasks/index",
} as const;

const SPLIT_ROOTS: ReadonlySet<string> = new Set(Object.values(SPLIT_ROOT));

/** Every tab's root, by its route in the stack: the split roots and Search's, the screens that stand a large title. */
const TAB_ROOT = {
  ...SPLIT_ROOT,
  SEARCH: "search/index",
  AUTOMATIONS: "automations/index",
} as const;

const TAB_ROOTS: ReadonlySet<string> = new Set(Object.values(TAB_ROOT));

/** A route's own `index`, which its name in the stack holds and its address leaves off. */
const INDEX_SEGMENT = /(^|\/)index$/u;

/**
 * Whether a screen of the stack, by its route in it, sets the tab bar aside:
 * a conversation (`iosRouteHidesTabs`), read as its address,
 * `tasks/agent/[id]/index` as `/tasks/agent/[id]`, and the Activity list
 * while it stands in Select mode.
 */
function hidesTabs(routeName: string, choosing: boolean): boolean {
  if (routeName === SPLIT_ROOT.INBOX) return choosing;

  return iosRouteHidesTabs(`/${routeName.replace(INDEX_SEGMENT, "")}`);
}

/** An act as a header's own leading item, its glyph heard by its words, in the bar's ink. */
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

/**
 * A page of an iPad's tab stack, whatever words its bar stands (its own
 * `Stack.Screen` title, `StackColumnBar`'s path or title) standing at the
 * bar's leading edge, UIKit's own `.editor` style, as an agent's page
 * already stands its name, so every bar's words start at one edge (the iOS
 * engineer, Dec 1, 2026). Note that a page standing a large title stands no
 * probe, since the large title stands at the leading edge already; the page
 * itself keeps one place in the tree either way, because a tab root's options
 * turn its large title off a commit after it mounts on an iPad
 * (`TabColumns`), and a page moved in the tree mounted again, its own bar's
 * options cleared with it.
 */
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

/**
 * Every tab's stack: the system's own headers with no ground of their own
 * and no rule under them, and the back button the system's round glass
 * chevron alone, its items in the brand's tint. A tab's root names itself
 * in a large title under its bar, which collapses into the bar as its list
 * scrolls, as Mail, Notes and Reminders stand theirs (the developer, Nov 20,
 * 2026); a page pushed over it keeps its name small and inline. Note that the bar is left without a
 * ground, the screen's showing through it, because a bar painted opaque has
 * the system draw its buttons as flat discs rather than glass in the dark.
 * Note that a title, large or inline, is set in the ink rather than the
 * tint, which colors it too, because a page's name is words, not something
 * to press.
 *
 * A screen covered by pages pushed over it stands in React's Activity, as
 * Expo Router offers it (`activityEnabled`, SDK 58's replacement for
 * react-native-screens' `freezeOnBlur`): it stays drawn, so a back swipe
 * shows it as it was, but it renders after the screen in front, and its
 * effects stand down until it is in front again (`COVERED_SCREENS_REST`).
 *
 * In a compact window a conversation stands with no tab bar under it, as
 * Messages stands a chat, so its reply field holds the foot alone. Note
 * that the screen says so itself (`hidesBottomBarWhenPushed`, a prop our
 * react-native-screens patch adds), and the native stack moves its tab's
 * bar as it shows the screen, along the push or the pop, a back swipe
 * included and undone where the swipe is let go, rather than the tabs hiding
 * their bar by the route, because a route read in JavaScript changes only
 * once the pop has committed, and the bar came back half a second after
 * Back. The bar stands as the screen in front asks, so a page pushed over a
 * conversation that is no conversation itself, such as a task, stands it
 * again. Note that the Activity list asks too while it stands in Select mode,
 * whose bar at the foot takes the tab bar's place, because a conversation a
 * notification pushed over the list in Select mode pops back to it, and the
 * pop reads the list's own ask, where the tabs' `hidden` for Select mode
 * follows the route only once the pop has committed, and the bar stood over
 * the selection's bar for the length of the pop.
 *
 * The Inbox's and Tasks' roots stand no header of the stack's from their
 * first frame. Note that this is said here rather than only by the root's
 * own `Stack.Screen`, because that applies a frame after the root mounts, and
 * a split view mounting under the header's frame on iPadOS 26 kept its height
 * as a gap above both columns: Tasks', mounted on its first visit with its
 * rows already read, where the Inbox's mounts behind the launch's wait.
 *
 * A pushed page whose bar is drawn from what the stack already holds is
 * declared here too, as its screen module builds it, so its bar stands
 * from the push's first frame: an agent's or a Manager's (`agentRouteBar`)
 * and an Inbox thread's (`threadRouteBar`), each page filling in what it
 * reads after it mounts. Note that a page's own `Stack.Screen` and
 * `Stack.Toolbar` land a commit after the push mounts, and
 * react-native-screens applies a bar that moves mid-push only as the slide
 * ends, so a Manager's chat slid in under the Tasks list's bar items, and a
 * thread under the Inbox's, and each swapped to its own as it stood.
 */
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
      // Note that a page pushed in an iPad's page column comes forward, as Mail's message does once picked, because an upright window may stand the list or the sidebar over the column, and a pick there, such as an automation's or a search result's, pushes rather than picks beside the list; a page closing leaves the columns as they stand, and so does the stack's root, whose appearing as the app opens or a place is picked reports the same start of a transition, and which put away the list just brought over it (run 46873381476).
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
        // Note that an iPad names every place inline on its bar's row, as its list columns do (`ListColumn`), so a tab root's large title is a compact window's and the unfolded Duo's alone (STAG-7984's T3).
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
        // Note that a page pushed in an iPad's page column leads with the system's sidebar button beside its back button where the column's bar would hold it, as UIKit stands its own beside a pushed page's Back, since the UIKit bar holding it is hidden; a page's own leading items replace it.
        ...(pagesLead !== undefined &&
          !TAB_ROOTS.has(route.name) && {
            headerBackVisible: true,
            unstable_headerLeftItems: () => [leadingItem(pagesLead, colors.TEXT)],
          }),
        // Note that a Search result standing as its detail's root is said last, so a lead given its page above keeps its own items but never brings its Back again.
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

  // Note that on an iPad the stack measures its safe area in the page column it stands in, as expo-router measures the split view's other columns' and the thread panel the inspector's, rather than reading the window's, because the system stands the inspector over the page column's trailing side and tells the column so only through its safe area: read from the window, a Manager's chat kept its whole width under an open thread, its lines cut at the thread's edge.
  return APP_SIDEBAR ? <SafeAreaProvider>{stack}</SafeAreaProvider> : stack;
}
