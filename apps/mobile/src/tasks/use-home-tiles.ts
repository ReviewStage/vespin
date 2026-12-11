import { AUTOMATION_PHONE_WORDS } from "@repo/features/automation-words";
import { CATCH_UP_WORDS } from "@repo/features/catch-up-model";
import { HOME_TILE, type HomeTile, homeTiles } from "@repo/features/home-groups-model";
import { IOS_CATCH_UP_ROUTE, iosRouteOnTab } from "@repo/features/ios-app-links";
import { ACTIVITY_SCOPE } from "@repo/features/ios-place-words";
import { LATER_LIST_WORDS } from "@repo/features/later-list-words";
import { GLYPH, type HomeTileShown } from "@repo/ui-native";
import { useRouter } from "expo-router";
import { useMemo } from "react";
import { AUTOMATIONS_ROUTE } from "../automations/automation-routes.js";
import { useWorkspaceAutomations } from "../automations/use-automations.js";
import { useInboxShown } from "../inbox/inbox-shown.js";
import { ACTIVITY_SCOPE_PARAM } from "../inbox/inbox-view-choices.js";
import { useCatchUpCount } from "../inbox/use-inbox-feed.js";
import { useLaterRows } from "../later/use-later.js";
import { SPLIT_TAB } from "../split-route.js";
import { useOwnTab } from "../tab-route.js";

interface TileOpens {
  readonly catchUp: (() => void) | undefined;
  readonly later: (() => void) | undefined;
  readonly automations: () => void;
}

function tileShown(tile: HomeTile, opens: TileOpens): HomeTileShown | undefined {
  switch (tile.kind) {
    case HOME_TILE.CATCH_UP:
      return opens.catchUp === undefined
        ? undefined
        : {
            key: tile.kind,
            glyph: GLYPH.CATCH_UP,
            label: CATCH_UP_WORDS.TITLE,
            count: tile.count,
            accent: true,
            onPress: opens.catchUp,
          };
    case HOME_TILE.LATER:
      return opens.later === undefined
        ? undefined
        : {
            key: tile.kind,
            glyph: GLYPH.LATER,
            label: LATER_LIST_WORDS.TITLE,
            count: tile.count,
            onPress: opens.later,
          };
    case HOME_TILE.AUTOMATIONS:
      return {
        key: tile.kind,
        glyph: GLYPH.AUTOMATION,
        label: AUTOMATION_PHONE_WORDS.TITLE,
        count: tile.count,
        onPress: opens.automations,
      };
  }
}

export function useHomeTiles(workspaceId: string | undefined): readonly HomeTileShown[] {
  const router = useRouter();
  const own = useOwnTab();
  const activityShown = useInboxShown();
  const catchUp = useCatchUpCount();
  const later = useLaterRows();
  const automations = useWorkspaceAutomations(workspaceId).rows;

  return useMemo(() => {
    const opens: TileOpens = {
      catchUp: activityShown
        ? () =>
            router.push(
              own === undefined
                ? iosRouteOnTab(IOS_CATCH_UP_ROUTE, undefined)
                : `/(${own})${IOS_CATCH_UP_ROUTE}`,
            )
        : undefined,
      later: activityShown
        ? () =>
            router.navigate({
              pathname: iosRouteOnTab(SPLIT_TAB.INBOX, undefined),
              params: { [ACTIVITY_SCOPE_PARAM]: ACTIVITY_SCOPE.LATER },
            })
        : undefined,
      automations: () =>
        router.push(
          own === undefined
            ? iosRouteOnTab(AUTOMATIONS_ROUTE, undefined)
            : `/(${own})${AUTOMATIONS_ROUTE}`,
        ),
    };

    return homeTiles({ catchUp, later, automations }).flatMap((tile) => {
      const shown = tileShown(tile, opens);

      return shown === undefined ? [] : [shown];
    });
  }, [router, own, activityShown, catchUp, later, automations]);
}
