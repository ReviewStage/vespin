import assert from "node:assert/strict";
import { expect, test } from "vitest";
import { setupPlaceOf, TIERED_SETTINGS } from "./setting-tiers.js";
import {
  isWorkingStyleLoosening,
  WORKING_STYLE,
  WORKING_STYLE_DEFAULT,
  workingStyleFrom,
} from "./working-style.js";

test("no two settings the tool reaches answer to one key", () => {
  const keys = TIERED_SETTINGS.map((setting) => setting.key);

  assert.deepEqual(
    keys.filter((key, at) => keys.indexOf(key) !== at),
    [],
  );
});

test("a setup card opens the Settings place and workspace it carries, even for a key this build does not know", () => {
  assert.deepEqual(
    setupPlaceOf({
      key: "a-row-from-a-later-release",
      destination: {
        page: "environment",
        anchor: "environment-variables",
        workspaceId: "workspace-b",
      },
    }),
    {
      link: { page: "environment", workspaceId: "workspace-b" },
      anchor: "environment-variables",
    },
  );
});

test("a setup card for an account page leaves the workspace where the member has it", () => {
  assert.deepEqual(
    setupPlaceOf({
      key: "a-row-from-a-later-release",
      destination: { page: "agents", anchor: "always-allowed", workspaceId: "workspace-b" },
    }),
    { link: { page: "agents" }, anchor: "always-allowed" },
  );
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
