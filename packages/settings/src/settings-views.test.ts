import { describe, expect, it } from "vitest";
import {
  foundDeviceSettingsGroups,
  SETTINGS_VIEW,
  type SettingsView,
  settingsSubNamed,
  settingsViewNamed,
} from "./settings-views.js";

const DRAWN: ReadonlySet<SettingsView> = new Set([
  SETTINGS_VIEW.WORKSPACE,
  SETTINGS_VIEW.MEMORY,
  SETTINGS_VIEW.ACCOUNT,
  SETTINGS_VIEW.AGENTS,
  SETTINGS_VIEW.THIS_MAC,
  SETTINGS_VIEW.ABOUT,
  SETTINGS_VIEW.EXPERIMENTAL,
]);

const WORDS: Partial<Record<SettingsView, readonly string[]>> = {
  [SETTINGS_VIEW.WORKSPACE]: ["Workspace", "Members"],
  [SETTINGS_VIEW.MEMORY]: ["Memory"],
  [SETTINGS_VIEW.ACCOUNT]: ["Account", "Share usage data"],
  [SETTINGS_VIEW.AGENTS]: ["Agents"],
  [SETTINGS_VIEW.THIS_MAC]: ["Notifications"],
  [SETTINGS_VIEW.ABOUT]: ["About", "Send feedback"],
  [SETTINGS_VIEW.EXPERIMENTAL]: ["Experimental"],
};

function found(query: readonly string[]) {
  return foundDeviceSettingsGroups({
    stands: (view) => DRAWN.has(view),
    words: (view) => WORDS[view] ?? [],
    tokens: query,
    workspaceName: "Relay",
  }).map(({ heading, pages }) => ({ heading, pages }));
}

describe("foundDeviceSettingsGroups", () => {
  it("heads the workspace's pages with its name and the device's as App, in the panel's order", () => {
    expect(found([])).toEqual([
      {
        heading: "Relay",
        pages: [SETTINGS_VIEW.WORKSPACE, SETTINGS_VIEW.AGENTS, SETTINGS_VIEW.MEMORY],
      },
      { heading: "Personal", pages: [SETTINGS_VIEW.ACCOUNT] },
      { heading: "App", pages: [SETTINGS_VIEW.ABOUT, SETTINGS_VIEW.THIS_MAC] },
      { heading: undefined, pages: [SETTINGS_VIEW.EXPERIMENTAL] },
    ]);
  });

  it("keeps only the pages a search's words find, by their words or their group's heading", () => {
    expect(found(["feedback"])).toEqual([{ heading: "App", pages: [SETTINGS_VIEW.ABOUT] }]);
    expect(found(["relay"])).toEqual([
      {
        heading: "Relay",
        pages: [SETTINGS_VIEW.WORKSPACE, SETTINGS_VIEW.AGENTS, SETTINGS_VIEW.MEMORY],
      },
    ]);
  });
});

describe("settingsSubNamed", () => {
  it("opens a repository's page under Cloud environment and nowhere else", () => {
    expect(settingsSubNamed(SETTINGS_VIEW.ENVIRONMENT, "acme/relay")).toBe("acme/relay");
    expect(settingsSubNamed(SETTINGS_VIEW.ENVIRONMENT, "github")).toBeUndefined();
    expect(settingsSubNamed(SETTINGS_VIEW.WORKSPACE, "acme/relay")).toBeUndefined();
    expect(settingsSubNamed(SETTINGS_VIEW.WORKSPACE, "github")).toBe("github");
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
