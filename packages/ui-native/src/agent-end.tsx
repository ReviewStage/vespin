import type { DockChip } from "./dock-chips.js";
import { GLYPH } from "./glyph.js";

const ARCHIVED_WORDS = {
  SAYS: "This agent is archived",
  HINT: "Unarchives it. Sending a message unarchives it too",
} as const;

const ARCHIVED_CHIP_ID = "archived-chip";

export function archivedChip(onUnarchive: () => void): DockChip {
  return {
    id: ARCHIVED_CHIP_ID,
    glyph: GLYPH.UNARCHIVE,
    words: ARCHIVED_WORDS.SAYS,
    hint: ARCHIVED_WORDS.HINT,
    testId: ARCHIVED_CHIP_ID,
    onPress: onUnarchive,
  };
}
