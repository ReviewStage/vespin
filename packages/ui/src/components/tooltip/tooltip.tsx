import type { ReactNode } from "react";
import { ReplayWords } from "../../session-replay-marks.js";
import { Tooltip, TooltipContent } from "../../shadcn/tooltip.js";

const HINT_COLLISION = { side: "flip", align: "shift", fallbackAxisSide: "none" } as const;

export const TOOLTIP_CHORD =
  "ui-tooltip-chord -my-1 -me-1 h-4 rounded-(--ui-space-4) bg-tooltip-edge px-1 [--ui-shortcut-ink:var(--ui-color-tooltip-chord)]";

interface TooltipBase {
  id: string;
  anchor: HTMLElement;
  leaving?: boolean | undefined;
  ref?: ((element: HTMLElement | null) => void) | undefined;
}

function hintMarks(base: TooltipBase) {
  return {
    id: base.id,
    ref: base.ref,
    "data-leaving": base.leaving === true ? "" : undefined,
    inert: base.leaving === true,
  } as const;
}

export function TooltipPill({
  label,
  shortcut,
  fixedCopy = false,
  instant = false,
  ...base
}: TooltipBase & {
  label: string;
  shortcut?: ReactNode;
  fixedCopy?: boolean | undefined;
  instant?: boolean | undefined;
}): React.JSX.Element {
  return (
    <Tooltip open>
      <TooltipContent
        anchor={base.anchor}
        collisionAvoidance={HINT_COLLISION}
        role="tooltip"
        data-instant={instant ? "" : undefined}
        {...hintMarks(base)}
      >
        <span className="[text-box:trim-both_cap_alphabetic]">
          <ReplayWords masked={!fixedCopy}>{label}</ReplayWords>
        </span>
        {shortcut}
      </TooltipContent>
    </Tooltip>
  );
}
