import { act, createElement, Fragment } from "react";
import { Dimensions, type ScaledSize } from "react-native";
import { create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WindowDimensionsProvider, withWindowDimensions } from "./window-dimensions.js";

const PORTRAIT: ScaledSize = { width: 400, height: 800, scale: 3, fontScale: 1 };

const LANDSCAPE: ScaledSize = { width: 800, height: 400, scale: 3, fontScale: 1.5 };

const Cell = withWindowDimensions<{ readonly id: string }>(
  ({ id, window }) => `${id} ${window.width} ${window.fontScale}`,
);

const CELLS = createElement(
  Fragment,
  null,
  createElement(Cell, { id: "a" }),
  createElement(Cell, { id: "b" }),
  createElement(Cell, { id: "c" }),
);

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  Dimensions.set({ window: PORTRAIT });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([
  ["shares one window subscription under a provider", true, 1],
  ["follows the window itself outside a provider", false, 3],
])("%s", (_name, provided, subscriptions) => {
  const followed = vi.spyOn(Dimensions, "addEventListener");
  let drawn: ReactTestRenderer | undefined;

  act(() => {
    drawn = create(provided ? createElement(WindowDimensionsProvider, null, CELLS) : CELLS);
  });

  expect(followed).toHaveBeenCalledTimes(subscriptions);
  expect(drawn?.toJSON()).toEqual(["a 400 1", "b 400 1", "c 400 1"]);

  act(() => Dimensions.set({ window: LANDSCAPE }));
  expect(drawn?.toJSON()).toEqual(["a 800 1.5", "b 800 1.5", "c 800 1.5"]);

  act(() => drawn?.unmount());
});
