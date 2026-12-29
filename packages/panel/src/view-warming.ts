import { ACT_KIND } from "@repo/host/acts";
import type { WarmView } from "@repo/host/warm-view";
import type { PressIntent } from "@repo/ui";
import { tellAct } from "./act.js";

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
