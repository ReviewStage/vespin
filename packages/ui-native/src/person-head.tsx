import { VStack } from "@expo/ui/swift-ui";
import {
  accessibilityAddTraits,
  accessibilityElement,
  accessibilityLabel,
  accessibilityValue,
  foregroundStyle,
  frame,
  listRowBackground,
  listRowSeparator,
  padding,
} from "@expo/ui/swift-ui/modifiers";
import { font } from "./font.js";
import { Avatar } from "./marks.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { MARK_SIZE, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const PERSON_HEAD_FACE_SIZE = MARK_SIZE.HEAD_FACE;

export function PersonHead({
  id,
  name,
  picture,
  line,
}: {
  readonly id: string;
  readonly name: string;
  readonly picture?: string | undefined;
  readonly line?: string | undefined;
}) {
  const colors = useColors();

  return (
    <VStack
      spacing={SPACE.S1}
      modifiers={[
        frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "center" }),
        padding({ vertical: SPACE_OFF_GRID.S2_5 }),
        listRowBackground("clear"),
        listRowSeparator("hidden"),
        accessibilityElement("ignore"),
        accessibilityLabel(name),
        accessibilityAddTraits(["isHeader"]),
        ...(line === undefined || line === "" ? [] : [accessibilityValue(line)]),
      ]}
    >
      <Avatar id={id} name={name} picture={picture} size={PERSON_HEAD_FACE_SIZE} />
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.PAGE_HEADING, weight: "semibold" }),
          foregroundStyle(colors.TEXT),
        ]}
      >
        {name}
      </Text>
      {line === undefined || line === "" ? null : (
        <Text
          modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_MUTED)]}
        >
          {line}
        </Text>
      )}
    </VStack>
  );
}
