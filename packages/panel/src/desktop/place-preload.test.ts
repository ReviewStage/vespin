// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { usePlacePreload } from "./place-preload.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  vi.unstubAllGlobals();
});

function Door({ preload }: { preload: (() => void) | undefined }): null {
  usePlacePreload(preload);

  return null;
}

test("a door offered only after the window went idle still preloads at idle", () => {
  const idle: (() => void)[] = [];
  vi.stubGlobal("requestIdleCallback", (run: () => void) => idle.push(run));
  vi.stubGlobal("cancelIdleCallback", () => undefined);

  const runIdle = () =>
    act(() => {
      for (const run of idle.splice(0)) run();
    });

  const preloads: string[] = [];
  root = createRoot(document.createElement("div"));

  act(() => root?.render(createElement(Door, { preload: undefined })));
  runIdle();
  act(() => root?.render(createElement(Door, { preload: () => preloads.push("automations") })));
  runIdle();

  expect(preloads).toEqual(["automations"]);
});
