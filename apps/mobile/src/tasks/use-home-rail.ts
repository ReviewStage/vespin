import { HOME_TILE } from "@repo/features/home-groups-model";
import { planRings } from "@repo/features/provider-room-model";
import { GLYPH, type HomeTileShown, useMinute } from "@repo/ui-native";
import { useMemo } from "react";
import { useAgentKeys } from "../agent-keys/agent-keys.js";
import { SETTINGS_ROUTE, useOpenSettings } from "../settings-button.js";
import { useUsageOnHome } from "../usage-preferences.js";
import { useHomeTiles } from "./use-home-tiles.js";

const USAGE_TILE = { KEY: "usage", LABEL: "Usage" } as const;

function useUsageTile(workspaceId: string | undefined): HomeTileShown {
  const openSettings = useOpenSettings();
  const { answer } = useAgentKeys(true, workspaceId);
  const now = useMinute();

  return useMemo(
    () => ({
      key: USAGE_TILE.KEY,
      glyph: GLYPH.USAGE,
      label: USAGE_TILE.LABEL,
      count: undefined,
      rings: answer === undefined ? undefined : planRings(answer, now),
      onPress: () => openSettings(SETTINGS_ROUTE.PLANS_AND_KEYS),
    }),
    [openSettings, answer, now],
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
