import { expect, it } from "vitest";
import { runningUpdateId, sessionContext } from "./session-context.js";

const UPDATE_ID = "4b1c6f0e-2f0a-4c1e-9d1a-0c2b9e1f7a3d";

const THREE_HOURS_MS = 3 * 60 * 60 * 1000;

it("names the update only while one runs over the bundle the build shipped with", () => {
  const ota = { isEnabled: true, isEmbeddedLaunch: false, updateId: UPDATE_ID };

  expect(runningUpdateId(ota)).toBe(UPDATE_ID);
  expect(runningUpdateId({ ...ota, isEmbeddedLaunch: true })).toBeUndefined();
  expect(runningUpdateId({ ...ota, isEnabled: false })).toBeUndefined();
  expect(runningUpdateId({ ...ota, updateId: null })).toBeUndefined();
});

it("gives the update and the time since launch on a rung, leaving out what is not known", () => {
  expect(sessionContext(UPDATE_ID, THREE_HOURS_MS)).toEqual({
    ota_update_id: UPDATE_ID,
    uptime_seconds: 7200,
  });
  expect(sessionContext(undefined, 0)).toEqual({ uptime_seconds: 0 });
  expect(sessionContext(undefined, undefined)).toEqual({});
});
