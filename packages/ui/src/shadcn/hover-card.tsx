import { PreviewCard as PreviewCardPrimitive } from "@base-ui/react/preview-card";
import { cn } from "../cn.js";
import { MenuCardFrame } from "../components/card/card.js";
import { TOOLTIP_SURFACE } from "./tooltip.js";

const HOVER_CARD_GAP = 8;
const HOVER_CARD_MARGIN = 8;

const ARRIVE =
  "origin-top-left animate-hover-card-in data-leaving:animate-none data-[side=bottom]:[--hover-card-from-y:calc(-1*var(--ui-hover-card-shift))] data-[side=top]:origin-bottom-left data-[side=top]:[--hover-card-from-y:var(--ui-hover-card-shift)] data-[side=right]:[--hover-card-from-x:calc(-1*var(--ui-hover-card-shift))] data-[side=left]:origin-top-right data-[side=left]:[--hover-card-from-x:var(--ui-hover-card-shift)]";

function HoverCard({ ...props }: PreviewCardPrimitive.Root.Props) {
  return <PreviewCardPrimitive.Root data-slot="hover-card" {...props} />;
}

function HoverCardContent({
  className,
  side = "bottom",
  sideOffset = HOVER_CARD_GAP,
  align = "start",
  alignOffset = 0,
  anchor,
  collisionAvoidance,
  ...props
}: PreviewCardPrimitive.Popup.Props &
  Pick<
    PreviewCardPrimitive.Positioner.Props,
    "align" | "alignOffset" | "side" | "sideOffset" | "anchor" | "collisionAvoidance"
  >) {
  return (
    <PreviewCardPrimitive.Portal data-slot="hover-card-portal">
      <PreviewCardPrimitive.Positioner
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
        anchor={anchor}
        collisionPadding={HOVER_CARD_MARGIN}
        collisionAvoidance={collisionAvoidance}
        positionMethod="fixed"
        className="isolate z-tooltip"
      >
        <PreviewCardPrimitive.Popup
          data-slot="hover-card-content"
          render={(frame) => <MenuCardFrame {...frame} />}
          className={cn(
            TOOLTIP_SURFACE,
            ARRIVE,
            "ui-tooltip-card pointer-events-auto flex w-tooltip-card cursor-default flex-col items-stretch gap-hover-card-gap rounded-hover-card border-0 p-hover-card text-label font-text text-popover-foreground shadow-hover-card wrap-normal select-text empty:hidden",
            className,
          )}
          {...props}
        />
      </PreviewCardPrimitive.Positioner>
    </PreviewCardPrimitive.Portal>
  );
}

export { HoverCard, HoverCardContent };
