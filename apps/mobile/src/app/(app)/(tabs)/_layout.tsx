import { iosTabOfGroup } from "@repo/features/ios-app-links";
import { useQuickActionRouting } from "expo-quick-actions/router";
import { useSegments } from "expo-router";
import { useAccountFiles } from "../../../account-files.js";
import { hearChiefQuickAction, useChiefAsks } from "../../../agents/chief-ask.js";
import { useAppReadyFallback } from "../../../app-ready.js";
import { ChatWarmup } from "../../../chat-warmup.js";
import { KeptPlaces } from "../../../kept-places.js";
import { useMemberPicturesFollow } from "../../../member-pictures.js";
import { useMountedScreensCount } from "../../../mounted-screens-count.js";
import { useOpenKeptShare } from "../../../share-sheet.js";
import { useSidebarChoiceLapse } from "../../../sidebar-shown.js";
import { useTabSurfaceOpen } from "../../../surface-open.js";
import { tabGroupOf, useKeepStandingTab } from "../../../tab-route.js";
import { TouchWatch } from "../../../touch-quiet.js";
import { CallDockOver } from "../../../voice-call.js";

export default function TabsLayout() {
  return (
    <TouchWatch>
      <CallDockOver>
        <KeptPlaces backBehavior="history" />
      </CallDockOver>
      <TabsKept />
      <TabRouteKeeper />
      <ChiefAsksKeeper />
      <ChatWarmup />
    </TouchWatch>
  );
}

function TabsKept() {
  useMemberPicturesFollow();
  useAccountFiles();
  useSidebarChoiceLapse();
  useQuickActionRouting(hearChiefQuickAction);
  useAppReadyFallback();
  useMountedScreensCount();

  return null;
}

function TabRouteKeeper() {
  const segments: readonly string[] = useSegments();
  const tab = iosTabOfGroup(tabGroupOf(segments));
  useTabSurfaceOpen(tab);
  useKeepStandingTab();
  useOpenKeptShare(tab !== undefined);

  return null;
}

function ChiefAsksKeeper() {
  useChiefAsks();

  return null;
}
