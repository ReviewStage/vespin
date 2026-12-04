import type { DockChip } from "./dock-chips.js";
import { GLYPH } from "./glyph.js";

const ARCHIVED_WORDS = {
  UNARCHIVE: "Unarchive",
  HINT: "This agent is archived. Sending a message unarchives it too",
  SEND: "Unarchive and send",
} as const;

export const ARCHIVED_SEND_LABEL = ARCHIVED_WORDS.SEND;

const ARCHIVED_CHIP_ID = "archived-chip";

export function archivedChip(onUnarchive: () => void): DockChip {
  return {
    id: ARCHIVED_CHIP_ID,
    glyph: GLYPH.UNARCHIVE,
    words: ARCHIVED_WORDS.UNARCHIVE,
    hint: ARCHIVED_WORDS.HINT,
    testId: ARCHIVED_CHIP_ID,
    onPress: onUnarchive,
  };
}
