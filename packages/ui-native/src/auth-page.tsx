import { VStack } from "@expo/ui/swift-ui";
import {
  accessibilityAddTraits,
  foregroundStyle,
  frame,
  multilineTextAlignment,
  padding,
} from "@expo/ui/swift-ui/modifiers";
import type { ReactNode } from "react";
import { useWindowDimensions } from "react-native";
import { useAccessibilitySize, useAnnounced } from "./accessibility.js";
import { BrandMark } from "./brand-mark.js";
import { font } from "./font.js";
import { Spacer } from "./screen.js";
import { SCROLL_BAR, Scroll } from "./scroll.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { LAYOUT_SIZE, MARK_SIZE, SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const AUTH_MARK_SIZE = MARK_SIZE.AUTH_MARK;

const AUTH_TALLEST = LAYOUT_SIZE.AUTH_TALLEST;

const WIDE_WINDOW = 700;

const SHORT_WINDOW = 520;

const AUTH_COLUMN_WIDTH = LAYOUT_SIZE.AUTH_COLUMN_WIDTH;

type AuthPageProps = {
  readonly title: string;
  readonly children: ReactNode;
  readonly error?: string | undefined;
};

function AuthHead({ title }: Pick<AuthPageProps, "title">) {
  const colors = useColors();
  const centered = multilineTextAlignment("center");

  return (
    <VStack spacing={SPACE.S2}>
      <BrandMark size={AUTH_MARK_SIZE} />
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.PAGE_HEADING, weight: "semibold" }),
          foregroundStyle(colors.TEXT),
          centered,
          accessibilityAddTraits(["isHeader"]),
        ]}
      >
        {title}
      </Text>
    </VStack>
  );
}

function AuthFoot({ children, error }: Pick<AuthPageProps, "children" | "error">) {
  const colors = useColors();
  const centered = multilineTextAlignment("center");

  return (
    <VStack spacing={SPACE.S5}>
      <VStack spacing={SPACE.S2}>{children}</VStack>
      {error === undefined ? null : (
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.ROW_LINE }),
            foregroundStyle(colors.DANGER_TEXT),
            centered,
          ]}
        >
          {error}
        </Text>
      )}
    </VStack>
  );
}

export function AuthPage({ title, children, error }: AuthPageProps) {
  const { width, height } = useWindowDimensions();
  const large = useAccessibilitySize() || height < SHORT_WINDOW;
  useAnnounced(error);

  const column = [
    frame({ maxWidth: AUTH_COLUMN_WIDTH }),
    padding({ horizontal: SPACE.S5, vertical: SPACE.S5 }),
    frame({ maxWidth: Number.POSITIVE_INFINITY }),
  ];

  const head = <AuthHead title={title} />;

  const foot = <AuthFoot error={error}>{children}</AuthFoot>;

  if (large) {
    return (
      <Scroll bar={SCROLL_BAR.APART}>
        <VStack spacing={SPACE.S10} modifiers={column}>
          {head}
          {foot}
        </VStack>
      </Scroll>
    );
  }

  return (
    <VStack
      modifiers={[
        frame({ maxWidth: Number.POSITIVE_INFINITY, maxHeight: Number.POSITIVE_INFINITY }),
      ]}
    >
      <VStack
        spacing={SPACE.S5}
        modifiers={[
          ...column,
          frame({ maxHeight: width >= WIDE_WINDOW ? AUTH_TALLEST : Number.POSITIVE_INFINITY }),
        ]}
      >
        <Spacer />
        {head}
        <Spacer />
        {foot}
      </VStack>
    </VStack>
  );
}
