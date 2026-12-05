import { Activity, type ReactNode, useState } from "react";
import { NativeComponentRegistry, StyleSheet, type ViewProps } from "react-native";

const KEPT_DISPLAY = "contents";

type ViewConfig = ReturnType<Parameters<typeof NativeComponentRegistry.get>[1]>;

// SAFETY: React Native nests a style's attributes under `style`, which its generated type also reads against the one-attribute index signature.
const KEPT_VIEW_CONFIG = {
  uiViewClassName: "RCTView",
  validAttributes: { style: { display: { process: () => KEPT_DISPLAY } } },
} as ViewConfig;

const KeptViews = NativeComponentRegistry.get<ViewProps>(
  "FrozenWhenHiddenViews",
  () => KEPT_VIEW_CONFIG,
);

const styles = StyleSheet.create({
  kept: { display: KEPT_DISPLAY },
});

export function FrozenWhenHidden({
  shown,
  children,
}: {
  readonly shown: boolean;
  readonly children: ReactNode;
}) {
  const [reached, reach] = useState(shown);

  if (shown && !reached) reach(true);

  return (
    <Activity mode={shown ? "visible" : "hidden"}>
      <KeptViews style={styles.kept}>{reached ? children : null}</KeptViews>
    </Activity>
  );
}
