// @vitest-environment jsdom

import assert from "node:assert/strict";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, test, vi } from "vitest";
import { ErrorBoundary } from "../error-boundary/error-boundary.js";
import { LANDED_FAILURE, LazyBoundary } from "./lazy-boundary.js";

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

function drawCrashing(loaded: () => boolean): () => string {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  const draw = () =>
    act(() =>
      root?.render(
        createElement(
          ErrorBoundary,
          { failure: ROUTE_FAILED },
          createElement(LazyBoundary, {
            fallback: null,
            loaded,
            landedFailure: LANDED_FAILURE.PASSED_UP,
            children: createElement(Crashing),
          }),
        ),
      ),
    );

  draw();

  return () => {
    draw();

    return container.textContent ?? "";
  };
}

test("a place whose code landed passes its failure to the boundary above", () => {
  const drawn = drawCrashing(() => true)();

  assert.ok(drawn.includes(ROUTE_FAILED));
});

test("a place whose code had not landed when it failed keeps its reload, even once the code lands", () => {
  let landed = false;
  const redraw = drawCrashing(() => landed);
  landed = true;

  const drawn = redraw();

  assert.ok(!drawn.includes(ROUTE_FAILED));
  assert.match(drawn, /Something went wrong/);
});
