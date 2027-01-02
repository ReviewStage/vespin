import assert from "node:assert/strict";
import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { SETTINGS_VIEW } from "@repo/settings/settings-views";
import { settingsView } from "@repo/settings/testing";
import { expect, test } from "vitest";
import { settingsSearchEntries } from "../settings-search.js";
import { settingsPageShown, settingsRowsInput, shownSettingsView } from "./settings-rows.js";

test("Settings lists Usage and no Billing, and a link to Billing lands on Account", () => {
  assert.equal(settingsPageShown(SETTINGS_VIEW.USAGE, []), true);
  assert.equal(settingsPageShown(SETTINGS_VIEW.BILLING, []), false);
  assert.equal(shownSettingsView(SETTINGS_VIEW.BILLING, []), SETTINGS_VIEW.ACCOUNT);
});

test("search finds an early access feature by the name PostHog lists it under", () => {
  const rows = settingsRowsInput({
    settings: settingsView(),
    account: {
      status: ACCOUNT_STATUS.SIGNED_IN,
      email: "dev@example.com",
      provider: "github",
    },
    capabilities: [],
    features: [
      {
        name: "Inbox views",
        description: "Add the Mail view.",
        stage: "beta",
        documentationUrl: null,
        payload: null,
        flagKey: FEATURE_FLAG.INBOX_VIEWS,
      },
    ],
  });

  assert(rows);
  expect(settingsSearchEntries(rows)).toContainEqual(
    expect.objectContaining({
      id: "experiment-inbox-views",
      label: "Inbox views",
      page: SETTINGS_VIEW.EXPERIMENTAL,
    }),
  );
});
