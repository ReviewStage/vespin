import "../src/app/app.css";
import { TasksFilterChips } from "@repo/panel/desktop/tasks-page-options";
import { COLLECTION_STATE, CollectionPage, PAGE_FRAME, Toolbar } from "@repo/ui";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";

Object.assign(document.documentElement.dataset, { uiProfile: "web", uiDensity: "compact" });

test("a filter chip sits as far from the Tasks bar as from the rows below it", () => {
  const page = document.body.appendChild(document.createElement("div"));
  const root = createRoot(page);

  onTestFinished(() => {
    act(() => root.unmount());
    page.remove();
  });

  act(() =>
    root.render(
      h(CollectionPage, {
        frame: PAGE_FRAME.TOOLBAR,
        label: "Tasks",
        toolbar: h(Toolbar, { title: "Tasks" }),
        filters: h(TasksFilterChips, {
          tasks: [],
          filter: { status: ["todo"] },
          onFilter: () => {},
          managers: { grouped: [], named: () => undefined },
        }),
        state: COLLECTION_STATE.READY,
        loadingLabel: "Reading tasks",
        children: h("p", { className: "first-row m-0" }, "Row"),
      }),
    ),
  );

  const box = (selector: string) => {
    const element = page.querySelector(selector);

    if (element === null) throw new Error(`Nothing drawn for ${selector}`);

    return element.getBoundingClientRect();
  };

  const chip = box(".tasks-filter-line > *");
  const above = chip.top - box(".ui-toolbar").bottom;

  expect(above).toBeGreaterThan(0);
  expect(above).toBe(box(".first-row").top - chip.bottom);
});
