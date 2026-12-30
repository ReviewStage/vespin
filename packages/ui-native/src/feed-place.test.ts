import type { FlashListRef } from "@shopify/flash-list";
import { PlatformConfig } from "@shopify/flash-list/dist/native/config/PlatformHelper.js";
import { useRecyclerViewController } from "@shopify/flash-list/dist/recyclerview/hooks/useRecyclerViewController.js";
import { RecyclerViewManager } from "@shopify/flash-list/dist/recyclerview/RecyclerViewManager.js";
import { act, createElement, createRef } from "react";
import { ScrollView } from "react-native";
import { create } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FEED_ROW, feedPlaceHeld } from "./feed-card-model.js";

const WINDOW = { width: 400, height: 800 };

const BAR = 116;

const SCROLLED = 40;

const HEAD = { TALL: 100, SHORT: 60 };

const CARD_HEIGHT = 600;

const ROWS = [
  { key: "needs", kind: FEED_ROW.HEAD },
  { key: "first", kind: FEED_ROW.ENTRY },
  { key: "second", kind: FEED_ROW.ENTRY },
];

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  PlatformConfig.supportsOffsetCorrection = true;
});

afterEach(() => {
  vi.unstubAllGlobals();
  PlatformConfig.supportsOffsetCorrection = false;
});

function rowSizes(head: number) {
  return ROWS.map(({ kind }, index) => ({
    index,
    dimensions: { width: WINDOW.width, height: kind === FEED_ROW.HEAD ? head : CARD_HEIGHT },
  }));
}

it("keeps the first card in place when a section head under the bar gets shorter", () => {
  const scrollBy = vi.fn();
  let correct = () => {};

  const manager = new RecyclerViewManager({
    data: ROWS,
    renderItem: () => null,
    keyExtractor: ({ key }) => key,
    ...feedPlaceHeld(true, BAR),
  });

  manager.updateLayoutParams(WINDOW, 0);
  manager.modifyChildrenLayout(rowSizes(HEAD.TALL), ROWS.length);
  manager.updateScrollOffset(SCROLLED);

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

  manager.modifyChildrenLayout(rowSizes(HEAD.SHORT), ROWS.length);
  act(() => correct());
  expect(scrollBy).toHaveBeenCalledExactlyOnceWith(HEAD.SHORT - HEAD.TALL);
});
