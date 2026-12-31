import { describe, expect, it } from "vitest";
import {
  type DeviceSettingsRow,
  FEEDBACK_ROW,
  foundDeviceSettingsGroups,
  PLANS_AND_KEYS_ROW,
  SETTINGS_VIEW,
  settingsPlaceNamed,
  settingsSubNamed,
  settingsViewNamed,
  WORKSPACE_KEYS_ROW,
} from "./settings-views.js";

const DRAWN: ReadonlySet<DeviceSettingsRow> = new Set([
  SETTINGS_VIEW.WORKSPACE,
  SETTINGS_VIEW.MEMORY,
  SETTINGS_VIEW.ACCOUNT,
  SETTINGS_VIEW.AGENTS,
  PLANS_AND_KEYS_ROW,
  WORKSPACE_KEYS_ROW,
  SETTINGS_VIEW.THIS_MAC,
  SETTINGS_VIEW.ABOUT,
  FEEDBACK_ROW,
  SETTINGS_VIEW.EXPERIMENTAL,
]);

const WORDS: Partial<Record<DeviceSettingsRow, readonly string[]>> = {
  [SETTINGS_VIEW.WORKSPACE]: ["Workspace", "Members"],
  [SETTINGS_VIEW.MEMORY]: ["Memory"],
  [SETTINGS_VIEW.ACCOUNT]: ["Account", "Share usage data"],
  [SETTINGS_VIEW.AGENTS]: ["Agents"],
  [PLANS_AND_KEYS_ROW]: ["Plans & API keys"],
  [WORKSPACE_KEYS_ROW]: ["Workspace API keys"],
  [SETTINGS_VIEW.THIS_MAC]: ["Notifications"],
  [SETTINGS_VIEW.ABOUT]: ["About", "Version"],
  [FEEDBACK_ROW]: ["Send feedback"],
  [SETTINGS_VIEW.EXPERIMENTAL]: ["Experimental"],
};

function found(query: readonly string[]) {
  return foundDeviceSettingsGroups({
    stands: (view) => DRAWN.has(view),
    words: (view) => WORDS[view] ?? [],
    tokens: query,
    workspaceName: "Relay",
  }).map(({ heading, rows }) => ({ heading, rows }));
}

describe("foundDeviceSettingsGroups", () => {
  it("heads the workspace's pages with its name and the device's as App, in the panel's order", () => {
    expect(found([])).toEqual([
      {
        heading: "Relay",
        rows: [
          SETTINGS_VIEW.WORKSPACE,
          SETTINGS_VIEW.AGENTS,
          PLANS_AND_KEYS_ROW,
          WORKSPACE_KEYS_ROW,
          SETTINGS_VIEW.MEMORY,
        ],
      },
      { heading: "You", rows: [SETTINGS_VIEW.ACCOUNT] },
      { heading: "App", rows: [SETTINGS_VIEW.ABOUT, FEEDBACK_ROW, SETTINGS_VIEW.THIS_MAC] },
      { heading: undefined, rows: [SETTINGS_VIEW.EXPERIMENTAL] },
    ]);
  });

  it("keeps only the rows a search's words find, by their words or their group's heading", () => {
    expect(found(["feedback"])).toEqual([{ heading: "App", rows: [FEEDBACK_ROW] }]);
    expect(found(["keys"])).toEqual([
      { heading: "Relay", rows: [PLANS_AND_KEYS_ROW, WORKSPACE_KEYS_ROW] },
    ]);
    expect(found(["relay"])).toEqual([
      {
        heading: "Relay",
        rows: [
          SETTINGS_VIEW.WORKSPACE,
          SETTINGS_VIEW.AGENTS,
          PLANS_AND_KEYS_ROW,
          WORKSPACE_KEYS_ROW,
          SETTINGS_VIEW.MEMORY,
        ],
      },
    ]);
  });
});

describe("settingsSubNamed", () => {
  it("opens a repository's page under Cloud environment and nowhere else", () => {
    expect(settingsSubNamed(SETTINGS_VIEW.ENVIRONMENT, "acme/relay")).toBe("acme/relay");
    expect(settingsSubNamed(SETTINGS_VIEW.ENVIRONMENT, "github")).toBeUndefined();
    expect(settingsSubNamed(SETTINGS_VIEW.WORKSPACE, "acme/relay")).toBeUndefined();
    expect(settingsSubNamed(SETTINGS_VIEW.CONNECTED_ACCOUNTS, "github")).toBe("github");
  });
});

describe("settingsPlaceNamed", () => {
  it("opens Integrations for the app pages Workspace used to hold", () => {
    for (const sub of ["github", "linear", "sentry", "slack"]) {
      expect(settingsPlaceNamed("workspace", sub)).toEqual({
        page: SETTINGS_VIEW.CONNECTED_ACCOUNTS,
        sub,
      });
    }

    expect(settingsPlaceNamed("workspace", undefined)).toEqual({ page: SETTINGS_VIEW.WORKSPACE });
  });
});

describe("settingsViewNamed", () => {
  it("lands a link to the retired Workspace machines page on Your machines", () => {
    expect(settingsViewNamed("machines")).toBe(SETTINGS_VIEW.HOSTS);
  });

  it("lands a link to the retired Appearance page on Preferences", () => {
    expect(settingsViewNamed("appearance")).toBe(SETTINGS_VIEW.PREFERENCES);
  });
});
