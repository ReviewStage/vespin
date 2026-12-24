import type { AppState as NativeAppState } from "react-native";

export const AppState = {
  addEventListener: () => ({ remove: () => undefined }),
} satisfies Pick<typeof NativeAppState, "addEventListener">;
