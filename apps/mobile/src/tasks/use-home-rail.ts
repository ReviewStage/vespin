import { HOME_TILE } from "@repo/features/home-groups-model";
import { IOS_USAGE_ROUTE } from "@repo/features/ios-app-links";
import { IOS_PLACE_WORDS } from "@repo/features/ios-place-words";
import { planRings } from "@repo/features/provider-room-model";
import { usageDisplay } from "@repo/features/usage-display";
import { selectAppSettingsView } from "@repo/host/app-state-reads";
import {
  GLYPH,
  type HomeTileShown,
  type HomeUsageShown,
  usageStripLines,
  useMinute,
} from "@repo/ui-native";
import { useMemo } from "react";
import { useAgentKeys } from "../agent-keys/agent-keys.js";
import { useAppState } from "../host/use-app-state.js";
import { usePushOnOwnTab } from "../tab-route.js";
import { useHomeTiles } from "./use-home-tiles.js";

const USAGE_TILE_KEY = "usage";

interface HomeRail {
  readonly tiles: readonly HomeTileShown[];
  readonly usage: HomeUsageShown | undefined;
}

export function useHomeRail(workspaceId: string | undefined): HomeRail {
  const tiles = useHomeTiles(workspaceId);
  const pushOnOwn = usePushOnOwnTab();
  const { answer } = useAgentKeys(true, workspaceId);
  const settings = useAppState(selectAppSettingsView);
  const now = useMinute();

  return useMemo(() => {
    if (settings?.usageInSidebar === false) return { tiles, usage: undefined };

    const onPress = () => pushOnOwn(IOS_USAGE_ROUTE);

    const lines =
      answer === undefined || settings === undefined
        ? []
        : usageStripLines(usageDisplay(answer, settings, now));

    if (lines.length > 0) return { tiles, usage: { label: IOS_PLACE_WORDS.USAGE, lines, onPress } };

    const tile: HomeTileShown = {
      key: USAGE_TILE_KEY,
      glyph: GLYPH.USAGE,
      label: IOS_PLACE_WORDS.USAGE,
      count: undefined,
      rings: answer === undefined ? undefined : planRings(answer, now),
      onPress,
    };

    return {
      tiles: tiles.flatMap((each) => (each.key === HOME_TILE.CATCH_UP ? [each, tile] : [each])),
      usage: undefined,
    };
  }, [tiles, pushOnOwn, answer, settings, now]);
}
