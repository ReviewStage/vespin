import type { FlashListRef } from "@shopify/flash-list";
import { PlatformConfig } from "@shopify/flash-list/dist/native/config/PlatformHelper.js";
import { useRecyclerViewController } from "@shopify/flash-list/dist/recyclerview/hooks/useRecyclerViewController.js";
import { RecyclerViewManager } from "@shopify/flash-list/dist/recyclerview/RecyclerViewManager.js";
import { act, createElement, createRef } from "react";
import { ScrollView } from "react-native";
import { create } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { feedPlaceHeld } from "./place-held.js";

const WINDOW = { width: 400, height: 800 };

const ROWS = ["landed", "landed too", "read"] as const;

const READ_HEIGHT = 900;

const LANDED_HEIGHT = { FIRST: 600, NEXT: 700, LAST: 740 };

const INTO_READ = 20;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  PlatformConfig.supportsOffsetCorrection = true;
});

afterEach(() => {
  vi.unstubAllGlobals();
  PlatformConfig.supportsOffsetCorrection = false;
});

function rowSizes(landed: number) {
  return ROWS.map((row, index) => ({
    index,
    dimensions: { width: WINDOW.width, height: row === "read" ? READ_HEIGHT : landed },
  }));
}

it("keeps the row being read in place as rows above it grow twice before a scroll is reported", () => {
  const scrollBy = vi.fn();
  let correct = () => {};

  const manager = new RecyclerViewManager({
    data: ROWS,
    renderItem: () => null,
    keyExtractor: (row) => row,
    ...feedPlaceHeld(true),
  });

  manager.updateLayoutParams(WINDOW, 0);
  manager.modifyChildrenLayout(rowSizes(LANDED_HEIGHT.FIRST), ROWS.length);
  manager.updateScrollOffset(2 * LANDED_HEIGHT.FIRST + INTO_READ);

  function List() {
    const { applyOffsetCorrection } = useRecyclerViewController(
      manager,
      createRef<FlashListRef<(typeof ROWS)[number]>>(),
      { current: ScrollView },
      { current: { scrollBy } },
    );

    correct = applyOffsetCorrection;

    return null;
  }

  act(() => {
    create(createElement(List));
  });

  act(() => correct());
  expect(scrollBy).not.toHaveBeenCalled();

  manager.modifyChildrenLayout(rowSizes(LANDED_HEIGHT.NEXT), ROWS.length);
  act(() => correct());
  expect(scrollBy).toHaveBeenLastCalledWith(2 * (LANDED_HEIGHT.NEXT - LANDED_HEIGHT.FIRST));

  manager.modifyChildrenLayout(rowSizes(LANDED_HEIGHT.LAST), ROWS.length);
  act(() => correct());
  expect(scrollBy).toHaveBeenLastCalledWith(2 * (LANDED_HEIGHT.LAST - LANDED_HEIGHT.NEXT));
});

it("keeps a list's rows mounted as it starts holding its place", () => {
  const before = feedPlaceHeld(false);
  const after = feedPlaceHeld(true);

  expect(before.maintainVisibleContentPosition.disabled).toBe(true);
  expect(after.maintainVisibleContentPosition.disabled).toBe(false);
  expect(before.overrideProps.maintainVisibleContentPosition).toBeDefined();
  expect(after.overrideProps.maintainVisibleContentPosition).toBeDefined();
});

it("anchors natively on FlashList's scroll anchor only while the place is held", () => {
  const nativeAnchor = (holds: boolean) =>
    feedPlaceHeld(holds).overrideProps.maintainVisibleContentPosition.minIndexForVisible;

  expect(nativeAnchor(true)).toBe(0);
  expect(nativeAnchor(false)).toBeGreaterThan(1000);
});
