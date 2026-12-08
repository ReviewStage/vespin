// @vitest-environment jsdom

import assert from "node:assert/strict";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, test, vi } from "vitest";
import { ErrorBoundary } from "../error-boundary/error-boundary.js";
import { LazyBoundary } from "./lazy-boundary.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const ROUTE_FAILED = "The route could not be shown.";

let root: Root | undefined;

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function Crashing(): never {
  throw new Error("The place failed to draw.");
}

function drawCrashing(landed: boolean): string {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root?.render(
      createElement(
        ErrorBoundary,
        { failure: ROUTE_FAILED },
        createElement(
          LazyBoundary,
          { fallback: null, loaded: () => landed },
          createElement(Crashing),
        ),
      ),
    ),
  );

  return container.textContent ?? "";
}

test("a place whose code landed passes its failure to the boundary above", () => {
  assert.ok(drawCrashing(true).includes(ROUTE_FAILED));
});

test("a place whose code never landed offers to reload where it stands", () => {
  const drawn = drawCrashing(false);

  assert.ok(!drawn.includes(ROUTE_FAILED));
  assert.match(drawn, /Something went wrong/);
});
