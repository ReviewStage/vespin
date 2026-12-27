import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import type { ComponentProps, ReactNode, RefObject } from "react";
import { Popover, PopoverContent } from "../../shadcn/popover.js";

const HOVER = {
  OPEN: 120,
  CLOSE: 180,
} as const;

const POPOVER_LAYER = {
  WINDOW: "window",
  DIALOG: "dialog",
} as const;

type PopoverLayer = (typeof POPOVER_LAYER)[keyof typeof POPOVER_LAYER];

function layerOf(anchor: HTMLElement | null): PopoverLayer {
  return anchor?.closest('[aria-modal="true"]') == null
    ? POPOVER_LAYER.WINDOW
    : POPOVER_LAYER.DIALOG;
}

export function HoverPopover({
  open,
  onOpenChange,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <Popover open={open} onOpenChange={(next) => onOpenChange(next)}>
      {children}
    </Popover>
  );
}

export type HoverPopoverTriggerProps = Omit<
  ComponentProps<typeof PopoverPrimitive.Trigger>,
  "openOnHover" | "delay" | "closeDelay"
>;

export function HoverPopoverTrigger(props: HoverPopoverTriggerProps): React.JSX.Element {
  return (
    <PopoverPrimitive.Trigger openOnHover delay={HOVER.OPEN} closeDelay={HOVER.CLOSE} {...props} />
  );
}

export type HoverPopoverContentProps = Pick<
  ComponentProps<typeof PopoverContent>,
  "side" | "align" | "initialFocus" | "finalFocus" | "children"
> & {
  label: string;
  anchor: RefObject<HTMLElement | null>;
};

export function HoverPopoverContent({
  label,
  anchor,
  ...props
}: HoverPopoverContentProps): React.JSX.Element {
  return (
    <PopoverContent anchor={anchor} layer={layerOf(anchor.current)} aria-label={label} {...props} />
  );
}
