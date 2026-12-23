import assert from "node:assert/strict";
import { SETTINGS_VIEW } from "@repo/settings/settings-views";
import { test } from "vitest";
import { settingsPageShown } from "./settings-rows.js";

test("Usage stands while billing is not live, and Billing waits on it", () => {
  assert.equal(settingsPageShown(SETTINGS_VIEW.USAGE, [], false), true);
  assert.equal(settingsPageShown(SETTINGS_VIEW.BILLING, [], false), false);
});
