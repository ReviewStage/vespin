import assert from "node:assert/strict";
import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { SETTINGS_VIEW } from "@repo/settings/settings-views";
import { settingsView } from "@repo/settings/testing";
import { APP_SETTING_ID } from "@repo/wire/app-settings";
import { expect, test } from "vitest";
import { settingsSearchEntries } from "../settings-search.js";
import { settingsPageShown, settingsRowsInput, shownSettingsView } from "./settings-rows.js";

const WORKSPACE: Workspace = {
  id: "workspace-acme",
  slug: "acme",
  name: "Acme",
  role: WORKSPACE_ROLE.OWNER,
  github: null,
};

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

test("search finds the plan usage choices only where a workspace draws the Usage page", () => {
  const rows = settingsRowsInput({
    settings: settingsView(),
    account: {
      status: ACCOUNT_STATUS.SIGNED_IN,
      email: "dev@example.com",
      provider: "github",
    },
    capabilities: [],
  });

  assert(rows);

  const found = (input: typeof rows) =>
    settingsSearchEntries(input).flatMap(({ id }) =>
      id === APP_SETTING_ID.USAGE_IN_SIDEBAR || id === APP_SETTING_ID.USAGE_DISPLAY_MODE
        ? [id]
        : [],
    );

  expect(found(rows)).toEqual([]);
  expect(found({ ...rows, workspace: WORKSPACE })).toEqual([
    APP_SETTING_ID.USAGE_IN_SIDEBAR,
    APP_SETTING_ID.USAGE_DISPLAY_MODE,
  ]);
});
