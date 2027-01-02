import { expect, it } from "vitest";
import { touchPaints } from "./taps.js";

it("counts one paint for a touch that ends in several entries, in one batch or two", () => {
  const touchEnd = { name: "touchend", startTime: 1_000, duration: 48 };
  const pointerUp = { name: "pointerup", startTime: 1_000, duration: 40 };
  const click = { name: "click", startTime: 1_000.4, duration: 48 };
  const next = { name: "touchend", startTime: 1_200, duration: 24 };

  expect(touchPaints([pointerUp, touchEnd, click, next])).toEqual([touchEnd, next]);
  expect([...touchPaints([pointerUp, touchEnd]), ...touchPaints([click])]).toEqual([touchEnd]);
});
