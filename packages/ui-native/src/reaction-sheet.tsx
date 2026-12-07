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

const SHEET_FRACTION = 0.25;

export interface ReactionSheetLook {
  readonly who: string;
  readonly what: string;
}

export function ReactionSheet({
  look,
  onDismiss,
}: {
  readonly look: ReactionSheetLook | undefined;
  readonly onDismiss: () => void;
}) {
  const colors = useColors();
  const solid = useReduceTransparency();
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
