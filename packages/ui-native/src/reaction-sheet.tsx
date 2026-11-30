// reaction-sheet.tsx -- who gave a reaction, a short sheet from the screen's foot a long press on its capsule raises: its emoji large, who gave it, and what they did, as the panel's reaction card says it.

import { BottomSheet, Group, Host, VStack } from "@expo/ui/swift-ui";
import {
  foregroundStyle,
  frame,
  multilineTextAlignment,
  padding,
  presentationBackground,
  presentationDetents,
  presentationDragIndicator,
} from "@expo/ui/swift-ui/modifiers";
import { useReduceTransparency } from "./accessibility.js";
import { font } from "./font.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

/** How much of the screen's height the sheet stands at: room for the emoji and a few lines of names. */
const SHEET_FRACTION = 0.3;

/** The emoji's text style, the largest the system names, so it scales with Dynamic Type as the words under it do. */
const EMOJI_STYLE = "largeTitle";

/** Who gave a reaction, as the sheet says it under its emoji. */
export interface ReactionSheetLook {
  readonly emoji: string;
  /** Who gave it, the reader as "You": "You, Ada Lovelace, and 2 others". */
  readonly who: string;
  /** What they did: "reacted with :tada:". */
  readonly what: string;
}

/**
 * Who gave a reaction, as the panel's card hangs it over a reaction's chip:
 * a short sheet from the screen's foot with its grabber, its emoji large,
 * who gave it in the ink, and what they did muted under it, each centered.
 * As a short sheet it stands on the system's glass alone, or on the raised
 * fill where the reader reduces transparency. Note that it stands in a host
 * of its own, the size of nothing, as `ReviewSheet` does, so it opens over
 * whatever screen stands; nothing while `look` is absent.
 */
export function ReactionSheet({
  look,
  onDismiss,
}: {
  readonly look: ReactionSheetLook | undefined;
  readonly onDismiss: () => void;
}) {
  const colors = useColors();
  const solid = useReduceTransparency();

  return (
    <Host matchContents style={{ position: "absolute" }}>
      <BottomSheet
        isPresented={look !== undefined}
        onIsPresentedChange={(shown) => {
          if (!shown) onDismiss();
        }}
      >
        <Group
          modifiers={[
            presentationDetents([{ fraction: SHEET_FRACTION }, "medium"]),
            presentationDragIndicator("visible"),
            ...(solid ? [presentationBackground(colors.RAISED)] : []),
          ]}
        >
          <VStack
            spacing={SPACE.TIGHT}
            modifiers={[
              padding({ horizontal: SPACE.PAGE, top: SPACE.PAGE + SPACE.ROW, bottom: SPACE.ROW }),
              frame({
                maxWidth: Number.POSITIVE_INFINITY,
                maxHeight: Number.POSITIVE_INFINITY,
                alignment: "top",
              }),
            ]}
          >
            <Text modifiers={[font({ textStyle: EMOJI_STYLE })]}>{look?.emoji ?? ""}</Text>
            <Text
              modifiers={[
                font({ textStyle: TYPE_ROLE.ROW_LEAD }),
                foregroundStyle(colors.TEXT),
                multilineTextAlignment("center"),
              ]}
            >
              {look?.who ?? ""}
            </Text>
            <Text
              modifiers={[
                font({ textStyle: TYPE_ROLE.ROW_LINE }),
                foregroundStyle(colors.TEXT_MUTED),
                multilineTextAlignment("center"),
              ]}
            >
              {look?.what ?? ""}
            </Text>
          </VStack>
        </Group>
      </BottomSheet>
    </Host>
  );
}
