import { SYNC_FAMILY, SYNC_SWITCHES } from "@repo/features/sync-families";
import { expect, it } from "vitest";
import { EXPERIMENT, experimentSwitchOn } from "./experiments.js";
import { syncFamiliesOn } from "./sync-families.js";

it("Instant sync is on until a family is chosen off, and other experiments stay off until chosen", () => {
  expect([...syncFamiliesOn({})]).toEqual(SYNC_SWITCHES);
  expect(experimentSwitchOn({}, SYNC_FAMILY.TASKS.switch)).toBe(true);
  expect(experimentSwitchOn({}, EXPERIMENT.INBOX_VIEWS)).toBe(false);

  const messagesOff = { [SYNC_FAMILY.MESSAGES.switch]: false };

  expect(syncFamiliesOn(messagesOff).has(SYNC_FAMILY.MESSAGES.switch)).toBe(false);
  expect(experimentSwitchOn(messagesOff, SYNC_FAMILY.TASKS.switch)).toBe(false);
});
