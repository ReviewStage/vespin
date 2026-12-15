import { iosRouteAgent, iosTabOfGroup } from "@repo/features/ios-app-links";
import { IOS_PLACE_WORDS } from "@repo/features/ios-place-words";
import { CallAccessory, GLYPH, useColors } from "@repo/ui-native";
import { useQuickActionRouting } from "expo-quick-actions/router";
import { usePathname, useSegments } from "expo-router";
import { NativeTabs } from "expo-router/native-tabs";
import { useAccountFiles } from "../../../account-files.js";
import { hearChiefQuickAction, useChiefAsks } from "../../../agents/chief-ask.js";
import { useAppReadyFallback } from "../../../app-ready.js";
import { KeptPlaces } from "../../../kept-places.js";
import { useMemberPicturesFollow } from "../../../member-pictures.js";
import { useOpenKeptShare } from "../../../share-sheet.js";
import { APP_SIDEBAR, useSidebarChoiceLapse } from "../../../sidebar-shown.js";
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
  useOpenKeptShare(tab !== undefined);

  return null;
}

function PlacesSlot() {
  return (
    <>
      <KeptPlaces backBehavior="history" />
      <TabsKept />
    </>
  );
}

function AppTabs() {
  const colors = useColors();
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
          accessibilityLabel={IOS_PLACE_WORDS.SEARCH}
          testID="search-tab"
        >
          <NativeTabs.Trigger.Icon sf="magnifyingglass" />
          <NativeTabs.Trigger.Label>{IOS_PLACE_WORDS.SEARCH}</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
      </NativeTabs>
      <TabsKept />
    </>
  );
}
