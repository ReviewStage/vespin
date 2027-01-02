import { PRODUCT_OPEN_ORDER, PRODUCT_SURFACE } from "@repo/features/analytics";
import { expect, it } from "vitest";
import { tabVisits } from "./tab-visits.js";

it("tells a tab's first visit from each later one, apart for every tab", () => {
  const visits = tabVisits();

  expect(visits.arrived(PRODUCT_SURFACE.HOME)).toBe(PRODUCT_OPEN_ORDER.FIRST);
  visits.left(PRODUCT_SURFACE.HOME);
  expect(visits.arrived(PRODUCT_SURFACE.TASKS)).toBe(PRODUCT_OPEN_ORDER.FIRST);
  visits.left(PRODUCT_SURFACE.TASKS);
  expect(visits.arrived(PRODUCT_SURFACE.HOME)).toBe(PRODUCT_OPEN_ORDER.LATER);
  visits.left(PRODUCT_SURFACE.HOME);
  expect(visits.arrived(PRODUCT_SURFACE.HOME)).toBe(PRODUCT_OPEN_ORDER.LATER);
});

it("takes focus regained under a popped page or a closed sheet for no visit", () => {
  const visits = tabVisits();
  visits.arrived(PRODUCT_SURFACE.TASKS);

  expect(visits.arrived(PRODUCT_SURFACE.TASKS)).toBeUndefined();
});
