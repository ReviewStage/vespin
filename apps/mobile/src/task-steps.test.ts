import { PRODUCT_TASK_AFTER } from "@repo/features/analytics";
import { expect, it } from "vitest";
import { noteTaskStep, stepOfTask } from "./task-steps.js";

it("names a long task by the last step heard in it or just before it, and by none otherwise", () => {
  noteTaskStep(PRODUCT_TASK_AFTER.TAP, 1_000);
  noteTaskStep(PRODUCT_TASK_AFTER.DELIVERY, 2_000);
  noteTaskStep(PRODUCT_TASK_AFTER.KEY, 2_500);

  expect(stepOfTask({ startTime: 1_050, duration: 80 })).toBe(PRODUCT_TASK_AFTER.TAP);
  expect(stepOfTask({ startTime: 1_900, duration: 300 })).toBe(PRODUCT_TASK_AFTER.DELIVERY);
  expect(stepOfTask({ startTime: 2_300, duration: 100 })).toBe(PRODUCT_TASK_AFTER.NONE);
  expect(stepOfTask({ startTime: 2_450, duration: 60 })).toBe(PRODUCT_TASK_AFTER.KEY);
  expect(stepOfTask({ startTime: 2_700, duration: 500 })).toBe(PRODUCT_TASK_AFTER.NONE);
});
