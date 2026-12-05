import { repositoryPathOf } from "./repository-path.ts";

export const NATIVE_PRESS_GUARD_RULE = "vespin/no-raw-press-outside-ui-native";

const UI_NATIVE_PACKAGE = "packages/ui-native/";

export const REACT_NATIVE_MODULE = "react-native";

export const RAW_NATIVE_CONTROLS: ReadonlySet<string> = new Set([
  "Button",
  "Pressable",
  "Switch",
  "TextInput",
  "TouchableHighlight",
  "TouchableNativeFeedback",
  "TouchableOpacity",
  "TouchableWithoutFeedback",
]);

export const NATIVE_PRESS_EVENTS: ReadonlySet<string> = new Set([
  "onLongPress",
  "onPress",
  "onPressIn",
  "onPressOut",
]);

export function isWrappedModule(source: string): boolean {
  return (
    source === "@expo/ui" ||
    source.startsWith("@expo/ui/") ||
    source === "expo-glass-effect" ||
    source.startsWith("expo-glass-effect/")
  );
}

export function isOutsideUiNative(filename: string): boolean {
  return !repositoryPathOf(filename).startsWith(UI_NATIVE_PACKAGE);
}
