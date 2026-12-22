import { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip";
import { cn } from "../cn.js";
import { REPLAY_PRIVATE } from "../session-replay-marks.js";

export const TOOLTIP_GAP = 6;
export const TOOLTIP_MARGIN = 6;

const TOOLTIP_LOOK = `ui-tooltip font-sans text-group font-text origin-(--transform-origin) animate-tooltip-in data-leaving:pointer-events-none data-leaving:animate-tooltip-leave in-data-[ui-profile=desktop]:[-webkit-app-region:no-drag]`;

export const TOOLTIP_SURFACE = `${REPLAY_PRIVATE} ${TOOLTIP_LOOK}`;

function Tooltip({ ...props }: TooltipPrimitive.Root.Props) {
  return <TooltipPrimitive.Root data-slot="tooltip" {...props} />;
}

function TooltipContent({
  className,
  side = "bottom",
  sideOffset = TOOLTIP_GAP,
  align = "center",
  alignOffset = 0,
  anchor,
  collisionAvoidance,
  shownInReplay = false,
  children,
  ...props
}: TooltipPrimitive.Popup.Props & {
  shownInReplay?: boolean | undefined;
} & Pick<
    TooltipPrimitive.Positioner.Props,
    "align" | "alignOffset" | "side" | "sideOffset" | "anchor" | "collisionAvoidance"
  >) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Positioner
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
        anchor={anchor}
        collisionPadding={TOOLTIP_MARGIN}
        collisionAvoidance={collisionAvoidance}
        positionMethod="fixed"
        className="isolate z-tooltip"
      >
        <TooltipPrimitive.Popup
          data-slot="tooltip-content"
          className={cn(
            shownInReplay ? TOOLTIP_LOOK : TOOLTIP_SURFACE,
            "pointer-events-none flex w-fit max-w-tooltip items-center gap-icon-gap rounded-tooltip border border-tooltip-edge bg-tooltip px-ui-8 py-ui-6 text-tooltip-foreground shadow-tooltip wrap-anywhere",
            className,
          )}
          {...props}
        >
          {children}
        </TooltipPrimitive.Popup>
      </TooltipPrimitive.Positioner>
    </TooltipPrimitive.Portal>
  );
}

export { Tooltip, TooltipContent };
