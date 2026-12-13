import { IOS_TAB, iosRouteAgent, iosTabOfGroup } from "@repo/features/ios-app-links";
import { IOS_PLACE_WORDS } from "@repo/features/ios-place-words";
import {
  CallAccessory,
  FailureNoticeColumn,
  GLYPH,
  type HeldValue,
  heldValue,
  useColors,
  useHeldValue,
} from "@repo/ui-native";
import { useQuickActionRouting } from "expo-quick-actions/router";
import { usePathname, useRouter, useSegments } from "expo-router";
import { NativeTabs } from "expo-router/native-tabs";
import { useEffect, useLayoutEffect, useState } from "react";
import { useAccountFiles } from "../../../account-files.js";
import { hearChiefQuickAction, useChiefAsks } from "../../../agents/chief-ask.js";
import { useDmsBadge } from "../../../agents/use-dms.js";
import { useAppReadyFallback } from "../../../app-ready.js";
import { useInboxShown, useKeepInboxShown } from "../../../inbox/inbox-shown.js";
import { useInboxTabBadge } from "../../../inbox/use-inbox-feed.js";
import { KeptPlaces } from "../../../kept-places.js";
import { useMemberPicturesFollow } from "../../../member-pictures.js";
import { useOpenKeptShare } from "../../../share-sheet.js";
import { APP_SIDEBAR, useSidebarChoiceLapse } from "../../../sidebar-shown.js";
import { SPLIT_TAB } from "../../../split-route.js";
import { useTabSurfaceOpen } from "../../../surface-open.js";
import { tabGroupOf, useKeepStandingTab } from "../../../tab-route.js";
import { useStandingCallCard } from "../../../voice-call.js";

function CallWayBack({ shown }: { readonly shown: string | undefined }) {
  const placement = NativeTabs.BottomAccessory.usePlacement();
  const standing = useStandingCallCard(shown);

  if (standing === undefined) return null;

  return (
    <CallAccessory call={standing.card} inline={placement === "inline"} onOpen={standing.open} />
  );
}

export default function TabsLayout() {
  return APP_SIDEBAR ? <PlacesSlot /> : <AppTabs />;
}

function TabsKept() {
  const inboxShown = useInboxShown();
  useKeepInboxShown(inboxShown);
  useMemberPicturesFollow();
  useAccountFiles();
  useSidebarChoiceLapse();
  useChiefAsks();
  useQuickActionRouting(hearChiefQuickAction);
  const segments: readonly string[] = useSegments();
  useAppReadyFallback();
  const tab = iosTabOfGroup(tabGroupOf(segments));
  useTabSurfaceOpen(tab);
  useKeepStandingTab();
  useOpenKeptShare(tab !== undefined && (tab !== IOS_TAB.INBOX || inboxShown));

  return null;
}

function InboxBadgeCounted({ into }: { readonly into: HeldValue<number> }) {
  const waiting = useInboxTabBadge();

  useLayoutEffect(() => into.set(waiting), [into, waiting]);

  return null;
}

function PlacesSlot() {
  const segments: readonly string[] = useSegments();
  const inboxShown = useInboxShown();
  const router = useRouter();
  const onInbox = iosTabOfGroup(tabGroupOf(segments)) === IOS_TAB.INBOX;

  useEffect(() => {
    if (!inboxShown && onInbox) router.navigate(SPLIT_TAB.TASKS);
  }, [inboxShown, onInbox, router]);

  return (
    <>
      <FailureNoticeColumn>
        <KeptPlaces backBehavior="history" />
      </FailureNoticeColumn>
      <TabsKept />
    </>
  );
}

function AppTabs() {
  const colors = useColors();
  const inboxShown = useInboxShown();
  const [inboxBadge] = useState(() => heldValue(0));
  const waiting = useHeldValue(inboxBadge);
  const unreadAgents = useDmsBadge();
  const pathname = usePathname();
  const shownAgent = iosRouteAgent(pathname);
  const calling = useStandingCallCard(shownAgent) !== undefined;

  return (
    <>
      <NativeTabs
        minimizeBehavior="onScrollDown"
        sidebarAdaptable
        tintColor={colors.ACCENT}
        badgeBackgroundColor={colors.ATTENTION_FILL}
        badgeTextColor={colors.ON_ACCENT}
      >
        {calling ? (
          <NativeTabs.BottomAccessory>
            <CallWayBack shown={shownAgent} />
          </NativeTabs.BottomAccessory>
        ) : null}
        <NativeTabs.Trigger
          name="(agents)"
          accessibilityLabel={IOS_PLACE_WORDS.HOME}
          testID="agents-tab"
        >
          <NativeTabs.Trigger.Icon xcasset={GLYPH.HOME} />
          <NativeTabs.Trigger.Label>{IOS_PLACE_WORDS.HOME}</NativeTabs.Trigger.Label>
          {unreadAgents === 0 ? null : (
            <NativeTabs.Trigger.Badge>{String(unreadAgents)}</NativeTabs.Trigger.Badge>
          )}
        </NativeTabs.Trigger>
        <NativeTabs.Trigger
          name="(inbox)"
          hidden={!inboxShown}
          accessibilityLabel={IOS_PLACE_WORDS.INBOX}
          testID="inbox-tab"
        >
          <NativeTabs.Trigger.Icon xcasset={GLYPH.INBOX} />
          <NativeTabs.Trigger.Label>{IOS_PLACE_WORDS.INBOX}</NativeTabs.Trigger.Label>
          {waiting === 0 ? null : (
            <NativeTabs.Trigger.Badge>{String(waiting)}</NativeTabs.Trigger.Badge>
          )}
        </NativeTabs.Trigger>
        <NativeTabs.Trigger
          name="(more)"
          accessibilityLabel={IOS_PLACE_WORDS.MORE}
          testID="more-tab"
        >
          <NativeTabs.Trigger.Icon sf="ellipsis" />
          <NativeTabs.Trigger.Label>{IOS_PLACE_WORDS.MORE}</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger
          name="(tasks)"
          hidden
          accessibilityLabel={IOS_PLACE_WORDS.TASKS}
          testID="tasks-tab"
        >
          <NativeTabs.Trigger.Icon xcasset={GLYPH.TASK} />
          <NativeTabs.Trigger.Label>{IOS_PLACE_WORDS.TASKS}</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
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
          <NativeTabs.Trigger.Icon sf="magnifyingglass" />
          <NativeTabs.Trigger.Label>{IOS_PLACE_WORDS.SEARCH}</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
      </NativeTabs>
      <TabsKept />
      <InboxBadgeCounted into={inboxBadge} />
    </>
  );
}
