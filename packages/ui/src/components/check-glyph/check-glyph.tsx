import { CHECK_STATE, type CheckState } from "@repo/features/agent-wire";
import type { ReactNode } from "react";
import { CheckIcon, CircleSlashIcon, XIcon } from "../../icons/icons.js";
import { SpinnerRing } from "../spinner/spinner.js";

const CHECK_GLYPHS = {
  [CHECK_STATE.FAILED]: <XIcon />,
  [CHECK_STATE.PENDING]: <SpinnerRing />,
  [CHECK_STATE.PASSED]: <CheckIcon />,
  [CHECK_STATE.SKIPPED]: <CircleSlashIcon />,
} as const satisfies Record<CheckState, ReactNode>;

const CHECK_INK = {
  [CHECK_STATE.FAILED]: "text-destructive",
  [CHECK_STATE.PENDING]: "text-muted-foreground",
  [CHECK_STATE.PASSED]: "text-complete",
  [CHECK_STATE.SKIPPED]: "text-muted-foreground",
} as const satisfies Record<CheckState, string>;

export function CheckGlyph({ state }: { state: CheckState }): React.JSX.Element {
  return (
    <span
      className={`ui-check-glyph inline-grid size-check-glyph flex-none place-items-center [&>svg]:size-check-glyph ${CHECK_INK[state]}`}
      data-check-state={state}
      aria-hidden="true"
    >
      {CHECK_GLYPHS[state]}
    </span>
  );
}
