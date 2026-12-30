import {
  type StickyHeaderRef,
  StickyHeaders,
} from "@shopify/flash-list/dist/recyclerview/components/StickyHeaders.js";
import { useRecyclerViewManager } from "@shopify/flash-list/dist/recyclerview/hooks/useRecyclerViewManager.js";
import {
  act,
  createElement,
  type RefObject,
  Suspense,
  startTransition,
  useLayoutEffect,
  useState,
} from "react";
import { Animated } from "react-native";
import { create } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

type Row = { readonly id: string };

const WINDOW = { width: 400, height: 800 };

const NEVER = new Promise<never>(() => {});

const HEADS = [0, 10, 20];

const SHOWN = Array.from({ length: 30 }, (_, index): Row => ({ id: `row-${index}` }));

const UNLANDED = SHOWN.slice(0, 5);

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

function Unready(): never {
  throw NEVER;
}

it("keeps the rows on screen when a render that would shorten them never lands", async () => {
  const scrollY = new Animated.Value(0);
  const sticky: RefObject<StickyHeaderRef> = { current: { reportScrollEvent: drawNothing } };
  const lastRowPlaced: boolean[] = [];
  let setRows = (_: readonly Row[]) => {};
  let redraw = () => {};

  function List() {
    const [data, setData] = useState<readonly Row[]>(SHOWN);
    const [, setDrawn] = useState(0);
    const { recyclerViewManager } = useRecyclerViewManager<Row>({ data, renderItem: drawNothing });
    setRows = setData;
    redraw = () => setDrawn((drawn) => drawn + 1);

    useLayoutEffect(() => {
      if (!recyclerViewManager.hasLayout()) {
        recyclerViewManager.updateLayoutParams(WINDOW, 0);
        recyclerViewManager.modifyChildrenLayout([], data.length);
      }

      lastRowPlaced.push(recyclerViewManager.tryGetLayout(data.length - 1) !== undefined);
    });

    return [
      createElement(StickyHeaders<Row>, {
        key: "heads",
        stickyHeaderIndices: HEADS,
        stickyHeaderOffset: 0,
        onChangeStickyIndex: drawNothing,
        data,
        scrollY,
        renderItem: drawNothing,
        stickyHeaderRef: sticky,
        recyclerViewManager,
        extraData: undefined,
        inverted: false,
      }),
      data === UNLANDED ? createElement(Unready, { key: "unready" }) : null,
    ];
  }

  await act(async () => {
    create(createElement(Suspense, { fallback: null }, createElement(List)));
  });

  await act(async () => startTransition(() => setRows(UNLANDED)));
  expect(() => act(() => sticky.current.reportScrollEvent(SCROLLED))).not.toThrow();

  await act(async () => redraw());
  expect(lastRowPlaced).toEqual([true, true]);
});
