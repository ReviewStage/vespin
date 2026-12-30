import {
  type StickyHeaderRef,
  StickyHeaders,
} from "@shopify/flash-list/dist/recyclerview/components/StickyHeaders.js";
import { RecyclerView } from "@shopify/flash-list/dist/recyclerview/RecyclerView.js";
import { RecyclerViewManager } from "@shopify/flash-list/dist/recyclerview/RecyclerViewManager.js";
import { act, createElement, Profiler, type RefObject } from "react";
import { Animated } from "react-native";
import { create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

type Row = { readonly id: string };

const WINDOW = { width: 400, height: 800 };

const BAR_HEIGHT = 50;

const HEADS = [0, 10, 20];

const ROWS = Array.from({ length: 30 }, (_, index): Row => ({ id: `row-${index}` }));

const SCROLLED = {
  contentInset: { top: 0, left: 0, bottom: 0, right: 0 },
  contentOffset: { x: 0, y: 0 },
  contentSize: { width: WINDOW.width, height: 3000 },
  layoutMeasurement: WINDOW,
  zoomScale: 1,
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function drawNothing() {
  return null;
}

it("adds no margin above the first row for the bar its heads stick under", () => {
  let list: ReactTestRenderer | undefined;

  act(() => {
    list = create(
      createElement(RecyclerView<Row>, {
        data: ROWS,
        renderItem: drawNothing,
        stickyHeaderIndices: HEADS,
        stickyHeaderConfig: { offset: BAR_HEIGHT },
      }),
    );
  });

  const views = list?.root.findAll(({ props }) => props.style !== undefined) ?? [];
  expect(views).not.toHaveLength(0);
  expect(views.filter(({ props }) => props.style.marginTop)).toHaveLength(0);
});

it("draws a pinned head once while scrolls leave it in place", () => {
  const recyclerViewManager = new RecyclerViewManager<Row>({ data: ROWS, renderItem: drawNothing });
  recyclerViewManager.updateLayoutParams(WINDOW, 0);
  recyclerViewManager.modifyChildrenLayout([], ROWS.length);
  const sticky: RefObject<StickyHeaderRef> = { current: { reportScrollEvent: drawNothing } };
  const onRender = vi.fn();

  act(() => {
    create(
      createElement(
        Profiler,
        { id: "heads", onRender },
        createElement(StickyHeaders<Row>, {
          stickyHeaderIndices: HEADS,
          stickyHeaderOffset: BAR_HEIGHT,
          onChangeStickyIndex: drawNothing,
          data: ROWS,
          scrollY: new Animated.Value(0),
          renderItem: drawNothing,
          stickyHeaderRef: sticky,
          recyclerViewManager,
          extraData: undefined,
          inverted: false,
        }),
      ),
    );
  });

  onRender.mockClear();
  act(() => sticky.current.reportScrollEvent(SCROLLED));
  act(() => sticky.current.reportScrollEvent(SCROLLED));
  expect(onRender).not.toHaveBeenCalled();
});
