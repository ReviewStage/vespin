// composer-check.tsx -- a choice a message is sent with, ticked under a composer's field inside its glass, as Slack's thread box offers "Also send to channel".

import { HStack, Image, Button as SwiftUIButton } from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityAddTraits,
  accessibilityLabel,
  accessibilityValue,
  buttonStyle,
  disabled,
  foregroundStyle,
  frame,
  padding,
} from "@expo/ui/swift-ui/modifiers";
import { useScaledSize } from "./accessibility.js";
import { font } from "./font.js";
import { GLYPH, glyphImage } from "./glyph.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { PRESS_SIZE, SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

/** The round box's size beside the footnote's words, as small as the line it leads. */
const CHECK_MARK_SIZE = 17;

/** What VoiceOver hears the check's state as, as a switch is heard. */
const CHECK_HEARD = { ON: "On", OFF: "Off" } as const;

/**
 * A choice the message goes with, such as a Manager thread's Also send to
 * chat: the round box, copper and ticked once chosen, as a step's and a yes
 * or no's are, and its words in the footnote style, the whole line one press
 * that ticks it or lets it go, taking the system's least target, heard by
 * VoiceOver as a toggle with its state; dimmed and taking no press while
 * `shut`, such as while the box saves a sent message's words in place, so it
 * keeps its place under the field rather than leaving it.
 */
export function ComposerCheck({
  label,
  checked,
  onChange,
  shut = false,
}: {
  readonly label: string;
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
  readonly shut?: boolean | undefined;
}) {
  const colors = useColors();
  const markSize = useScaledSize(CHECK_MARK_SIZE);

  return (
    <SwiftUIButton
      onPress={() => onChange(!checked)}
      modifiers={[
        buttonStyle("plain"),
        disabled(shut),
        accessibilityLabel(label),
        accessibilityValue(checked ? CHECK_HEARD.ON : CHECK_HEARD.OFF),
        accessibilityAddTraits(["isToggle"]),
      ]}
    >
      <HStack
        spacing={SPACE.TIGHT * 2}
        modifiers={[
          padding({ leading: SPACE.TIGHT * 2 }),
          frame({ minHeight: PRESS_SIZE, alignment: "leading" }),
          SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
        ]}
      >
        <Image
          {...glyphImage(checked ? GLYPH.ROUND_BOX_TICKED : GLYPH.ROUND_BOX)}
          size={markSize}
          color={checked ? colors.ACCENT : colors.TEXT_MUTED}
        />
        <Text modifiers={[font({ textStyle: TYPE_ROLE.TIME }), foregroundStyle(colors.TEXT_BODY)]}>
          {label}
        </Text>
      </HStack>
    </SwiftUIButton>
  );
}
