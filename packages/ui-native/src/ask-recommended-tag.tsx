import {
  fixedSize,
  foregroundStyle,
  layoutPriority,
  lineLimit,
  minimumScaleFactor,
} from "@expo/ui/swift-ui/modifiers";
import { RECOMMENDED } from "@repo/features/inbox-list-model";
import type { TextProps } from "react-native";
import { useAccessibilitySize } from "./accessibility.js";
import { font } from "./font.js";
import { NativeText } from "./native-text.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { ROLE_SIZE, TYPE_ROLE } from "./tokens/type.js";

export const RECOMMENDED_TAG_LOOK = {
  ROW: "row",
  BUTTON: "button",
} as const;

type RecommendedTagLook = (typeof RECOMMENDED_TAG_LOOK)[keyof typeof RECOMMENDED_TAG_LOOK];

const TAG_STYLE = {
  [RECOMMENDED_TAG_LOOK.ROW]: TYPE_ROLE.ROW_TAG,
  [RECOMMENDED_TAG_LOOK.BUTTON]: TYPE_ROLE.TAG,
} as const satisfies Record<RecommendedTagLook, string>;

const TAG_SIZE = {
  [RECOMMENDED_TAG_LOOK.ROW]: ROLE_SIZE.ROW_LINE,
  [RECOMMENDED_TAG_LOOK.BUTTON]: ROLE_SIZE.TIME,
} as const satisfies Record<RecommendedTagLook, number>;

const ACCESSIBILITY_SMALLEST = 0.5;

export function RecommendedTag({
  look = RECOMMENDED_TAG_LOOK.ROW,
}: {
  readonly look?: RecommendedTagLook | undefined;
}) {
  const colors = useColors();
  const accessibilitySize = useAccessibilitySize();

  const fit = accessibilitySize
    ? [
        minimumScaleFactor(ACCESSIBILITY_SMALLEST),
        layoutPriority(1),
        fixedSize({ horizontal: false, vertical: true }),
      ]
    : [fixedSize()];

  return (
    <Text
      modifiers={[
        font({ textStyle: TAG_STYLE[look] }),
        foregroundStyle(colors.TEXT_MUTED),
        lineLimit(1),
        ...fit,
      ]}
    >
      {RECOMMENDED}
    </Text>
  );
}

export function NativeRecommendedTag({
  look = RECOMMENDED_TAG_LOOK.ROW,
  ramp,
}: {
  readonly look?: RecommendedTagLook | undefined;
  readonly ramp?: TextProps["dynamicTypeRamp"];
}) {
  const colors = useColors();
  const fits = useAccessibilitySize();

  return (
    <NativeText
      {...(ramp === undefined ? undefined : { dynamicTypeRamp: ramp })}
      numberOfLines={1}
      adjustsFontSizeToFit={fits}
      minimumFontScale={ACCESSIBILITY_SMALLEST}
      style={{ fontSize: TAG_SIZE[look], color: colors.TEXT_MUTED }}
    >
      {RECOMMENDED}
    </NativeText>
  );
}
