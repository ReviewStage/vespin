import { describe, expect, it } from "vitest";
import { DEVICE_STANDING } from "./agent-wire.js";
import { DEVICE_SETUP } from "./device-agent-wire.js";
import { hostStanding } from "./machines-settings-words.js";

const NOW = Date.UTC(2026, 11, 6);

describe("a host's standing", () => {
  it("says a setup interrupted, not setting up, once the host went away while preparing", () => {
    const host = {
      id: "device-1",
      name: "Studio",
      setup: DEVICE_SETUP.PREPARING,
      calledIn: true,
      away: true,
    };

    expect(hostStanding(host, NOW)).toBe(DEVICE_STANDING.SETUP_INTERRUPTED);
    expect(hostStanding({ ...host, away: false }, NOW)).toBe(DEVICE_STANDING.SETTING_UP);
  });
});
