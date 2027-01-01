import type { ProductEventPropertiesFor } from "@repo/features/analytics";
import { picksBetween } from "./row-picks.js";
import { lastTouchBetween, SAME_TOUCH_MS } from "./taps.js";

export function tapControl(at: number): Pick<ProductEventPropertiesFor<"tap:lag">, "control"> {
  const pick = picksBetween(at, performance.now())[0];

  if (pick === undefined || lastTouchBetween(at + SAME_TOUCH_MS, pick.at) !== undefined) return {};

  return { control: pick.from };
}
