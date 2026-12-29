import {
  createContext,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import { Animated, StyleSheet, View } from "react-native";
import { SafeAreaListener, useSafeAreaInsets } from "react-native-safe-area-context";
import { useSizeScale, useTextScale } from "./accessibility.js";
import { callDockLayout } from "./call-dock-model.js";
import {
  DOCK_GUEST_GAP,
  DockGuestContext,
  DockGuestRoom,
  useDockGuest,
} from "./dock-guest-room.js";
import { DOCK_RISE, useDockSpring } from "./dock-spring.js";
import { DockedRow, DockRoom, useDockColumn } from "./glass-bar.js";
import { KeyboardDockArea } from "./keyboard-dock.js";
import { SPACE_OFF_GRID } from "./tokens/space.js";

interface DockGuestPlace {
  readonly foot: number;
  readonly inset: number | undefined;
  readonly seated: boolean;
}

const PlaceGuest = createContext<((place: DockGuestPlace) => void) | undefined>(undefined);

const styles = StyleSheet.create({
  fill: { flex: 1 },
  docked: { position: "absolute", left: 0, right: 0, bottom: 0, alignItems: "center" },
});

const nothing = () => undefined;

export function DockGuestPage({
  inFront,
  children,
}: {
  readonly inFront: boolean;
  readonly children: ReactNode;
}) {
  const place = useContext(PlaceGuest);
  const fontScale = useTextScale();
  const markScale = useSizeScale();
  const [foot, setFoot] = useState(0);
  const [inset, setInset] = useState<number | undefined>(undefined);
  const [seated, setSeated] = useState(false);
  const stands = place !== undefined;

  useLayoutEffect(() => {
    if (inFront) place?.({ foot, inset, seated });
  }, [place, inFront, foot, inset, seated]);

  const room = stands
    ? callDockLayout(seated, { fontScale, markScale }).height + DOCK_GUEST_GAP
    : 0;

  const guest = useMemo(
    () => (stands ? { seated, room, setFoot, setSeated } : undefined),
    [stands, seated, room],
  );

  return (
    <DockGuestContext value={guest}>
      <DockRoom value={room === 0 ? 0 : room + SPACE_OFF_GRID.S2_5}>{children}</DockRoom>
      {stands ? (
        <SafeAreaListener
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
          onChange={({ insets }) => setInset(insets.bottom)}
        />
      ) : null}
    </DockGuestContext>
  );
}

export function DockSeat({ children }: { readonly children: ReactNode }) {
  const setSeated = useDockGuest()?.setSeated;

  useLayoutEffect(() => {
    setSeated?.(true);

    return () => setSeated?.(false);
  }, [setSeated]);

  return <DockedRow under={<DockGuestRoom />}>{children}</DockedRow>;
}

function GuestOverPages({
  place,
  leaving,
  onLeft,
  children,
}: {
  readonly place: DockGuestPlace;
  readonly leaving: boolean;
  readonly onLeft: () => void;
  readonly children: ReactNode;
}) {
  const { bottom, left, right } = useSafeAreaInsets();
  const column = useDockColumn();
  const rise = (place.inset ?? bottom) + SPACE_OFF_GRID.S2_5 + place.foot;
  const sunk = useDockSpring(leaving ? DOCK_GUEST_GAP : 0, { native: true, onRest: onLeft });

  return (
    <KeyboardDockArea
      {...DOCK_RISE}
      rise={rise}
      bottomEdge={false}
      pointerEvents="box-none"
      style={StyleSheet.absoluteFill}
      onOverlap={nothing}
    >
      <View collapsable={false} pointerEvents="none" />
      <View
        collapsable={false}
        pointerEvents={leaving ? "none" : "box-none"}
        style={[styles.docked, { paddingLeft: left, paddingRight: right }]}
      >
        <Animated.View
          pointerEvents="box-none"
          style={[column, { transform: [{ translateY: sunk }] }]}
        >
          {children}
        </Animated.View>
      </View>
    </KeyboardDockArea>
  );
}

export function DockGuestHost<Guest>({
  guest,
  drawGuest,
  children,
}: {
  readonly guest: Guest | undefined;
  readonly drawGuest: (
    guest: Guest,
    at: { readonly seated: boolean; readonly leaving: boolean },
  ) => ReactNode;
  readonly children: ReactNode;
}) {
  const [place, setPlace] = useState<DockGuestPlace | undefined>(undefined);
  const [held, setHeld] = useState(guest);
  const leaving = guest === undefined;

  if (guest !== undefined && guest !== held) setHeld(guest);

  const drawn = guest ?? held;

  return (
    <PlaceGuest value={leaving ? undefined : setPlace}>
      <View style={styles.fill}>
        {children}
        {drawn === undefined || place === undefined ? null : (
          <GuestOverPages
            place={place}
            leaving={leaving}
            onLeft={() => {
              if (!leaving) return;
              setHeld(undefined);
              setPlace(undefined);
            }}
          >
            {drawGuest(drawn, { seated: place.seated, leaving })}
          </GuestOverPages>
        )}
      </View>
    </PlaceGuest>
  );
}
