import type { ReactNode, Ref } from "react";
import {
  type HostInstance,
  Pressable,
  type PressableProps,
  type PressableStateCallbackType,
  type StyleProp,
  View,
  type ViewStyle,
} from "react-native";

const PRESSED_OPACITY = 0.35;

const PRESSED = { opacity: PRESSED_OPACITY } as const;

const MENU_HOLD_MS = 350;

const ROW_PRESS_DELAY_MS = 120;

export const HOLD_UNDER_MENU = {
  onLongPress: () => undefined,
  delayLongPress: MENU_HOLD_MS,
} as const;

const KEEPS_ITS_PRESSES = () => true;

export function Press({
  style,
  ...props
}: Omit<PressableProps, "style"> & {
  readonly style?: StyleProp<ViewStyle>;
  readonly children?: ReactNode;
  readonly ref?: Ref<HostInstance> | undefined;
}) {
  const pressedStyle = ({ pressed }: PressableStateCallbackType) => [
    style,
    pressed ? PRESSED : undefined,
  ];

  return <Pressable {...props} style={pressedStyle} />;
}

export function RowPress({
  held,
  style,
  onPress,
  children,
}: {
  readonly held: string;
  readonly style?: StyleProp<ViewStyle>;
  readonly onPress: () => void;
  readonly children: ReactNode;
}) {
  const heldStyle = ({ pressed }: PressableStateCallbackType) => [
    style,
    pressed ? { backgroundColor: held } : undefined,
  ];

  return (
    <Pressable
      accessible={false}
      unstable_pressDelay={ROW_PRESS_DELAY_MS}
      {...HOLD_UNDER_MENU}
      onPress={onPress}
      style={heldStyle}
    >
      {children}
    </Pressable>
  );
}

export function OwnPresses({
  style,
  children,
}: {
  readonly style?: StyleProp<ViewStyle>;
  readonly children: ReactNode;
}) {
  return (
    <View style={style} onStartShouldSetResponder={KEEPS_ITS_PRESSES}>
      {children}
    </View>
  );
}
