import { HStack, Image, Button as SwiftUIButton } from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityHidden,
  buttonStyle,
  controlSize,
  disabled as disabledModifier,
  foregroundStyle,
  frame,
  resizable,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { font } from "./font.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

export const PROVIDER_MARK_ASSET = {
  GOOGLE: "GoogleMark",
  GITHUB: "GitHubMark",
} as const;

export type ProviderMarkAsset = (typeof PROVIDER_MARK_ASSET)[keyof typeof PROVIDER_MARK_ASSET];

const PROVIDER_MARK_SIZE = 18;

type ProviderButtonProps = {
  readonly label: string;
  readonly mark: ProviderMarkAsset;
  readonly disabled?: boolean | undefined;
  readonly onPress: () => void;
};

export function ProviderButton({ label, mark, disabled = false, onPress }: ProviderButtonProps) {
  const colors = useColors();

  return (
    <SwiftUIButton
      onPress={onPress}
      modifiers={[
        buttonStyle("bordered"),
        SwiftModifiers.buttonBorderShape("capsule"),
        controlSize("large"),
        tint(colors.TEXT),
        disabledModifier(disabled),
      ]}
    >
      <HStack
        spacing={SPACE.ROW}
        modifiers={[frame({ maxWidth: Number.POSITIVE_INFINITY }), foregroundStyle(colors.TEXT)]}
      >
        <Image
          assetName={mark}
          modifiers={[
            resizable(),
            frame({ width: PROVIDER_MARK_SIZE, height: PROVIDER_MARK_SIZE }),
            accessibilityHidden(),
          ]}
        />
        <Text modifiers={[font({ textStyle: TYPE_ROLE.ROW_TITLE, weight: "medium" })]}>
          {label}
        </Text>
      </HStack>
    </SwiftUIButton>
  );
}
