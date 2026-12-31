import type {
  AppState as NativeAppState,
  Keyboard as NativeKeyboard,
  Settings as NativeSettings,
} from "react-native";

export const AppState = {
  addEventListener: () => ({ remove: () => undefined }),
} satisfies Pick<typeof NativeAppState, "addEventListener">;

export const Keyboard = {
  isVisible: () => false,
} satisfies Pick<typeof NativeKeyboard, "isVisible">;

const settings = new Map<string, unknown>();

export const Settings = {
  get: (key) => settings.get(key),
  set: (values) => {
    for (const [key, value] of Object.entries(values)) settings.set(key, value);
  },
} satisfies Pick<typeof NativeSettings, "get" | "set">;
