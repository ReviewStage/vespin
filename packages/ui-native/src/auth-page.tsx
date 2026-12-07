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
import { SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const AUTH_MARK_SIZE = 56;

const AUTH_TALLEST = 640;

const WIDE_WINDOW = 700;

const SHORT_WINDOW = 520;

const AUTH_COLUMN_WIDTH = 360;

type AuthPageProps = {
  readonly title: string;
  readonly children: ReactNode;
  readonly error?: string | undefined;
  readonly footnote?: string | undefined;
};

function AuthHead({ title }: Pick<AuthPageProps, "title">) {
  const colors = useColors();
  const centered = multilineTextAlignment("center");

  return (
    <VStack spacing={SPACE.TIGHT * 2}>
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

function AuthFoot({
  children,
  error,
  footnote,
}: Pick<AuthPageProps, "children" | "error" | "footnote">) {
  const colors = useColors();
  const centered = multilineTextAlignment("center");

  return (
    <VStack spacing={SPACE.PAGE}>
      <VStack spacing={SPACE.TIGHT * 2}>{children}</VStack>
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
      {footnote === undefined ? null : (
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.ROW_LINE }),
            foregroundStyle(colors.TEXT_MUTED),
            centered,
          ]}
        >
          {footnote}
        </Text>
      )}
    </VStack>
  );
}

export function AuthPage({ title, children, error, footnote }: AuthPageProps) {
  const { width, height } = useWindowDimensions();
  const large = useAccessibilitySize() || height < SHORT_WINDOW;
  useAnnounced(error);

  const column = [
    frame({ maxWidth: AUTH_COLUMN_WIDTH }),
    padding({ horizontal: SPACE.PAGE, vertical: SPACE.PAGE }),
    frame({ maxWidth: Number.POSITIVE_INFINITY }),
  ];

  const head = <AuthHead title={title} />;

  const foot = (
    <AuthFoot error={error} footnote={footnote}>
      {children}
    </AuthFoot>
  );

  if (large) {
    return (
      <Scroll bar={SCROLL_BAR.APART}>
        <VStack spacing={SPACE.PAGE * 2} modifiers={column}>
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
        spacing={SPACE.PAGE}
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
