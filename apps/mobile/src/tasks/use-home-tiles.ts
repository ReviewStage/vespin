import { AUTOMATION_PHONE_WORDS } from "@repo/features/automation-words";
import { HOME_TILE, type HomeTile, homeTiles } from "@repo/features/home-groups-model";
import { iosRouteOnTab } from "@repo/features/ios-app-links";
import { LATER_LIST_WORDS } from "@repo/features/later-list-words";
import { GLYPH, type HomeTileShown } from "@repo/ui-native";
import { useRouter } from "expo-router";
import { useMemo } from "react";
import { AUTOMATIONS_ROUTE } from "../automations/automation-routes.js";
import { useWorkspaceAutomations } from "../automations/use-automations.js";
import { LATER_ROUTE } from "../later/later-route.js";
import { useLaterRows } from "../later/use-later.js";
import { useOwnTab } from "../tab-route.js";

function tileShown(tile: HomeTile, open: (route: string) => void): HomeTileShown | undefined {
  switch (tile.kind) {
    case HOME_TILE.CATCH_UP:
      return undefined;
    case HOME_TILE.LATER:
      return {
        key: tile.kind,
        glyph: GLYPH.LATER,
        label: LATER_LIST_WORDS.TITLE,
        count: tile.count,
        onPress: () => open(LATER_ROUTE),
      };
    case HOME_TILE.AUTOMATIONS:
      return {
        key: tile.kind,
        glyph: GLYPH.AUTOMATION,
        label: AUTOMATION_PHONE_WORDS.TITLE,
        count: tile.count,
        onPress: () => open(AUTOMATIONS_ROUTE),
      };
  }
}

export function useHomeTiles(workspaceId: string | undefined): readonly HomeTileShown[] {
  const router = useRouter();
  const own = useOwnTab();
  const later = useLaterRows();
  const automations = useWorkspaceAutomations(workspaceId).rows;

  return useMemo(() => {
    const open = (route: string) =>
      router.push(own === undefined ? iosRouteOnTab(route, undefined) : `/(${own})${route}`);

    return homeTiles({ later, automations }).flatMap((tile) => {
      const shown = tileShown(tile, open);

      return shown === undefined ? [] : [shown];
    });
  }, [router, own, later, automations]);
}
