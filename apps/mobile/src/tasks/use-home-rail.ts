import { HOME_TILE } from "@repo/features/home-groups-model";
import { IOS_USAGE_ROUTE } from "@repo/features/ios-app-links";
import { IOS_PLACE_WORDS } from "@repo/features/ios-place-words";
import { planRings } from "@repo/features/provider-room-model";
import { GLYPH, type HomeTileShown, useMinute } from "@repo/ui-native";
import { useMemo } from "react";
import { useAgentKeys } from "../agent-keys/agent-keys.js";
import { usePushOnOwnTab } from "../tab-route.js";
import { useUsageOnHome } from "../usage-preferences.js";
import { useHomeTiles } from "./use-home-tiles.js";

const USAGE_TILE_KEY = "usage";

function useUsageTile(workspaceId: string | undefined): HomeTileShown {
  const pushOnOwn = usePushOnOwnTab();
  const { answer } = useAgentKeys(true, workspaceId);
  const now = useMinute();

  return useMemo(
    () => ({
      key: USAGE_TILE_KEY,
      glyph: GLYPH.USAGE,
      label: IOS_PLACE_WORDS.USAGE,
      count: undefined,
      rings: answer === undefined ? undefined : planRings(answer, now),
      onPress: () => pushOnOwn(IOS_USAGE_ROUTE),
    }),
    [pushOnOwn, answer, now],
  );
}

export function useHomeRail(workspaceId: string | undefined): readonly HomeTileShown[] {
  const tiles = useHomeTiles(workspaceId);
  const usage = useUsageTile(workspaceId);
  const usageShown = useUsageOnHome();

  return useMemo(
    () =>
      tiles.flatMap((tile) =>
        usageShown && tile.key === HOME_TILE.CATCH_UP ? [tile, usage] : [tile],
      ),
    [tiles, usage, usageShown],
  );
}
