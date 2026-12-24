import type { ComponentPropsWithRef } from "react";
import { cn } from "../../cn.js";

const MARK =
  "group/check-mark pointer-events-none size-check-mark shrink-0 fill-none stroke-current stroke-[1.8] [stroke-linecap:round] [stroke-linejoin:round]";

const TICK =
  "opacity-0 [stroke-dasharray:1] [stroke-dashoffset:1] group-data-checked/check-mark:opacity-100 group-data-checked/check-mark:[stroke-dashoffset:0] group-data-checked/check-mark:[transition:stroke-dashoffset_var(--ui-duration-fast)_40ms_var(--ui-motion-pane)]";

const DASH =
  "origin-center scale-x-0 opacity-0 group-data-indeterminate/check-mark:scale-x-100 group-data-indeterminate/check-mark:opacity-100 group-data-indeterminate/check-mark:[transition:scale_var(--ui-duration-pane)_var(--ui-motion-pane)]";

export function CheckMark({
  className,
  ...marked
}: ComponentPropsWithRef<"svg">): React.JSX.Element {
  return (
    <svg className={cn(MARK, className)} viewBox="0 0 16 16" aria-hidden="true" {...marked}>
      <path className={TICK} d="M4 8.5 6.75 11.25 12 5" pathLength={1} />
      <path className={DASH} d="M4.5 8h7" />
    </svg>
  );
}
