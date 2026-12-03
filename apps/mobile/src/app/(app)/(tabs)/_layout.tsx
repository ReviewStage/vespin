// _layout.tsx -- the system tab bar on an iPhone: labeled glass tabs for Home, on the Tasks tab's route, DMs, with its count of unread conversations, the Inbox, with its count, and search, Automations a row of Home's rather than a tab, and over them the way back to a voice call standing; no Inbox while the member turned it off; a sidebar the system draws in a regular window, and hidden in a compact window while the Inbox stands in Select mode, as a conversation's own screen hides it (`TabStack`). An iPad stands the place its sidebar picked, with no tabs.

import { IOS_TAB, iosRouteAgent, iosTabOfGroup } from "@repo/features/ios-app-links";
import { IOS_PLACE_WORDS } from "@repo/features/ios-place-words";
import {
  CallAccessory,
  FailureNoticeColumn,
  GLYPH,
  useColors,
  useWindowSizeClass,
  WINDOW_SIZE_CLASS,
} from "@repo/ui-native";
import { useQuickActionRouting } from "expo-quick-actions/router";
import { Slot, usePathname, useRouter, useSegments } from "expo-router";
import { NativeTabs } from "expo-router/native-tabs";
import { useEffect, useState } from "react";
import { useAccountFiles } from "../../../account-files.js";
import { useDmsBadge } from "../../../agents/use-dms.js";
import { useInboxChoosingOn } from "../../../inbox/inbox-choosing.js";
import { useInboxShown, useKeepInboxShown } from "../../../inbox/inbox-shown.js";
import { useInboxTabBadge } from "../../../inbox/use-inbox-feed.js";
import { useMemberPicturesFollow } from "../../../member-pictures.js";
import { useNewTaskAfterSetup } from "../../../setup/setup-place.js";
import { APP_SIDEBAR, useSidebarChoiceLapse } from "../../../sidebar-shown.js";
import { SPLIT_TAB } from "../../../split-route.js";
import { useTabSurfaceOpen } from "../../../surface-open.js";
import { tabGroupOf, tabSegmentsOf, useKeepStandingTab } from "../../../tab-route.js";
import { useStandingCallCard } from "../../../voice-call.js";

/**
 * The way back to a call standing, in the tab bar's bottom accessory, full
 * over the bar and inline beside it once it has shrunk as a list scrolled.
 * Note that the system draws a copy for each placement, so it reads the
 * call from the provider rather than holding any of it. None stands while
 * `shown`, the agent whose page is in front, is the call's own.
 */
function CallWayBack({ shown }: { readonly shown: string | undefined }) {
  const placement = NativeTabs.BottomAccessory.usePlacement();
  const standing = useStandingCallCard(shown);

  if (standing === undefined) return null;

  return (
    <CallAccessory call={standing.card} inline={placement === "inline"} onOpen={standing.open} />
  );
}

/**
 * Whether the Inbox's own list stands in front, by the route's segments
 * (`(tabs)`, `(inbox)`, `inbox`, `[id]`): its root, or a thread of its own,
 * which a regular window hands straight back to the split view
 * (`useHandToSplit`), rather than a page pushed over it on its stack, such
 * as a thread's task; while a sheet such as New task or Settings stands
 * over the tabs, as it stood under the sheet.
 */
function useInboxListStands(segments: readonly string[]): boolean {
  const [group, first, ...rest] = tabSegmentsOf(segments);
  const tab = iosTabOfGroup(group);
  const stands = tab === IOS_TAB.INBOX && first === tab && rest.length <= 1;
  const [kept, keep] = useState(stands);

  useEffect(() => {
    if (tab !== undefined) keep(stands);
  }, [tab, stands]);

  return tab === undefined ? kept : stands;
}

// Note that nothing here draws the bar: the system draws it in Liquid Glass
// and minimizes it as a list scrolls down. Every tab keeps its label in any window, as Apple's own
// apps do, since a bar of icons alone read as empty. The selected tab is tinted in the brand's copper,
// and the Inbox, under a bell, carries the
// panel's count of what waits on you, hidden at
// none, its fill the attention fill, the light copper in either theme, since
// the system's white figures read at under 3:1 on the dark theme's accent,
// counted on the same threads the Inbox lists. Search is the system's search
// tab (`role="search"`), which the system stands on its own round glass at the
// bar's trailing end, and which keeps its field as it was left, as Apple's
// search tabs do: expo-router turns on UIKit's `automaticallyActivatesSearch`,
// which raised the keyboard at every tap, so it is turned off here, and
// `prominent` keeps Search on its own glass on iOS 27, where UIKit detaches a
// search tab only while that activation is on (iOS 26 detaches it always, and
// takes no `prominent`). Note that the bar holds no round + for New task, which
// held that round slot on iOS 27 and pushed Search in among the tabs, where
// four labeled tabs left the Inbox's count under the selected tab's glass
// (the developer, Nov 24, 2026); New task floats over the bar instead, as a
// round of the system's glass at the trailing foot of Home's, DMs' and
// Activity's own lists (`NewTaskFloatingAction`, round 4), as Slack stands
// its compose over its tabs, and stays the compose on Search's and
// Automations' bars (`useComposeAction`).
//
// The bar is `sidebarAdaptable` on an iPhone, as Apple's tab sidebar
// guidance has it: folded, iOS 27 stands the Duo's tabs as a glass rail on
// the outer display, and unfolded the bar becomes a sidebar rail. An iPad
// stands no tabs at all: its places are the app's own sidebar's, the first
// column of the system's split view at the root (`app/_layout.tsx`), as the
// panel's sidebar is, and the place picked stands alone here
// (`PlacesSlot`), so no bar moves to the top of the window, which the
// developer ruled out (Nov 23, 2026). Whether tabs stand at all is read by
// the device's idiom, so nothing mounts again as the window
// turns or resizes.
// Each tab's root stands its own
// list beside its detail in a regular window (`SplitView`), and Home, the
// Tasks tab turned over in round 4 (Nov 28, 2026), its route still
// `(tasks)`, keeps Automations, Unread, Pinned, Following, and the member's
// sections as groups atop its list (`homeGroups`).
// Tabs stay mounted across a fold, a rotation, or a resize, so each keeps
// the open thread or task.
// DMs, the reader's Managers and agents, carries how many of them read unread
// (`useDmsBadge`), hidden at none, in the same fill as Activity's.
// Each tab carries an id of its own (`home-tab`, `dms-tab`, `inbox-tab`, `search-tab`),
// since a list's title, a back button, and a split view's search field
// share their names, and a flow taps a tab by it.
//
// The Inbox stands only while the member keeps it on (the account's `inbox`
// preference), since with it off their agents post no threads, so the bar
// and a regular window's sidebar hold no Inbox and no count, and the router
// stands Tasks, the first tab left, wherever a route named the Inbox's own
// stack. Note that the bar standing another set of tabs mounts every tab
// again, as a + coming or going would, which happens only as the choice
// itself changes, since the host's first document, read before anything is
// drawn, carries it.
export default function TabsLayout() {
  return APP_SIDEBAR ? <PlacesSlot /> : <AppTabs />;
}

/**
 * What every place keeps once for all, tabs or not: the Inbox's setting,
 * the faces every row reads, New task after the app's setup, and the place
 * standing, counted and kept for a press to name a route on.
 */
function useTabsKept(): readonly string[] {
  useKeepInboxShown(useInboxShown());
  // The members of the workspace the phone works in, whose pictures every face reads, followed once for every tab.
  useMemberPicturesFollow();
  // The pictures and files kept for another account let go as this one signs in, however it came to.
  useAccountFiles();
  useSidebarChoiceLapse();
  // New task over the app setup's Finish just let in, where the workspace reaches a repository.
  useNewTaskAfterSetup();
  // A Home Screen quick action, the one that woke the app included, opens the route its `href` names, once the tabs stand, so a signed-out launch never acts on one.
  useQuickActionRouting();
  const segments: readonly string[] = useSegments();
  // Each tab counted as it comes to stand in front, which this layout hears anyway, rather than once as its list mounts.
  useTabSurfaceOpen(iosTabOfGroup(tabGroupOf(segments)));
  // The tab standing, which a press names a route on (`useOnTab`), kept here since this layout hears every route anyway.
  useKeepStandingTab();

  return segments;
}

/**
 * An iPad's places, with no tab bar: the place its sidebar picked stands
 * alone in the last column of the system's split view at the root
 * (`app/_layout.tsx`), its list in the column before it, as Mail stands a
 * mailbox, so no bar or tab sidebar of the system's stands beside the app's
 * own. Note that a place left is let go, as Mail lets a mailbox go, its
 * last pick kept for its return (`useSplitSelection`).
 */
function PlacesSlot() {
  const segments = useTabsKept();
  const inboxShown = useInboxShown();
  const router = useRouter();
  const onInbox = iosTabOfGroup(tabGroupOf(segments)) === IOS_TAB.INBOX;

  // Note that the Inbox turned off while it stands gives way to Tasks, as the iPhone's tab bar moves off a tab it hides, since the sidebar no longer offers it: by the same navigation the sidebar's Tasks row makes, heard only while a place's own route is focused, so never under a sheet such as Settings, only once it has gone.
  useEffect(() => {
    if (!inboxShown && onInbox) router.navigate(SPLIT_TAB.TASKS);
  }, [inboxShown, onInbox, router]);

  // Note that the page column is the notice's place for a press inside it, as the sidebar and the list are theirs (`app/_layout.tsx`), so a refusal stands within the page rather than across the list's edge.
  return (
    <FailureNoticeColumn>
      <Slot />
    </FailureNoticeColumn>
  );
}

/** The system's tab bar, on an iPhone, the iPhone Duo's either posture included. */
function AppTabs() {
  const colors = useColors();
  const inboxShown = useInboxShown();
  const waiting = useInboxTabBadge();
  const unreadDms = useDmsBadge();
  const segments = useTabsKept();
  const iconOnly = useWindowSizeClass() === WINDOW_SIZE_CLASS.COMPACT;
  const pathname = usePathname();
  const inboxListStands = useInboxListStands(segments);
  // Note that the call's own agent's page holds the call's presses in its composer, so the way back stands aside there rather than repeat them.
  const shownAgent = iosRouteAgent(pathname);
  const calling = useStandingCallCard(shownAgent) !== undefined;
  // Note that the Inbox's Select mode hides the bar only while the Inbox's own list stands, so a link that opens another place never leaves the bar hidden over it. A conversation hides it by its own screen instead, which the native stack moves with the push and the pop (`TabStack`).
  const choosing = useInboxChoosingOn() && inboxListStands;

  return (
    <NativeTabs
      hidden={iconOnly && choosing}
      minimizeBehavior="onScrollDown"
      sidebarAdaptable
      tintColor={colors.ACCENT}
      badgeBackgroundColor={colors.ATTENTION_FILL}
      badgeTextColor={colors.ON_ACCENT}
    >
      {/* Note that the accessory stands only while a call does, since the system keeps its room over the bar whatever it holds. */}
      {calling ? (
        <NativeTabs.BottomAccessory>
          <CallWayBack shown={shownAgent} />
        </NativeTabs.BottomAccessory>
      ) : null}
      {/* Note that the tab is Home in a compact window and Tasks in a regular one, the unfolded Duo's, whose list follows the desktop's sidebar (Dean, Dec 1, 2026); its id stays one, so a flow taps it either way. */}
      <NativeTabs.Trigger
        name="(tasks)"
        accessibilityLabel={iconOnly ? IOS_PLACE_WORDS.HOME : IOS_PLACE_WORDS.TASKS}
        testID="home-tab"
      >
        <NativeTabs.Trigger.Icon xcasset={iconOnly ? GLYPH.HOME : GLYPH.TASK} />
        <NativeTabs.Trigger.Label>
          {iconOnly ? IOS_PLACE_WORDS.HOME : IOS_PLACE_WORDS.TASKS}
        </NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(dms)" accessibilityLabel={IOS_PLACE_WORDS.DMS} testID="dms-tab">
        <NativeTabs.Trigger.Icon xcasset={GLYPH.DMS} />
        <NativeTabs.Trigger.Label>{IOS_PLACE_WORDS.DMS}</NativeTabs.Trigger.Label>
        {unreadDms === 0 ? null : (
          <NativeTabs.Trigger.Badge>{String(unreadDms)}</NativeTabs.Trigger.Badge>
        )}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger
        name="(inbox)"
        hidden={!inboxShown}
        accessibilityLabel={IOS_PLACE_WORDS.INBOX}
        testID="inbox-tab"
      >
        <NativeTabs.Trigger.Icon xcasset={GLYPH.ACTIVITY} />
        <NativeTabs.Trigger.Label>{IOS_PLACE_WORDS.INBOX}</NativeTabs.Trigger.Label>
        {/* Note that the badge is left out at none rather than marked hidden, since NativeTabs draws a badge that holds a value whatever its hidden says. */}
        {waiting === 0 ? null : (
          <NativeTabs.Trigger.Badge>{String(waiting)}</NativeTabs.Trigger.Badge>
        )}
      </NativeTabs.Trigger>
      {/* Note that Automations stands no tab, Home's first row pushing its list instead (round 4, Nov 28, 2026), so the bar holds four; its stack stays, an iPad's Automations place and every link to it standing on it. */}
      <NativeTabs.Trigger
        name="(automations)"
        hidden
        accessibilityLabel={IOS_PLACE_WORDS.AUTOMATIONS}
        testID="automations-tab"
      >
        <NativeTabs.Trigger.Icon xcasset={GLYPH.AUTOMATION} />
        <NativeTabs.Trigger.Label>{IOS_PLACE_WORDS.AUTOMATIONS}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger
        name="(search)"
        role="search"
        disableAutomaticSearchActivation
        prominent
        accessibilityLabel={IOS_PLACE_WORDS.SEARCH}
        testID="search-tab"
      >
        {/* Note that Search keeps the system's magnifier, since a search tab is iOS's own chrome. */}
        <NativeTabs.Trigger.Icon sf="magnifyingglass" />
        <NativeTabs.Trigger.Label>{IOS_PLACE_WORDS.SEARCH}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
