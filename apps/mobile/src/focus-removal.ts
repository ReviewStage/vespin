import { NativeComponentRegistry, type ViewProps } from "react-native";

export const FocusRemoval = NativeComponentRegistry.get<ViewProps>("FocusRemoval", () => ({
  uiViewClassName: "FocusRemoval",
  validAttributes: {},
}));
