<<<<<<< HEAD
import type { DockChip } from "./dock-chips.js";
import { GLYPH } from "./glyph.js";
=======
import { HStack, VStack } from "@expo/ui/swift-ui";
import { foregroundStyle, frame } from "@expo/ui/swift-ui/modifiers";
import { useAccessibilitySize } from "./accessibility.js";
import { AskNote } from "./ask-note.js";
import { BUTTON_LOOK, Button } from "./button.js";
import { useDockAbove } from "./dock-chips.js";
import { font } from "./font.js";
import { GlassBar } from "./glass-bar.js";
import { GLYPH, type Glyph } from "./glyph.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";
>>>>>>> db4d4b4ae3 (perf(mobile,ui-native): run only what the share sheet draws, in the share extension's own bundle)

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
