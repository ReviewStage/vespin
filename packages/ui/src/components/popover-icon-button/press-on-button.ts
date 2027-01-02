import type { PopoverRoot } from "@base-ui/react/popover";

export const OUTSIDE_PRESS = "outside-press" satisfies PopoverRoot.ChangeEventReason;

export function pressOnButton(
  details: PopoverRoot.ChangeEventDetails,
  button: HTMLElement | null,
): boolean {
  const target = details.event?.target;

  return (
    details.reason === OUTSIDE_PRESS && target instanceof Node && button?.contains(target) === true
  );
}
