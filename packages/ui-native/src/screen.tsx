import { Host, Spacer } from "@expo/ui/swift-ui";
import { tint } from "@expo/ui/swift-ui/modifiers";
import type { ReactNode } from "react";
import { BAR_KIND, barSubtitle } from "./interactions.js";
import { useColors } from "./tokens/colors.js";

export const NO_GROUND = "transparent";

export const SCREEN_GROUND = { PLAIN: "GROUND", GROUPED: "GROUPED" } as const;

export type ScreenGround = (typeof SCREEN_GROUND)[keyof typeof SCREEN_GROUND];

export function Screen({
  clear = false,
  children,
  subtitle,
  ground = SCREEN_GROUND.PLAIN,
}: {
  readonly clear?: boolean | undefined;
  readonly children: ReactNode;
  readonly subtitle?: string | undefined;
  readonly ground?: ScreenGround;
}) {
  const colors = useColors();

  return (
    <Host
      style={{ flex: 1, backgroundColor: clear ? NO_GROUND : colors[ground] }}
      modifiers={[tint(colors.TEXT), barSubtitle(BAR_KIND.STACK, subtitle)]}
    >
      {children}
    </Host>
  );
}

export { Spacer };
