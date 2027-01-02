import { Group, RNHostView, type RNHostViewProps } from "@expo/ui/swift-ui";
import { ignoreSafeArea } from "@expo/ui/swift-ui/modifiers";
import { requireNativeView } from "expo";
import { type ComponentType, createContext, type ReactNode, useContext, useMemo } from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";

const MODULE = "NativeInteractions";
const VIEW = "ScrollCancelsPressesView";

interface ScrollCancelsPressesProps {
  readonly style: ViewStyle;
  readonly heldForMenu: boolean;
}

const ScrollCancelsPresses: ComponentType<ScrollCancelsPressesProps> =
  requireNativeView<ScrollCancelsPressesProps>(MODULE, VIEW);

const styles = StyleSheet.create({
  page: { flex: 1 },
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

export function HostedViews({ children, ...props }: RNHostViewProps) {
  const room = useContext(HostedRoomContext);
  const heldForMenu = useContext(HeldForMenuContext);

  const firstMeasure = useMemo(
    () => (room === undefined ? undefined : { maxWidth: Math.max(0, room) }),
    [room],
  );

  return (
    <RNHostView {...props}>
      <View collapsable={false} style={firstMeasure}>
        <HostedRoom width={undefined}>{children}</HostedRoom>
        <ScrollCancelsPresses style={styles.watch} heldForMenu={heldForMenu} />
      </View>
    </RNHostView>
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

const HostedPageContext = createContext(false);

export function useHostedPage(): boolean {
  return useContext(HostedPageContext);
}

export function HostedPage({ children }: { readonly children: ReactNode }) {
  return (
    <Group modifiers={[ignoreSafeArea({ edges: "bottom" })]}>
      <RNHostView>
        <View collapsable={false} style={styles.page}>
          <HostedPageContext value>{children}</HostedPageContext>
        </View>
      </RNHostView>
    </Group>
  );
}
