import type { ComponentProps, MouseEvent } from "react";
import { pressOnBareGround } from "./disclosure.js";

export const GROUND_PRESS_REACH = {
  OUTWARD: "outward",
  HELD: "held",
} as const;

export type GroundPressReach = (typeof GROUND_PRESS_REACH)[keyof typeof GROUND_PRESS_REACH];

function groundPress(
  event: MouseEvent<HTMLElement>,
  reach: GroundPressReach,
  onPress: () => void,
): void {
  if (reach === GROUND_PRESS_REACH.OUTWARD && event.defaultPrevented) return;

  if (!pressOnBareGround(event)) return;

  if (window.getSelection()?.isCollapsed === false) return;

  if (reach === GROUND_PRESS_REACH.HELD) event.stopPropagation();

  onPress();
}

export function GroundPress({
  onPress,
  reach = GROUND_PRESS_REACH.OUTWARD,
  ...rest
}: Omit<ComponentProps<"div">, "onClick"> & {
  onPress: (() => void) | undefined;
  reach?: GroundPressReach | undefined;
}): React.JSX.Element {
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the ground hears the pointer alone; a control inside it is the keyboard's.
    // biome-ignore lint/a11y/useKeyWithClickEvents: a key on a control inside reaches it as a click, which the ground leaves to the control.
    <div
      {...rest}
      onClick={onPress === undefined ? undefined : (event) => groundPress(event, reach, onPress)}
    />
  );
}
