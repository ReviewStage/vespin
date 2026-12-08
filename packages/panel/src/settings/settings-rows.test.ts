import assert from "node:assert/strict";
import { NO_EXPERIMENTS } from "@repo/settings";
import { SETTINGS_VIEW } from "@repo/settings/settings-views";
import { settingsView } from "@repo/settings/testing";
import { test } from "vitest";
import { settingsSearchEntries } from "../settings-search.js";
import { signedInAs } from "../testing/app-state.js";
import { settingsPageShown, settingsRowsInput } from "./settings-rows.js";

const ADA = signedInAs({ id: "user-ada", email: "ada@example.com", name: "Ada" }).account;

const SYNC_ROW_NAMES = [
  "Instant sync",
  "Tasks from this device",
  "Messages from this device",
  "Transcripts from this device",
];

test("Usage stands while billing is not live, and Billing waits on it", () => {
  assert.equal(settingsPageShown(SETTINGS_VIEW.USAGE, [], NO_EXPERIMENTS, false), true);
  assert.equal(settingsPageShown(SETTINGS_VIEW.BILLING, [], NO_EXPERIMENTS, false), false);
});

test("Settings search finds the one Instant sync switch for any signed-in account", () => {
  const rows = settingsRowsInput({ settings: settingsView(), account: ADA, capabilities: [] });
  const found = new Set(rows === undefined ? [] : settingsSearchEntries(rows).map((e) => e.label));

  assert.deepEqual(
    SYNC_ROW_NAMES.filter((name) => found.has(name)),
    ["Instant sync"],
  );
});
