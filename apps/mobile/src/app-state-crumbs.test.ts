import type { AppStateStatus } from "react-native";
import { expect, it } from "vitest";
import { type AppStateCrumb, appStateCrumbs } from "./app-state-crumbs.js";

function keptOver(first: AppStateStatus, moves: readonly AppStateStatus[]): AppStateCrumb[] {
  const crumbs: AppStateCrumb[] = [];
  const heard = appStateCrumbs(first, (crumb) => crumbs.push(crumb));

  for (const state of moves) heard(state);

  return crumbs;
}

it("keeps one breadcrumb for each move to the front, the background, or between", () => {
  expect(keptOver("active", ["inactive", "background", "active"])).toEqual([
    { category: "app.lifecycle", level: "info", message: "inactive" },
    { category: "app.lifecycle", level: "info", message: "background" },
    { category: "app.lifecycle", level: "info", message: "active" },
  ]);
});

it("keeps nothing for a state it already stands in, or one it does not name", () => {
  expect(keptOver("active", ["active", "unknown", "extension", "active"])).toEqual([]);
  expect(
    keptOver("background", ["background", "active", "active", "unknown", "active"]),
  ).toMatchObject([{ message: "active" }]);
});
