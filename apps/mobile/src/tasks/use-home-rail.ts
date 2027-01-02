import { HOME_TILE } from "@repo/features/home-groups-model";
import { planRings } from "@repo/features/provider-room-model";
import { usageDisplay } from "@repo/features/usage-display";
import { selectAppSettingsView } from "@repo/host/app-state-reads";
import {
  GLYPH,
  type HomeTileShown,
  type HomeUsageShown,
  usageStripMeters,
  useMinute,
} from "@repo/ui-native";
import { useMemo } from "react";
import { useAgentKeys } from "../agent-keys/agent-keys.js";
import { useAppState } from "../host/use-app-state.js";
import { SETTINGS_ROUTE, useOpenSettings } from "../settings-button.js";
import { useHomeTiles } from "./use-home-tiles.js";

const USAGE_TILE = { KEY: "usage", LABEL: "Usage" } as const;

interface HomeRail {
  readonly tiles: readonly HomeTileShown[];
  readonly usage: HomeUsageShown | undefined;
}

export function useHomeRail(workspaceId: string | undefined): HomeRail {
  const tiles = useHomeTiles(workspaceId);
  const openSettings = useOpenSettings();
  const { answer } = useAgentKeys(true, workspaceId);
  const settings = useAppState(selectAppSettingsView);
  const now = useMinute();

  return useMemo(() => {
    if (settings?.usageInSidebar === false) return { tiles, usage: undefined };

    const onPress = () => openSettings(SETTINGS_ROUTE.PLANS_AND_KEYS);

    const meters =
      answer === undefined || settings === undefined
        ? []
        : usageStripMeters(usageDisplay(answer, settings, now), now);

    if (meters.length > 0) return { tiles, usage: { label: USAGE_TILE.LABEL, meters, onPress } };

    const tile: HomeTileShown = {
      key: USAGE_TILE.KEY,
      glyph: GLYPH.USAGE,
      label: USAGE_TILE.LABEL,
      count: undefined,
      rings: answer === undefined ? undefined : planRings(answer, now),
      onPress,
    };

    return {
      tiles: tiles.flatMap((each) => (each.key === HOME_TILE.CATCH_UP ? [each, tile] : [each])),
      usage: undefined,
    };
  }, [tiles, openSettings, answer, settings, now]);
}
