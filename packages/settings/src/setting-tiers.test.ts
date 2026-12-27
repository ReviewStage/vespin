import { expect, test } from "vitest";
import { settingActLabel, setupPlaceOf, TIERED_SETTINGS } from "./setting-tiers.js";
import { SETTINGS_SEARCH_ROW } from "./settings-anchors.js";
import {
  isWorkingStyleLoosening,
  WORKING_STYLE,
  WORKING_STYLE_DEFAULT,
  workingStyleFrom,
} from "./working-style.js";

test("no two settings the tool reaches answer to one key", () => {
  const keys = TIERED_SETTINGS.map((setting) => setting.key);

  expect(keys.filter((key, at) => keys.indexOf(key) !== at)).toEqual([]);
});

test("a setup card opens the Settings place and workspace it carries, even for a key this build does not know", () => {
  expect(
    setupPlaceOf({
      key: "a-row-from-a-later-release",
      destination: {
        page: "environment",
        anchor: "environment-variables",
        workspaceId: "workspace-b",
      },
    }),
  ).toStrictEqual({
    link: { page: "environment", workspaceId: "workspace-b" },
    anchor: "environment-variables",
  });
});

test("a setup card for the Agents or Integrations page opens it in the workspace the card carries", () => {
  expect(
    setupPlaceOf({
      key: "a-row-from-a-later-release",
      destination: { page: "agents", anchor: "always-allowed", workspaceId: "workspace-b" },
    }),
  ).toStrictEqual({
    link: { page: "agents", workspaceId: "workspace-b" },
    anchor: "always-allowed",
  });
  expect(
    setupPlaceOf({
      key: "a-row-from-a-later-release",
      destination: { page: "connected-accounts", workspaceId: "workspace-b" },
    }),
  ).toStrictEqual({
    link: { page: "connected-accounts", workspaceId: "workspace-b" },
    anchor: undefined,
  });
});

test("a setup card for an account page leaves the workspace where the member has it", () => {
  expect(
    setupPlaceOf({
      key: "a-row-from-a-later-release",
      destination: { page: "hosts", anchor: "hosts-list", workspaceId: "workspace-b" },
    }),
  ).toStrictEqual({ link: { page: "hosts" }, anchor: "hosts-list" });
});

test("workingStyleFrom falls back to Check with me on unknown values", () => {
  expect(workingStyleFrom(undefined)).toBe(WORKING_STYLE_DEFAULT);
  expect(workingStyleFrom("future-style")).toBe(WORKING_STYLE_DEFAULT);
  expect(workingStyleFrom(WORKING_STYLE.BALANCED)).toBe(WORKING_STYLE.BALANCED);
  expect(workingStyleFrom(WORKING_STYLE.AUTONOMOUS)).toBe(WORKING_STYLE.AUTONOMOUS);
});

test("isWorkingStyleLoosening is true only when moving toward Autonomous", () => {
  expect(isWorkingStyleLoosening(WORKING_STYLE.CHECK_WITH_ME, WORKING_STYLE.BALANCED)).toBe(true);
  expect(isWorkingStyleLoosening(WORKING_STYLE.BALANCED, WORKING_STYLE.AUTONOMOUS)).toBe(true);
  expect(isWorkingStyleLoosening(WORKING_STYLE.CHECK_WITH_ME, WORKING_STYLE.AUTONOMOUS)).toBe(true);
  expect(isWorkingStyleLoosening(WORKING_STYLE.AUTONOMOUS, WORKING_STYLE.BALANCED)).toBe(false);
  expect(isWorkingStyleLoosening(WORKING_STYLE.BALANCED, WORKING_STYLE.CHECK_WITH_ME)).toBe(false);
  expect(isWorkingStyleLoosening(WORKING_STYLE.AUTONOMOUS, WORKING_STYLE.CHECK_WITH_ME)).toBe(
    false,
  );
  expect(isWorkingStyleLoosening(WORKING_STYLE.BALANCED, WORKING_STYLE.BALANCED)).toBe(false);
});

test("settingActLabel names the value a press sets, and nothing for free text", () => {
  expect(settingActLabel(SETTINGS_SEARCH_ROW.MACHINE_COMMANDS, "always")).toBe("Always allow");
  expect(settingActLabel(SETTINGS_SEARCH_ROW.AGENT_FAST, true)).toBe("Turn on");
  expect(settingActLabel(SETTINGS_SEARCH_ROW.AGENT_FAST, false)).toBe("Turn off");
  expect(settingActLabel(SETTINGS_SEARCH_ROW.WORKSPACE_RENAME, "Acme Labs")).toBeUndefined();
  expect(settingActLabel("a-row-from-a-later-release", "on")).toBeUndefined();
});
