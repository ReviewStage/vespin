import { PRODUCT_SURFACE } from "@repo/features/analytics";
import { expect, it } from "vitest";
import { noteScreen, placeShownAt } from "./shown-screen.js";

it("names a touch by the screen it landed on, even once that touch has opened another", () => {
  noteScreen("/tasks", 1_000);
  noteScreen("/tasks/[id]", 2_000);
  noteScreen("/share", 3_000);
  noteScreen("/tasks/+not-found", 4_000);

  expect(placeShownAt(500)).toEqual({});
  expect(placeShownAt(1_990)).toEqual({ screen: "/tasks", surface: PRODUCT_SURFACE.TASKS });
  expect(placeShownAt(2_000)).toEqual({ screen: "/tasks/[id]", surface: PRODUCT_SURFACE.TASK });
  expect(placeShownAt(3_500)).toEqual({ screen: "/share" });
  expect(placeShownAt(4_500)).toEqual({});
});

it.each([
  ["/agents", PRODUCT_SURFACE.HOME],
  ["/agents/[id]/transcript", PRODUCT_SURFACE.AGENT],
  ["/agents/[id]/thread/[root]", PRODUCT_SURFACE.THREAD],
  ["/tasks/pull/[workspace]/[owner]/[name]/[number]/checks", PRODUCT_SURFACE.PULL_REQUEST],
  ["/tasks/pull/[workspace]/[owner]/[name]/[number]/files", PRODUCT_SURFACE.FILES],
  ["/settings/account", PRODUCT_SURFACE.SETTINGS],
  ["/tasks/new-agent", undefined],
])("files %s under its surface", (screen, surface) => {
  noteScreen(screen, 10_000);

  expect(placeShownAt(10_000)).toEqual({ screen, ...(surface && { surface }) });
});
