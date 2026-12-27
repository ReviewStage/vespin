import { type ReactNode, useRef, useState } from "react";
import {
  HoverPopover,
  HoverPopoverContent,
  HoverPopoverTrigger,
} from "../hover-popover/hover-popover.js";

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
    <HoverPopover open={open} onOpenChange={setOpen}>
      <HoverPopoverTrigger ref={trigger} className={TRIGGER}>
        {label}
      </HoverPopoverTrigger>
      <HoverPopoverContent
        label={title ?? label}
        anchor={trigger}
        initialFocus={(type) => type === "keyboard"}
        finalFocus={trigger}
      >
        <div className={CARD}>{children}</div>
      </HoverPopoverContent>
    </HoverPopover>
  );
}
