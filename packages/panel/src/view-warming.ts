import { ACT_KIND } from "@repo/host/acts";
import type { WarmView } from "@repo/host/warm-view";
import { tellAct } from "./act.js";

export interface PressIntent {
  readonly onPointerEnter?: (() => void) | undefined;
  readonly onPointerLeave?: (() => void) | undefined;
  readonly onFocus?: (() => void) | undefined;
  readonly onBlur?: (() => void) | undefined;
}

const pointedAway = (): void => tellAct(ACT_KIND.VIEW_WARM, {});

export function warmedOnIntent(view: WarmView): PressIntent {
  const pointed = (): void => tellAct(ACT_KIND.VIEW_WARM, { view });

  return {
    onPointerEnter: pointed,
    onPointerLeave: pointedAway,
    onFocus: pointed,
    onBlur: pointedAway,
  };
}
