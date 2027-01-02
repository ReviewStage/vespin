import { act, createElement, createRef, useImperativeHandle } from "react";
import { create } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useOpenSwipe } from "./open-swipe.js";

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function touchAt(pageX: number, pageY: number) {
  return { nativeEvent: { pageX, pageY } };
}

function heldSwipe() {
  const held = createRef<ReturnType<typeof useOpenSwipe>>();

  function List() {
    const swipe = useOpenSwipe();
    useImperativeHandle(held, () => swipe);

    return null;
  }

  act(() => {
    create(createElement(List));
  });

  if (held.current === null) throw new Error("The list never drew");

  return held.current;
}

it("closes the open row on a tap anywhere but its own buttons", () => {
  const { open, taps } = heldSwipe();
  const close = vi.fn();
  const button = touchAt(300, 500);

  open.current = {
    close,
    standsOpen: () => true,
    ownsTouch: (touch) => touch === button.nativeEvent,
  };

  taps.onTouchStart(button);
  taps.onTouchEnd(touchAt(300, 500));
  expect(close).not.toHaveBeenCalled();

  taps.onTouchStart(touchAt(100, 200));
  taps.onTouchEnd(touchAt(102, 203));
  expect(close).toHaveBeenCalledOnce();
  expect(open.current).toBeUndefined();
});

it("leaves the row open at the end of the drag that opened it", () => {
  const { open, taps } = heldSwipe();
  const close = vi.fn();
  let opened = false;
  open.current = { close, standsOpen: () => opened, ownsTouch: () => false };

  taps.onTouchStart(touchAt(300, 500));
  opened = true;
  taps.onTouchEnd(touchAt(150, 500));
  expect(close).not.toHaveBeenCalled();
});

it("leaves a drag across the list to the list", () => {
  const { open, taps } = heldSwipe();
  const close = vi.fn();
  open.current = { close, standsOpen: () => true, ownsTouch: () => false };

  taps.onTouchStart(touchAt(300, 500));
  taps.onTouchEnd(touchAt(300, 300));
  expect(close).not.toHaveBeenCalled();
});
