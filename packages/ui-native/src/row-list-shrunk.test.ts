import { RecyclerView } from "@shopify/flash-list/dist/recyclerview/RecyclerView.js";
import { ViewHolder } from "@shopify/flash-list/dist/recyclerview/ViewHolder.js";
import { act, createElement } from "react";
import type { HostInstance } from "react-native";
import { create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

type Row = { readonly id: string };

const WINDOW = { width: 400, height: 800 };

const ROWS = Array.from({ length: 30 }, (_, index): Row => ({ id: `row-${index}` }));

const MEASURED_VIEW: Pick<HostInstance, "measureLayout"> = {
  measureLayout: (_, measured) => measured(0, 0, WINDOW.width, WINDOW.height),
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", () => 0);
  vi.stubGlobal("cancelAnimationFrame", () => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function listOf(data: readonly Row[]) {
  return createElement(RecyclerView<Row>, {
    data,
    keyExtractor: (row) => row.id,
    renderItem: () => null,
  });
}

it("ignores a layout event for a row the list no longer holds", async () => {
  let list: ReactTestRenderer | undefined;

  await act(async () => {
    list = create(listOf(ROWS), { createNodeMock: () => MEASURED_VIEW });
  });

  const drawn = list?.root.findAllByType(ViewHolder) ?? [];
  const last = drawn.reduce((a, b) => (b.props.index > a.props.index ? b : a));
  const { index } = last.props;
  const { onLayout } = last.find(({ props }) => props.onLayout !== undefined).props;
  expect(index).toBeGreaterThan(0);

  await act(async () => list?.update(listOf(ROWS.slice(0, index))));

  const late = { nativeEvent: { layout: { ...WINDOW, x: 0, y: 0 } } };
  expect(() => act(() => onLayout(late))).not.toThrow();
});
