import { Divider, Host, HStack, Spacer, Button as SwiftUIButton, VStack } from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityHidden,
  accessibilityHint,
  accessibilityIdentifier,
  accessibilityLabel,
  buttonStyle,
  foregroundStyle,
  frame,
  lineLimit,
  overlay,
  padding,
} from "@expo/ui/swift-ui/modifiers";
import { useAccessibilitySize, useScaledSize } from "./accessibility.js";
import { font } from "./font.js";
import { replayPrivate } from "./interactions.js";
import { useRowInset } from "./layout-margin.js";
import { Avatar } from "./marks.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { LEAD_COLUMN, MARK_SIZE, PRESS_SIZE, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const SIDEBAR_ACCOUNT_ID = "sidebar-account";

const NAME_LINES = { STANDARD: 1, ACCESSIBILITY: 2 } as const;

export type BarAccount = {
  readonly name: string;
  readonly picture?: string | undefined;
  readonly label: string;
  readonly onPress: () => void;
};

export function AccountBarItem({ name, picture, label, onPress }: BarAccount) {
  return (
    <SwiftUIButton onPress={onPress} modifiers={[buttonStyle("plain"), accessibilityLabel(label)]}>
      <Avatar name={name} picture={picture} size={MARK_SIZE.BAR_FACE} />
    </SwiftUIButton>
  );
}

export function AccountButton(account: BarAccount) {
  return (
    <Host matchContents>
      <AccountBarItem {...account} />
    </Host>
  );
}

export function SidebarAccountRow({ name, picture, label, onPress }: BarAccount) {
  const colors = useColors();
  const inset = useRowInset();
  const face = useScaledSize(LEAD_COLUMN.SIDEBAR.mark);
  const stacked = useAccessibilitySize();
  const edge = SPACE.S4 + inset.margin;

  return (
    <VStack spacing={0}>
      <Divider modifiers={[overlay({ color: colors.CHIP_EDGE }), accessibilityHidden(true)]} />
      <SwiftUIButton
        onPress={onPress}
        modifiers={[
          buttonStyle("plain"),
          accessibilityLabel(name),
          accessibilityHint(label),
          accessibilityIdentifier(SIDEBAR_ACCOUNT_ID),
        ]}
      >
        <HStack
          spacing={SPACE_OFF_GRID.S2_5}
          modifiers={[
            padding({ horizontal: edge, vertical: SPACE.S1 }),
            frame({ minHeight: PRESS_SIZE }),
            SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
          ]}
        >
          <Avatar name={name} picture={picture} size={face} />
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.SIDEBAR_TITLE }),
              foregroundStyle(colors.TEXT_BODY),
              lineLimit(stacked ? NAME_LINES.ACCESSIBILITY : NAME_LINES.STANDARD),
              replayPrivate(),
            ]}
          >
            {name}
          </Text>
          <Spacer />
        </HStack>
      </SwiftUIButton>
    </VStack>
  );
}
