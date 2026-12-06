import { HStack, VStack } from "@expo/ui/swift-ui";
import {
  foregroundStyle,
  frame,
  listRowBackground,
  listRowSeparator,
  padding,
} from "@expo/ui/swift-ui/modifiers";
import { BUTTON_LOOK, BUTTON_SIZE, Button } from "./button.js";
import { font } from "./font.js";
import type { Glyph } from "./glyph.js";
import { GlyphImage } from "./glyph-label.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const ASK_SPACING = SPACE_OFF_GRID.S2_5;

const ASK_VERTICAL = SPACE.S3;

export type PermissionAskProps = {
  readonly glyph: Glyph;
  readonly title: string;
  readonly line: string;
  readonly act: string;
  readonly onAct: () => void;
  readonly dismiss: string;
  readonly onDismiss: () => void;
};

export function PermissionAsk({
  glyph,
  title,
  line,
  act,
  onAct,
  dismiss,
  onDismiss,
}: PermissionAskProps) {
  const colors = useColors();

  return (
    <HStack
      alignment="top"
      spacing={ASK_SPACING}
      modifiers={[
        listRowBackground(colors.GROUND),
        listRowSeparator("hidden"),
        padding({ vertical: ASK_VERTICAL }),
      ]}
    >
      <GlyphImage glyph={glyph} textStyle={TYPE_ROLE.ROW_TITLE} color={colors.TEXT_MUTED} />
      <VStack
        alignment="leading"
        spacing={ASK_SPACING}
        modifiers={[frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" })]}
      >
        <VStack alignment="leading" spacing={SPACE_OFF_GRID.S0_5}>
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.ROW_TITLE, weight: "semibold" }),
              foregroundStyle(colors.TEXT),
            ]}
          >
            {title}
          </Text>
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.ROW_LINE }),
              foregroundStyle(colors.TEXT_MUTED),
            ]}
          >
            {line}
          </Text>
        </VStack>
        <HStack spacing={ASK_SPACING}>
          <Button
            label={act}
            look={BUTTON_LOOK.BORDERED}
            size={BUTTON_SIZE.SMALL}
            onPress={onAct}
          />
          <Button
            label={dismiss}
            look={BUTTON_LOOK.PLAIN}
            size={BUTTON_SIZE.SMALL}
            onPress={onDismiss}
          />
        </HStack>
      </VStack>
    </HStack>
  );
}
