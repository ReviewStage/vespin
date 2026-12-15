import { iosAppRouteOfAddress, iosHostConnectCode } from "@repo/features/ios-app-links";
import { openURL } from "expo-linking";
import { useRouter } from "expo-router";
import { useCallback } from "react";
import { handHostConnect } from "./host-connect-link.js";
import { useHeldRoute } from "./inbox/use-held-route.js";
import { useOnTab } from "./tab-route.js";

export const LINK_OPENS = {
  OVER: "over",
  OUT_OF_SHEET: "out-of-sheet",
} as const;

export type LinkOpens = (typeof LINK_OPENS)[keyof typeof LINK_OPENS];

export const ON_TAB_ANCHORED = { withAnchor: true } as const;

export function openInSafari(address: string): void {
  openURL(address).catch((cause: unknown) => console.error("The address did not open.", cause));
}

export function useOpenLink(
  workspaceId?: string | undefined,
  opens: LinkOpens = LINK_OPENS.OVER,
): (address: string) => void {
  const router = useRouter();
  const onTab = useOnTab();
  const heldRoute = useHeldRoute();

  return useCallback(
    (address: string) => {
      const code = iosHostConnectCode(address);

      if (code !== undefined) {
        handHostConnect(code);

        return;
      }

      const linked = iosAppRouteOfAddress(address, workspaceId);
      const route = linked === undefined ? undefined : heldRoute(linked);

      if (route === undefined) openInSafari(address);
      else if (opens === LINK_OPENS.OUT_OF_SHEET) router.dismissTo(onTab(route), ON_TAB_ANCHORED);
      else router.push(onTab(route), ON_TAB_ANCHORED);
    },
    [router, onTab, workspaceId, opens, heldRoute],
  );
}
