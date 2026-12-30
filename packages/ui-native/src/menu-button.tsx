import { requireNativeView } from "expo";
import type { ComponentType, ReactNode } from "react";
import {
  type NativeSyntheticEvent,
  type StyleProp,
  useColorScheme,
  View,
  type ViewStyle,
} from "react-native";
import { longPressTree } from "./long-press-menu.js";
import { type MenuGroup, menuPressAt } from "./row-menu-model.js";
import { useColors } from "./tokens/colors.js";

interface NativeMenuButtonProps {
  readonly menu: string;
  readonly heard: string;
  readonly buttonId: string | undefined;
  readonly style?: StyleProp<ViewStyle> | undefined;
  readonly onPressPlace: (
    event: NativeSyntheticEvent<{ readonly path: readonly number[] }>,
  ) => void;
  readonly onStartShouldSetResponder: () => boolean;
  readonly children: ReactNode;
}

const NativeMenuButton: ComponentType<NativeMenuButtonProps> =
  requireNativeView<NativeMenuButtonProps>("NativeInteractions", "MenuButtonView");

const OWNS_ITS_TAP = () => true;

export function MenuButton({
  label,
  title,
  groups,
  testId,
  style,
  onPicked,
  children,
}: {
  readonly label: string;
  readonly title?: string | undefined;
  readonly groups: readonly MenuGroup[];
  readonly testId?: string | undefined;
  readonly style?: StyleProp<ViewStyle> | undefined;
  readonly onPicked?: (() => void) | undefined;
  readonly children: ReactNode;
}) {
  const colors = useColors();
  const dark = useColorScheme() === "dark";

  return (
    <NativeMenuButton
      menu={longPressTree(groups, title, colors, dark)}
      heard={label}
      buttonId={testId}
      style={style}
      onPressPlace={(event) => {
        onPicked?.();
        menuPressAt(groups, event.nativeEvent.path)?.();
      }}
      onStartShouldSetResponder={OWNS_ITS_TAP}
    >
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {children}
      </View>
    </NativeMenuButton>
  );
}
