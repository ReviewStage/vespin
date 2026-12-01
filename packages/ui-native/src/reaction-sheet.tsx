// reaction-sheet.tsx -- who gave a reaction, a short sheet from the screen's foot a long press on its capsule raises: who gave it and what they did, as the panel's reaction card says it.

import { BottomSheet, Group, Host, VStack } from "@expo/ui/swift-ui";
import {
  foregroundStyle,
  frame,
  padding,
  presentationBackground,
  presentationDetents,
  presentationDragIndicator,
} from "@expo/ui/swift-ui/modifiers";
import { useState } from "react";
import { useReduceTransparency } from "./accessibility.js";
import { font } from "./font.js";
import { SCROLL_BAR, Scroll } from "./scroll.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

/** How much of the screen's height the sheet stands at: room for a few lines of names. */
const SHEET_FRACTION = 0.25;

/** Who gave a reaction, as the sheet says it. */
export interface ReactionSheetLook {
  /** Who gave it, the reader as "You": "You, Ada Lovelace, and 2 others". */
  readonly who: string;
  /** What they did: "reacted with :tada:". */
  readonly what: string;
}

/**
 * Who gave a reaction, as the panel's card hangs it over a reaction's chip:
 * a short sheet from the screen's foot with its grabber, who gave it in the
 * ink, and what they did muted under it, from the sheet's leading edge,
 * scrolling where the names outrun it, as at the largest text sizes.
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
  // Note that the last words asked for stay drawn while the sheet slides away, so it never closes blank.
  const [shown, setShown] = useState(look);

  if (look !== undefined && look !== shown) setShown(look);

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
          <Scroll bar={SCROLL_BAR.APART}>
            <VStack
              alignment="leading"
              spacing={SPACE.TIGHT}
              modifiers={[
                padding({ horizontal: SPACE.PAGE, top: SPACE.PAGE + SPACE.ROW, bottom: SPACE.ROW }),
                frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "topLeading" }),
              ]}
            >
              <Text
                modifiers={[font({ textStyle: TYPE_ROLE.ROW_LEAD }), foregroundStyle(colors.TEXT)]}
              >
                {shown?.who ?? ""}
              </Text>
              <Text
                modifiers={[
                  font({ textStyle: TYPE_ROLE.ROW_LINE }),
                  foregroundStyle(colors.TEXT_MUTED),
                ]}
              >
                {shown?.what ?? ""}
              </Text>
            </VStack>
          </Scroll>
        </Group>
      </BottomSheet>
    </Host>
  );
}
