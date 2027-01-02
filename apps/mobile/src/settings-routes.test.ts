import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { SETTINGS_ROUTE, SETTINGS_SCREEN } from "./settings-routes.js";

const LAYOUT_FILE = "_layout.tsx";
const SETTINGS_FOLDER = fileURLToPath(new URL("./app/(app)/settings", import.meta.url));

it("declares each file of the settings stack once", () => {
  const files = readdirSync(SETTINGS_FOLDER)
    .filter((file) => file !== LAYOUT_FILE)
    .map((file) => file.replace(/\.tsx$/, ""));

  expect(
    Object.values(SETTINGS_SCREEN)
      .map(({ name }) => name)
      .toSorted(),
  ).toEqual(files.toSorted());
});

it("opens a page at its screen's name, and the main page at the stack's root", () => {
  expect(SETTINGS_ROUTE.MAIN).toBe("/settings");
  expect(SETTINGS_ROUTE.PLANS_AND_KEYS).toBe("/settings/plans-and-keys");
  expect(SETTINGS_ROUTE.GITHUB_TOKEN).toBe("/github-token");
});
