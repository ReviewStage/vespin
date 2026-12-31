import "../../src/app/app.css";
import {
  TASK_ROW_CELL,
  TASK_ROW_EDGES,
  TaskRow,
  TaskRowGlyph,
  TaskRows,
} from "@repo/panel/desktop/task-row";
import { LIST_DENSITY, List, ListRow } from "@repo/ui";
import { act, createElement as h, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { onTestFinished, vi } from "vitest";

export const ROW_WIDTH = 360;
export const FOLD = "Agents of Product";
const CELLS = [TASK_ROW_CELL.STATUS, TASK_ROW_CELL.UPDATED];

Object.assign(document.documentElement.dataset, { uiProfile: "web", uiDensity: "compact" });

const ROWS = {
  "a list row": (fold) =>
    h(List, {
      label: "Managers",
      density: LIST_DENSITY.DENSE,
      children: h(ListRow, {
        leading: h("i", { "data-face": "" }, "P"),
        title: "Product",
        meta: h("time", null, "16m"),
        metaPresses: true,
        onPress: () => undefined,
        menu: { thing: "Manager", groups: [[{ label: "Rename", onSelect: () => undefined }]] },
        fold,
      }),
    }),
  "a nested task row": (fold) =>
    h(TaskRows, {
      label: "Tasks",
      cells: CELLS,
      more: false,
      edges: TASK_ROW_EDGES.UNCHOSEN,
      children: h(TaskRow, {
        taskId: "product",
        name: "Product",
        cells: CELLS,
        content: {
          [TASK_ROW_CELL.STATUS]: h(TaskRowGlyph, {
            children: h("i", { "data-face": "" }, "P"),
          }),
          [TASK_ROW_CELL.UPDATED]: h("time", null, "16m"),
        },
        more: false,
        depth: 1,
        fold,
        onOpen: () => undefined,
      }),
    }),
} satisfies Record<string, (fold: Parameters<typeof ListRow>[0]["fold"]) => ReactNode>;

export const FOLDING_ROWS = ["a list row", "a nested task row"] as const;

export function drawnFold(kind: (typeof FOLDING_ROWS)[number]) {
  const onOpenChange = vi.fn();
  const column = document.body.appendChild(document.createElement("div"));
  column.style.width = `${ROW_WIDTH}px`;
  const root = createRoot(column);

  onTestFinished(() => {
    act(() => root.unmount());
    column.remove();
  });
  act(() => root.render(ROWS[kind]({ open: false, onOpenChange, label: FOLD })));

  const find = (selector: string) => {
    const found = column.querySelector<HTMLElement>(selector);

    if (found === null) throw new Error(`Nothing drawn for ${selector}`);

    return found;
  };

  return {
    onOpenChange,
    row: find("li"),
    face: find("[data-face]"),
    time: find("time"),
    fold: find(`[aria-label="${FOLD}"]`),
    chevron: find(`[aria-label="${FOLD}"] svg`),
  };
}

export function shows(element: HTMLElement): boolean {
  return element.checkVisibility({ opacityProperty: true });
}
