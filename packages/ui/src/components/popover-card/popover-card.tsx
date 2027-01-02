import type { ReactNode, RefObject } from "react";
import { useRef } from "react";
import { Popover, PopoverContent } from "../../shadcn/popover.js";
import { pressOnButton } from "../popover-icon-button/press-on-button.js";
import { PopoverCardHead } from "../popover-panel/popover-panel.js";

const CARD =
  "ui-popover-card flex min-h-0 w-popover-extra-wide flex-col gap-block-gap overflow-x-hidden overflow-y-auto overscroll-contain p-card-inset-snug text-caption focus-visible:outline-none";

export function PopoverCard({
  title,
  actions,
  anchor,
  anchorToggles = false,
  open,
  onOpenChange,
  children,
}: {
  title: string;
  actions?: ReactNode | undefined;
  anchor: RefObject<HTMLElement | null>;
  anchorToggles?: boolean | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}): React.JSX.Element {
  const card = useRef<HTMLDivElement>(null);

  return (
    <Popover
      open={open}
      onOpenChange={(next, details) => {
        if (anchorToggles && !next && pressOnButton(details, anchor.current)) return;
        onOpenChange(next);
      }}
    >
      <PopoverContent
        anchor={anchor}
        side="top"
        aria-label={title}
        initialFocus={card}
        finalFocus={anchor}
      >
        <div ref={card} tabIndex={-1} className={CARD}>
          <PopoverCardHead title={title} replayUnmasked actions={actions} />
          {children}
        </div>
      </PopoverContent>
    </Popover>
  );
}
