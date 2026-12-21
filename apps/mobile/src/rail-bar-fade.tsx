import { BarFade, useColors, useSideRail } from "@repo/ui-native";
import type { ReactElement } from "react";
import { useBarRoom } from "./use-bar-room.js";

const RAIL_GROUND = {
  GROUND: "GROUND",
  GROUPED: "GROUPED",
} as const;

type RailGround = (typeof RAIL_GROUND)[keyof typeof RAIL_GROUND];

function RailBarFade({ ground }: { readonly ground: RailGround }) {
  const colors = useColors();
  const rail = useSideRail();
  const room = useBarRoom();

  return rail && room !== undefined ? <BarFade ground={colors[ground]} height={room} /> : null;
}

export function railBarLayout({ children }: { readonly children: ReactElement }): ReactElement {
  return (
    <>
      {children}
      <RailBarFade ground={RAIL_GROUND.GROUND} />
    </>
  );
}

export function groupedRailBarLayout({
  children,
}: {
  readonly children: ReactElement;
}): ReactElement {
  return (
    <>
      {children}
      <RailBarFade ground={RAIL_GROUND.GROUPED} />
    </>
  );
}
