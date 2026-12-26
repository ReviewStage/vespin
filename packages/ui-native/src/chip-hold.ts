import { LINK_MENU_WORDS } from "@repo/features/link-menu-words";
import type { LinkStanding } from "@repo/features/link-standing-model";
import { PixelRatio, useColorScheme } from "react-native";
import { useSizeScale } from "./accessibility.js";
import { useChipPullRequest } from "./chip-pull-requests.js";
import { GLYPH } from "./glyph.js";
import { useKeeping } from "./held-menu.js";
import { type LongPressGroup, ROW_ACTION_TONE } from "./row-menu-model.js";
import {
  type PreviewTree,
  previewTree,
  pullRequestChipPreview,
  type RowPreview,
} from "./row-preview-model.js";
import { type StatusTone, toneColor, useColors } from "./tokens/colors.js";

export interface ChipPreview {
  readonly tree: PreviewTree;
  readonly onPress: () => void;
}

const NO_HOLD: readonly LongPressGroup[] = [];

export function useLinkHoldMenu(
  href: string | undefined,
  onOpen: (() => void) | undefined,
): readonly LongPressGroup[] {
  const keeping = useKeeping();

  if (href === undefined || onOpen === undefined || keeping === undefined) return NO_HOLD;

  return [
    [
      {
        label: LINK_MENU_WORDS.OPEN,
        symbol: GLYPH.OPEN_EXTERNALLY,
        tone: ROW_ACTION_TONE.NEUTRAL,
        onPress: onOpen,
      },
      {
        label: LINK_MENU_WORDS.COPY,
        symbol: GLYPH.LINK,
        tone: ROW_ACTION_TONE.NEUTRAL,
        onPress: () => keeping.copyWords(href),
      },
    ],
  ];
}

export function useHoldPreview(
  preview: RowPreview | undefined,
  onPress: () => void,
): ChipPreview | undefined {
  const colors = useColors();
  const scale = useSizeScale();
  const dark = useColorScheme() === "dark";

  if (preview === undefined) return undefined;
  const tone = (each: StatusTone) => toneColor(colors, each);
  const look = { colors, tone, scale, dark, pixelRatio: PixelRatio.get() };

  return { tree: previewTree(preview, look), onPress };
}

export const NOTHING_OPENS = (): void => undefined;

export function usePullRequestHoldPreview({
  page,
  written,
  standing,
  onOpen,
}: {
  readonly page: string | undefined;
  readonly written?: string | undefined;
  readonly standing: LinkStanding | undefined;
  readonly onOpen: (() => void) | undefined;
}): ChipPreview | undefined {
  const synced = useChipPullRequest(page);

  const preview =
    page === undefined || onOpen === undefined
      ? undefined
      : pullRequestChipPreview({ page, written, standing, synced });

  return useHoldPreview(preview, onOpen ?? NOTHING_OPENS);
}
