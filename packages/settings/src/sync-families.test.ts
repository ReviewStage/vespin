import { SYNC_FAMILY, SYNC_SWITCHES } from "@repo/features/sync-families";
import { expect, it } from "vitest";
import { EXPERIMENT, flagOn } from "./experiments.js";
import { syncFamiliesOn } from "./sync-families.js";

it("Instant sync is on until a family but messages is chosen off, and other experiments stay off until chosen", () => {
  expect([...syncFamiliesOn({})]).toEqual(SYNC_SWITCHES);
  expect(flagOn({}, SYNC_FAMILY.TASKS.switch)).toBe(true);
  expect(flagOn({}, EXPERIMENT.INBOX_VIEWS)).toBe(false);

  const bothOff = { [SYNC_FAMILY.MESSAGES.switch]: false, [SYNC_FAMILY.TASKS.switch]: false };

  expect(syncFamiliesOn(bothOff).has(SYNC_FAMILY.MESSAGES.switch)).toBe(true);
  expect(syncFamiliesOn(bothOff).has(SYNC_FAMILY.TASKS.switch)).toBe(false);
});
