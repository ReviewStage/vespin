// tab-stack.tsx -- a tab's native stack: a large title in the ink on its root and inline ones on its pages, round glass back buttons, its items in the brand's copper, its bar clear over the brand's ground.

import {
  BAR_TITLE,
  type BarAction,
  glyphSymbol,
  StackSubtitle,
  useBarScheme,
  useColors,
} from "@repo/ui-native";
import { Stack } from "expo-router";
import type { ReactElement } from "react";
import { agentRouteBar, useAgentRouteBarReads } from "./screens/agent-screens.js";
import { threadRouteBar } from "./screens/inbox-screens.js";
import { useFeedStandsAlone } from "./screens/place-columns.js";
import { APP_SIDEBAR } from "./sidebar-shown.js";
import { useShowSidebarAct } from "./split-columns.js";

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

/**
 * Show Sidebar for every page pushed over an iPad's Activity feed while the
 * sidebar is folded, as the feed's own bar leads with it
 * (`InboxFeedPage`), since the list column, whose bar holds it beside any
 * other place's pages, stands at no width beside the feed; none elsewhere.
 */
function useFeedPagesLead(): BarAction | undefined {
  const showSidebar = useShowSidebarAct();
  const feedAlone = useFeedStandsAlone();

  return feedAlone ? showSidebar : undefined;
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
 * A page of an iPad's tab stack, its bar's words standing at the bar's
 * leading edge, UIKit's own `.editor` style, as an agent's page already
 * stands its name: a page with no heading of its own, such as an agent's or
 * a page an agent showed, its name, and one that heads itself, such as a
 * task, a pull request, or a thread, only its path, so every bar's words
 * start at one edge and no page names itself twice (the iOS engineer, Dec 1,
 * 2026). Note that a page standing a large title stands no probe, since the
 * large title stands at the leading edge already; the page itself keeps one
 * place in the tree either way, because a tab root's options turn its large
 * title off a commit after it mounts on an iPad (`TabColumns`), and a page
 * moved in the tree mounted again, its own bar's options cleared with it.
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
  const feedLead = useFeedPagesLead();

  return (
    <Stack
      activityEnabled={COVERED_SCREENS_REST}
      {...(APP_SIDEBAR ? { screenLayout: leadingTitleLayout } : {})}
      screenOptions={({ route }) => ({
        headerUserInterfaceStyle: scheme,
        headerTintColor: colors.TEXT,
        headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
        headerBackButtonDisplayMode: "minimal",
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.GROUND },
        ...(TAB_ROOTS.has(route.name) && {
          headerLargeTitleEnabled: true,
          headerLargeTitleStyle: { color: colors.TEXT },
          headerLargeTitleShadowVisible: false,
        }),
        ...(SPLIT_ROOTS.has(route.name) && { headerShown: false }),
        // Note that a page pushed over the iPad's Activity feed leads with Show Sidebar beside its back button while the sidebar is folded, as UIKit stands its own button beside a pushed page's Back, since the list column holding it elsewhere stands at no width; a page's own leading items replace it.
        ...(feedLead !== undefined &&
          !TAB_ROOTS.has(route.name) && {
            headerBackVisible: true,
            unstable_headerLeftItems: () => [leadingItem(feedLead, colors.TEXT)],
          }),
      })}
    >
      {agentRouteBar(agentBarReads)}
      {threadRouteBar()}
    </Stack>
  );
}
