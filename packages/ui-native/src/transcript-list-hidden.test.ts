import { RecyclerViewManager } from "@shopify/flash-list/dist/recyclerview/RecyclerViewManager.js";
import { describe, expect, it } from "vitest";

type Row = { readonly id: string };

const WINDOW = { width: 400, height: 800 };

const ROW_HEIGHT = 100;

const LAYOUT_PASSES = 20;

function rows(count: number): Row[] {
  return Array.from({ length: count }, (_, index) => ({ id: `row-${index}` }));
}

function listProps(data: readonly Row[]) {
  return {
    data,
    keyExtractor: (row: Row) => row.id,
    renderItem: () => null,
    maintainVisibleContentPosition: { startRenderingFromBottom: true },
  };
}

function laidOutAtEnd(data: readonly Row[]): RecyclerViewManager<Row> {
  const manager = new RecyclerViewManager<Row>(listProps(data));
  manager.updateLayoutParams(WINDOW, 0);

  for (let pass = 0; pass < LAYOUT_PASSES; pass++) {
    const drawn = new Set([...manager.getEngagedIndices(), ...manager.computeVisibleIndices()]);

    const measured = [...drawn].map((index) => ({
      index,
      dimensions: { width: WINDOW.width, height: ROW_HEIGHT },
    }));

    manager.modifyChildrenLayout(measured, data.length);
  }

  manager.isFirstPaintOnUiComplete = true;
  manager.modifyChildrenLayout([], data.length);

  return manager;
}

describe("the transcript's list while its screen is hidden", () => {
  it("draws only rows its data still holds once the data shrinks", () => {
    const manager = laidOutAtEnd(rows(30));
    expect(manager.getEngagedIndices().toArray()).toContain(29);

    manager.dispose();
    const shrunk = rows(10);
    manager.updateProps(listProps(shrunk));
    manager.processDataUpdate();

    const drawn = [...manager.getRenderStack().values()].map(({ index }) => index);
    expect(drawn.every((index) => index < shrunk.length)).toBe(true);
  });
});
