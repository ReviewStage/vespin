import { RNHostView, type RNHostViewProps, VStack } from "@expo/ui/swift-ui";
import { padding } from "@expo/ui/swift-ui/modifiers";
import { requireNativeView } from "expo";
import { type ComponentType, createContext, type ReactNode, useContext, useMemo } from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";
import type { StripBleed } from "./picture-set.js";

const MODULE = "NativeInteractions";
const VIEW = "ScrollCancelsPressesView";

interface ScrollCancelsPressesProps {
  readonly style: ViewStyle;
  readonly heldForMenu: boolean;
}

const ScrollCancelsPresses: ComponentType<ScrollCancelsPressesProps> =
  requireNativeView<ScrollCancelsPressesProps>(MODULE, VIEW);

const styles = StyleSheet.create({
  watch: { position: "absolute", width: 0, height: 0 },
});

const HostedRoomContext = createContext<number | undefined>(undefined);

const HeldForMenuContext = createContext(false);

export function HeldForMenu({ children }: { readonly children: ReactNode }) {
  return <HeldForMenuContext.Provider value>{children}</HeldForMenuContext.Provider>;
}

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

export function HostedViews({
  bleed,
  children,
  ...props
}: RNHostViewProps & { readonly bleed?: StripBleed | undefined }) {
  const room = useContext(HostedRoomContext);
  const heldForMenu = useContext(HeldForMenuContext);

  const start = bleed?.start ?? 0;
  const end = bleed?.end ?? 0;

  const firstMeasure = useMemo(
    () => ({
      maxWidth: room === undefined ? undefined : Math.max(0, room) + start + end,
      paddingStart: start,
      paddingEnd: end,
    }),
    [room, start, end],
  );

  const hosted = (
    <RNHostView {...props}>
      <View collapsable={false} style={firstMeasure}>
        <HostedRoom width={undefined}>{children}</HostedRoom>
        <ScrollCancelsPresses style={styles.watch} heldForMenu={heldForMenu} />
      </View>
    </RNHostView>
  );

  return bleed === undefined ? (
    hosted
  ) : (
    <VStack modifiers={[padding({ leading: -start, trailing: -end })]}>{hosted}</VStack>
  );
}

export function HostedCard({ children }: { readonly children: ReactNode }) {
  if (children === undefined || children === null) return null;

  return (
    <HostedViews matchContents={{ vertical: true }}>
      <View>{children}</View>
    </HostedViews>
  );
}
