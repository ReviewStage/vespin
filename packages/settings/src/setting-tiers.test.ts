import assert from "node:assert/strict";
import { test } from "vitest";
import { setupPlaceOf, TIERED_SETTINGS } from "./setting-tiers.js";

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
