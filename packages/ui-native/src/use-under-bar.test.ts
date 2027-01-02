import { act, createElement } from "react";
import { create } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RowListScrollContext } from "./row-open.js";
import { useUnderBar } from "./use-under-bar.js";

const HEAD_HEIGHT = 120;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function laidOut(height: number) {
  return { nativeEvent: { layout: { height } } };
}

it("moves the title as the head changes height, with no scroll after it", () => {
  const onUnderBar = vi.fn();
  let layOut = (_: ReturnType<typeof laidOut>) => {};

  const scroll = {
    watch: (heard: (scrolled: number) => void) => {
      heard(HEAD_HEIGHT);

      return () => {};
    },
  };

  function Head() {
    layOut = useUnderBar(onUnderBar);

    return null;
  }

  act(() => {
    create(createElement(RowListScrollContext, { value: scroll }, createElement(Head)));
  });

  expect(onUnderBar).not.toHaveBeenCalled();

  layOut(laidOut(HEAD_HEIGHT));
  expect(onUnderBar).toHaveBeenLastCalledWith(true);

  layOut(laidOut(2 * HEAD_HEIGHT));
  expect(onUnderBar).toHaveBeenLastCalledWith(false);
});
