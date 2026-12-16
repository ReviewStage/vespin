import assert from "node:assert/strict";
import { expect, test } from "vitest";
import { describedSettings, snapshotAccountPreferences } from "./schema-access.js";
import { settingsView } from "./testing.js";
import { tipsSeenFrom, tipsSeenWith } from "./tips.js";

test("nothing a setting says about itself names a credential or its shape", () => {
  const forbidden = [/sk-/i, /_API_KEY/, /secret/i, /token/i, /password/i];

  for (const entry of describedSettings(settingsView())) {
    const lines = [entry.label, entry.detail ?? "", entry.value];

    for (const line of lines) {
      for (const pattern of forbidden) {
        assert.ok(!pattern.test(line), `${entry.id} says "${line}"`);
      }
    }
  }
});

test("a tip dismissed on one device stays dismissed after another device's settings merge in", () => {
  const thisDevice = { tipsSeen: tipsSeenWith(undefined, "tip-on-this-device") };
  const otherDevice = { tipsSeen: tipsSeenWith(undefined, "tip-on-other-device") };

  const merged = snapshotAccountPreferences(otherDevice, true, thisDevice);

  expect(tipsSeenFrom(merged.tipsSeen)).toEqual(["tip-on-other-device", "tip-on-this-device"]);
});
