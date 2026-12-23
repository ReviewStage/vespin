import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { type ReactNode, useRef, useState } from "react";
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

const TRIGGER =
  "ui-text-popover-trigger m-0 inline-block cursor-press rounded-text-link border-0 bg-transparent p-0 text-start text-caption font-text text-muted-foreground no-underline decoration-1 underline-offset-[0.24em] transition-[color,text-decoration-color] duration-(--ui-duration-hover) ease-motion-exit hover:text-foreground hover:underline focus-visible:text-foreground focus-visible:underline data-popup-open:text-foreground data-popup-open:underline";

const CARD =
  "ui-text-popover-card flex w-popover-narrow max-w-full flex-col gap-ui-6 p-card-inset-snug text-caption text-muted-foreground";

export function TextPopover({
  label,
  title,
  children,
}: {
  label: string;
  title?: string | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement | null>(null);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Trigger
        ref={trigger}
        openOnHover
        delay={HOVER.OPEN}
        closeDelay={HOVER.CLOSE}
        className={TRIGGER}
      >
        {label}
      </PopoverPrimitive.Trigger>
      <PopoverContent
        side="bottom"
        align="start"
        layer={layerOf(trigger.current)}
        aria-label={title ?? label}
        initialFocus={(type) => type === "keyboard"}
        finalFocus={trigger}
      >
        <div className={CARD}>{children}</div>
      </PopoverContent>
    </Popover>
  );
}
