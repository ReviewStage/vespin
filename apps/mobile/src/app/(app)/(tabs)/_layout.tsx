import { iosTabOfGroup } from "@repo/features/ios-app-links";
import { useQuickActionRouting } from "expo-quick-actions/router";
import { useSegments } from "expo-router";
import { useAccountFiles } from "../../../account-files.js";
import { hearChiefQuickAction, useChiefAsks } from "../../../agents/chief-ask.js";
import { useAppReadyFallback } from "../../../app-ready.js";
import { KeptPlaces } from "../../../kept-places.js";
import { useMemberPicturesFollow } from "../../../member-pictures.js";
import { useOpenKeptShare } from "../../../share-sheet.js";
import { useSidebarChoiceLapse } from "../../../sidebar-shown.js";
import { useTabSurfaceOpen } from "../../../surface-open.js";
import { tabGroupOf, useKeepStandingTab } from "../../../tab-route.js";

export default function TabsLayout() {
  return (
    <>
      <KeptPlaces backBehavior="history" />
      <TabsKept />
    </>
  );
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
