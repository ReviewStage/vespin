import { Button, HStack, Spacer } from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityLabel,
  buttonStyle,
  foregroundStyle,
  frame,
} from "@expo/ui/swift-ui/modifiers";
import { moreRepliesWords } from "@repo/features/inbox-feed-model";
import { INBOX_EARLIER_WORDS } from "@repo/features/inbox-list-model";
import { TRY_AGAIN_WORDS } from "./empty-state.js";
import { font } from "./font.js";
import { ProblemLine } from "./problem-line.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

export interface FeedCardEarlier {
  readonly count: number;
  readonly words?: string | undefined;
  readonly busy?: boolean | undefined;
  readonly failed?: boolean | undefined;
  readonly onOpen: () => void;
}

export function hasEarlierReplies(
  earlier: FeedCardEarlier | undefined,
): earlier is FeedCardEarlier {
  return (
    earlier !== undefined && (earlier.count > 0 || earlier.failed === true || earlier.busy === true)
  );
}

export function EarlierRepliesRow({ earlier }: { readonly earlier: FeedCardEarlier }) {
  const colors = useColors();

  if (earlier.failed === true) {
    return (
      <HStack spacing={SPACE_OFF_GRID.S2_5}>
        <ProblemLine text={INBOX_EARLIER_WORDS.EARLIER_NOT_READ} />
        <Button onPress={earlier.onOpen} modifiers={[buttonStyle("plain")]}>
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "semibold" }),
              foregroundStyle(colors.TEXT),
            ]}
          >
            {TRY_AGAIN_WORDS}
          </Text>
        </Button>
        <Spacer />
      </HStack>
    );
  }

  if (earlier.busy === true) {
    return (
      <HStack
        modifiers={[
          frame({ maxWidth: Number.POSITIVE_INFINITY, minHeight: SPACE.S8, alignment: "leading" }),
        ]}
      >
        <Text
          modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_MUTED)]}
        >
          {INBOX_EARLIER_WORDS.READING_EARLIER}
        </Text>
        <Spacer />
      </HStack>
    );
  }

  if (earlier.count <= 0) return null;
  const words = earlier.words ?? moreRepliesWords(earlier.count);

  return (
    <Button
      onPress={earlier.onOpen}
      modifiers={[
        buttonStyle("borderless"),
        frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
        accessibilityLabel(words),
      ]}
    >
      <HStack
        modifiers={[
          frame({ maxWidth: Number.POSITIVE_INFINITY, minHeight: SPACE.S8, alignment: "leading" }),
          SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
        ]}
      >
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "semibold" }),
            foregroundStyle(colors.ACCENT_TEXT),
          ]}
        >
          {words}
        </Text>
        <Spacer />
      </HStack>
    </Button>
  );
}
