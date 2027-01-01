import { createContext, type ReactNode, type Ref, useContext } from "react";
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

export const ROW_HOLD_MS = 350;

const ROW_PRESS_DELAY_MS = 120;

export const HOLD_IS_NOT_A_TAP = () => undefined;

const KEEPS_ITS_PRESSES = () => true;

const OPENS_NOTHING = () => undefined;

const PressAround = createContext<(() => void) | undefined>(undefined);

export const PressAroundProvider = PressAround.Provider;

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
  onPress,
  children,
}: {
  readonly onPress: (() => void) | undefined;
  readonly children: ReactNode;
}) {
  const heldStyle = ({ pressed }: PressableStateCallbackType) => (pressed ? PRESSED : undefined);

  return (
    <Pressable
      accessible={false}
      unstable_pressDelay={ROW_PRESS_DELAY_MS}
      delayLongPress={ROW_HOLD_MS}
      onLongPress={HOLD_IS_NOT_A_TAP}
      disabled={onPress === undefined}
      onPress={onPress}
      style={heldStyle}
    >
      {children}
    </Pressable>
  );
}

export function ScrolledPress({
  style,
  children,
}: {
  readonly style?: StyleProp<ViewStyle> | undefined;
  readonly children: ReactNode;
}) {
  const onPress = useContext(PressAround);

  return (
    <Pressable
      accessible={false}
      delayLongPress={ROW_HOLD_MS}
      onLongPress={HOLD_IS_NOT_A_TAP}
      disabled={onPress === undefined}
      onPress={onPress}
      style={style}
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
      <PressAroundProvider value={OPENS_NOTHING}>{children}</PressAroundProvider>
    </View>
  );
}
