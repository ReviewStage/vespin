import { expect, it } from "vitest";
import { type NavigatorState, standsOnRoute } from "./window-back.js";

function rootOn(...names: readonly string[]): NavigatorState | undefined {
  return names.reduceRight<NavigatorState | undefined>(
    (state, name) => ({ index: 0, routes: [state === undefined ? { name } : { name, state }] }),
    undefined,
  );
}

it("finds the page in front by its route, whichever group or page of it stands", () => {
  const settings = rootOn("__root", "(app)", "settings", "feedback");

  expect(standsOnRoute(settings, "/settings")).toBe(true);
  expect(standsOnRoute(settings, "/settings/feedback")).toBe(true);
  expect(standsOnRoute(rootOn("__root", "(app)", "settings"), "/settings")).toBe(true);

  const newAgent = rootOn("__root", "(app)", "(tabs)", "(tasks)", "tasks/new-agent");

  expect(standsOnRoute(newAgent, "/tasks/new-agent")).toBe(true);
  expect(standsOnRoute(newAgent, "/settings")).toBe(false);
  expect(standsOnRoute(undefined, "/settings")).toBe(false);
});
