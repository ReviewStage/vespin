import { createContext, useContext, useLayoutEffect } from "react";
import { Animated } from "react-native";
import { useDockSpring } from "./dock-spring.js";
import { SPACE } from "./tokens/space.js";

export const DOCK_GUEST_GAP = SPACE.S2;

export interface DockGuest {
  readonly seated: boolean;
  readonly room: number;
  readonly setFoot: (foot: number) => void;
  readonly setSeated: (seated: boolean) => void;
}

export const DockGuestContext = createContext<DockGuest | undefined>(undefined);

export function useDockGuest(): DockGuest | undefined {
  return useContext(DockGuestContext);
}

export function useDockGuestFoot(bar: number): void {
  const setFoot = useDockGuest()?.setFoot;
  const foot = bar > 0 ? bar + DOCK_GUEST_GAP : 0;

  useLayoutEffect(() => {
    setFoot?.(foot);

    return () => setFoot?.(0);
  }, [setFoot, foot]);
}

export function DockGuestRoom() {
  const height = useDockSpring(useDockGuest()?.room ?? 0, { native: false });

  return <Animated.View pointerEvents="none" style={{ height }} />;
}
