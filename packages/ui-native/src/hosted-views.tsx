import { RNHostView, type RNHostViewProps } from "@expo/ui/swift-ui";
import { requireNativeView } from "expo";
import { type ComponentType, createContext, type ReactNode, useContext, useMemo } from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";

const MODULE = "NativeInteractions";
const VIEW = "ScrollCancelsPressesView";

const ScrollCancelsPresses: ComponentType<{ readonly style: ViewStyle }> = requireNativeView<{
  readonly style: ViewStyle;
}>(MODULE, VIEW);

const styles = StyleSheet.create({
  watch: { position: "absolute", width: 0, height: 0 },
});

const HostedRoomContext = createContext<number | undefined>(undefined);

export function HostedRoom({
  width,
  children,
}: {
  readonly width: number | undefined;
  readonly children: ReactNode;
}) {
  return <HostedRoomContext.Provider value={width}>{children}</HostedRoomContext.Provider>;
}

export function HostedRoomInset({
  inset,
  children,
}: {
  readonly inset: number;
  readonly children: ReactNode;
}) {
  const room = useContext(HostedRoomContext);

  return <HostedRoom width={room === undefined ? undefined : room - inset}>{children}</HostedRoom>;
}

export function HostedViews({ children, ...props }: RNHostViewProps) {
  const room = useContext(HostedRoomContext);

  const firstMeasure = useMemo(
    () => (room === undefined ? undefined : { maxWidth: Math.max(0, room) }),
    [room],
  );

  return (
    <RNHostView {...props}>
      <View collapsable={false} style={firstMeasure}>
        <HostedRoom width={undefined}>{children}</HostedRoom>
        <ScrollCancelsPresses style={styles.watch} />
      </View>
    </RNHostView>
  );
}
