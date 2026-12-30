import { Button, Divider, Host, HStack, Image, Spacer } from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityIdentifier,
  accessibilityLabel,
  buttonStyle,
  foregroundStyle,
  frame,
  glassEffect,
  monospacedDigit,
  padding,
} from "@expo/ui/swift-ui/modifiers";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useScaledSize } from "./accessibility.js";
import { font } from "./font.js";
import { BAR_MARGIN, DockedRow } from "./glass-bar.js";
import { GLYPH, glyphImage } from "./glyph.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import {
  BAR_LINE_HEIGHT,
  GLYPH_GAP,
  MARK_SIZE,
  PRESS_SIZE,
  SPACE,
  SPACE_OFF_GRID,
} from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const WORDS = { COMMENT: "Comment", COMMENTS: "Comments", SHARE: "Share" } as const;

const COUNT_WIDTH = SPACE.S12;

const styles = StyleSheet.create({
  split: { flexDirection: "row", alignItems: "flex-end" },
  field: { flex: 1, marginRight: SPACE.S2 - BAR_MARGIN },
  count: { width: COUNT_WIDTH, marginRight: BAR_MARGIN },
});

const HIT = SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle());

function CountWords({
  count,
  glyph = MARK_SIZE.LEAD,
}: {
  readonly count: number;
  readonly glyph?: number | undefined;
}) {
  const colors = useColors();
  const size = useScaledSize(glyph);

  return (
    <HStack spacing={GLYPH_GAP.COMPACT}>
      <Image {...glyphImage(GLYPH.COMMENT)} size={size} color={colors.TEXT} />
      {count === 0 ? null : (
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "medium" }),
            monospacedDigit(),
            foregroundStyle(colors.TEXT),
          ]}
        >
          {`${count}`}
        </Text>
      )}
    </HStack>
  );
}

interface CountPress {
  readonly count: number;
  readonly onPress: () => void;
}

export function CommentCountPress({ count, onPress }: CountPress) {
  return (
    <Button
      onPress={onPress}
      modifiers={[
        buttonStyle("plain"),
        accessibilityLabel(`${WORDS.COMMENTS}, ${count}`),
        accessibilityIdentifier("media-comment-count"),
      ]}
    >
      <HStack modifiers={[frame({ minWidth: PRESS_SIZE, minHeight: PRESS_SIZE }), HIT]}>
        <CountWords count={count} />
      </HStack>
    </Button>
  );
}

export function CommentCountPill({
  count,
  onPress,
  compact = false,
}: CountPress & { readonly compact?: boolean | undefined }) {
  return (
    <Host matchContents ignoreSafeArea="all">
      <Button
        onPress={onPress}
        modifiers={[
          buttonStyle("plain"),
          accessibilityLabel(`${WORDS.COMMENTS}, ${count}`),
          accessibilityIdentifier("media-comment-count"),
        ]}
      >
        <HStack
          modifiers={[
            padding({ horizontal: compact ? SPACE.S2 : SPACE.S3 }),
            frame({ minWidth: PRESS_SIZE, minHeight: PRESS_SIZE }),
            SwiftModifiers.contentShape(SwiftModifiers.shapes.capsule()),
            glassEffect({
              glass: { variant: "regular", interactive: true },
              // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- @expo/ui names this parameter `shape`.
              shape: "capsule",
            }),
          ]}
        >
          <CountWords count={count} glyph={compact ? MARK_SIZE.GLYPH : MARK_SIZE.LEAD} />
        </HStack>
      </Button>
    </Host>
  );
}

export function MediaSharePill({ onPress }: { readonly onPress: () => void }) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.LEAD);

  return (
    <Host matchContents ignoreSafeArea="all">
      <Button
        onPress={onPress}
        modifiers={[
          buttonStyle("plain"),
          accessibilityLabel(WORDS.SHARE),
          accessibilityIdentifier("media-share"),
        ]}
      >
        <HStack
          modifiers={[
            frame({ width: PRESS_SIZE, height: PRESS_SIZE }),
            SwiftModifiers.contentShape(SwiftModifiers.shapes.circle()),
            glassEffect({
              glass: { variant: "regular", interactive: true },
              // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- @expo/ui names this parameter `shape`.
              shape: "circle",
            }),
          ]}
        >
          <Image {...glyphImage(GLYPH.SHARE)} size={size} color={colors.TEXT} />
        </HStack>
      </Button>
    </Host>
  );
}

export function SplitCommentBar({
  count,
  onPress,
  children,
}: CountPress & { readonly children: ReactNode }) {
  const { bottom } = useSafeAreaInsets();

  return (
    <View style={styles.split}>
      <View style={styles.field}>{children}</View>
      <View style={[styles.count, { marginBottom: bottom + SPACE_OFF_GRID.S2_5 }]}>
        <Host matchContents={{ vertical: true }} ignoreSafeArea="all">
          <Button
            onPress={onPress}
            modifiers={[
              buttonStyle("plain"),
              accessibilityLabel(`${WORDS.COMMENTS}, ${count}`),
              accessibilityIdentifier("media-comment-count"),
            ]}
          >
            <HStack
              modifiers={[
                frame({ width: COUNT_WIDTH, height: BAR_LINE_HEIGHT }),
                SwiftModifiers.contentShape(SwiftModifiers.shapes.capsule()),
                glassEffect({
                  glass: { variant: "regular", interactive: true },
                  // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- @expo/ui names this parameter `shape`.
                  shape: "capsule",
                }),
              ]}
            >
              <CountWords count={count} />
            </HStack>
          </Button>
        </Host>
      </View>
    </View>
  );
}

export function CommentPillDock({
  count,
  onPress,
  onComment,
}: CountPress & { readonly onComment: () => void }) {
  const colors = useColors();
  const roomy = [padding({ horizontal: SPACE.S4 }), frame({ minHeight: PRESS_SIZE }), HIT];

  return (
    <DockedRow>
      <HStack spacing={0}>
        <Spacer />
        <HStack
          spacing={0}
          modifiers={[
            padding({ all: SPACE_OFF_GRID.S0_5 }),
            glassEffect({
              glass: { variant: "regular", interactive: true },
              // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- @expo/ui names this parameter `shape`.
              shape: "capsule",
            }),
          ]}
        >
          <Button
            onPress={onPress}
            modifiers={[
              buttonStyle("plain"),
              accessibilityLabel(`${WORDS.COMMENTS}, ${count}`),
              accessibilityIdentifier("media-comment-count"),
            ]}
          >
            <HStack modifiers={roomy}>
              <CountWords count={count} />
            </HStack>
          </Button>
          <Divider modifiers={[frame({ height: SPACE.S5 })]} />
          <Button
            onPress={onComment}
            modifiers={[buttonStyle("plain"), accessibilityIdentifier("media-comment-start")]}
          >
            <HStack modifiers={roomy}>
              <Text
                modifiers={[
                  font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "medium" }),
                  foregroundStyle(colors.TEXT),
                ]}
              >
                {WORDS.COMMENT}
              </Text>
            </HStack>
          </Button>
        </HStack>
        <Spacer />
      </HStack>
    </DockedRow>
  );
}
