import assert from "node:assert/strict";
import { ACCOUNT_PROVIDER, ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { LISTED_EXPERIMENTS, NO_EXPERIMENTS } from "@repo/settings";
import { SETTINGS_VIEW } from "@repo/settings/settings-views";
import { settingsView } from "@repo/settings/testing";
import { test } from "vitest";
import { settingsSearchEntries } from "../settings-search.js";
import { settingsPageShown, settingsRowsInput } from "./settings-rows.js";

const ADA = {
  status: ACCOUNT_STATUS.SIGNED_IN,
  id: "user-ada",
  email: "ada@example.com",
  name: "Ada",
  provider: ACCOUNT_PROVIDER.GITHUB,
} as const;

const SYNC_SWITCH_NAMES = [
  "Tasks from this device",
  "Messages from this device",
  "Transcripts from this device",
];

test("Usage stands while billing is not live, and Billing waits on it", () => {
  assert.equal(settingsPageShown(SETTINGS_VIEW.USAGE, [], NO_EXPERIMENTS, false), true);
  assert.equal(settingsPageShown(SETTINGS_VIEW.BILLING, [], NO_EXPERIMENTS, false), false);
});

test("Experimental lists every sync switch, and search finds each, for any signed-in account", () => {
  const rows = settingsRowsInput({ settings: settingsView(), account: ADA, capabilities: [] });
  const page = new Set(LISTED_EXPERIMENTS.map((entry) => entry.name));
  const search = new Set(rows === undefined ? [] : settingsSearchEntries(rows).map((e) => e.label));

  assert.deepEqual(
    {
      page: SYNC_SWITCH_NAMES.filter((name) => page.has(name)),
      search: SYNC_SWITCH_NAMES.filter((name) => search.has(name)),
    },
    { page: SYNC_SWITCH_NAMES, search: SYNC_SWITCH_NAMES },
  );
});
