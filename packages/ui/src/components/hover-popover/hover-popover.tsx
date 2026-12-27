import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import {
  type ComponentProps,
  type ReactElement,
  type ReactNode,
  type RefObject,
  useRef,
} from "react";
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

function layerOf(button: HTMLElement | null): PopoverLayer {
  return button?.closest('[aria-modal="true"]') == null
    ? POPOVER_LAYER.WINDOW
    : POPOVER_LAYER.DIALOG;
}

export function HoverPopover({
  title,
  trigger,
  open,
  onOpenChange,
  anchor,
  children,
  ...content
}: {
  title: string;
  trigger: ReactElement;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  anchor?: RefObject<HTMLElement | null> | undefined;
  children: ReactNode;
} & Pick<
  ComponentProps<typeof PopoverContent>,
  "side" | "align" | "initialFocus" | "finalFocus"
>): React.JSX.Element {
  const button = useRef<HTMLButtonElement | null>(null);

  return (
    <Popover open={open} onOpenChange={(next) => onOpenChange(next)}>
      <PopoverPrimitive.Trigger
        ref={button}
        openOnHover
        delay={HOVER.OPEN}
        closeDelay={HOVER.CLOSE}
        render={trigger}
      />
      <PopoverContent
        anchor={anchor}
        layer={layerOf(button.current)}
        aria-label={title}
        finalFocus={button}
        {...content}
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}
