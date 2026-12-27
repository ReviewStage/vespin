import "../src/app/app.css";
import {
  IconButton,
  LIST_DENSITY,
  LIST_ROW_ACTIONS,
  List,
  ListRow,
  type ListRowShortcut,
  PlusIcon,
} from "@repo/ui";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test, vi } from "vitest";
import { userEvent } from "vitest/browser";

const ROW_WIDTH = 240;
const STEP = 8;

Object.assign(document.documentElement.dataset, { uiProfile: "web", uiDensity: "compact" });

const CHORD: ListRowShortcut = { chord: "Ctrl Shift H", keys: "Control+Shift+H" };

test.each([
  ["its acts", undefined],
  ["its acts and its key", CHORD],
])(
  "a row whose metadata presses opens from anywhere between its title and its act while it draws %s",
  async (_drawn, shortcut) => {
    const onPress = vi.fn();
    const onAct = vi.fn();
    const column = document.body.appendChild(document.createElement("div"));
    column.style.width = `${ROW_WIDTH}px`;
    const root = createRoot(column);

    onTestFinished(() => {
      act(() => root.unmount());
      column.remove();
    });
    act(() =>
      root.render(
        h(List, {
          label: "Managers",
          density: LIST_DENSITY.DENSE,
          children: h(ListRow, {
            title: "Master",
            meta: "now",
            metaPresses: true,
            shortcut,
            onPress,
            menu: {
              thing: "Manager",
              groups: [[{ label: "Rename", onSelect: () => undefined }]],
            },
            actionsAt: LIST_ROW_ACTIONS.HOVER,
            actions: h(IconButton, { icon: h(PlusIcon), label: "New agent", onClick: onAct }),
          }),
        }),
      ),
    );

    const row = column.querySelector("li");
    const title = column.querySelector(".ui-list-row-title");
    const plus = column.querySelector("[aria-label='New agent']");

    if (row === null || title === null || plus === null) throw new Error("The row is not drawn");

    await userEvent.hover(row);
    await Promise.all(row.getAnimations({ subtree: true }).map((slide) => slide.finished));

    const box = row.getBoundingClientRect();
    const from = title.getBoundingClientRect().left - box.left;
    const to = plus.getBoundingClientRect().left - box.left;

    const spots = Array.from(
      { length: Math.ceil((to - from) / STEP) },
      (_, at) => from + at * STEP,
    );

    for (const x of spots) {
      await userEvent.click(row, { position: { x, y: box.height / 2 } });
    }

    expect(onPress).toHaveBeenCalledTimes(spots.length);
    expect(onAct).not.toHaveBeenCalled();

    await userEvent.click(plus);
    expect(onAct).toHaveBeenCalledOnce();
    expect(onPress).toHaveBeenCalledTimes(spots.length);
  },
);
