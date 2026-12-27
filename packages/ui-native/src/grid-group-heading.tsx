import { HStack, Spacer } from "@expo/ui/swift-ui";
import { accessibilityAddTraits, foregroundStyle, padding } from "@expo/ui/swift-ui/modifiers";
import { font } from "./font.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

export function GridGroupHeading({ name, top }: { readonly name: string; readonly top: number }) {
  const colors = useColors();

  return (
    <HStack modifiers={[padding({ top, bottom: SPACE.S1 })]}>
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.GROUP_HEADER, weight: "semibold" }),
          foregroundStyle(colors.TEXT_MUTED),
          accessibilityAddTraits(["isHeader"]),
        ]}
      >
        {name}
      </Text>
      <Spacer />
    </HStack>
  );
}
