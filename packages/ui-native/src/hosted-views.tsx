import { RNHostView, type RNHostViewProps } from "@expo/ui/swift-ui";
import { requireNativeView } from "expo";
import type { ComponentType } from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";

const MODULE = "NativeInteractions";
const VIEW = "ScrollCancelsPressesView";

const ScrollCancelsPresses: ComponentType<{ readonly style: ViewStyle }> = requireNativeView<{
  readonly style: ViewStyle;
}>(MODULE, VIEW);

const styles = StyleSheet.create({
  watch: { position: "absolute", width: 0, height: 0 },
});

export function HostedViews({ children, ...props }: RNHostViewProps) {
  return (
    <RNHostView {...props}>
      <View collapsable={false}>
        {children}
        <ScrollCancelsPresses style={styles.watch} />
      </View>
    </RNHostView>
  );
}
