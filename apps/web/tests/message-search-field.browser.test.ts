import "../src/app/app.css";
import { MESSAGE_SEARCH_SORT } from "@repo/features/message-search-query";
import { taskListFollowing } from "@repo/host/task-list-following";
import { SearchFilters } from "@repo/panel/desktop/search-place";
import { PanelHostData } from "@repo/panel/host-data";
import { SHELL_ROOM } from "@repo/panel/shell-room";
import { COLLECTION_FILTERS_LOOK, COLLECTION_STATE, CollectionPage, PAGE_FRAME } from "@repo/ui";
import { QueryClient } from "@tanstack/react-query";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";

Object.assign(document.documentElement.dataset, { uiProfile: "web", uiDensity: "compact" });

function drawnField(width: number): HTMLInputElement {
  const page = document.body.appendChild(document.createElement("div"));
  page.style.width = `${width}px`;
  const root = createRoot(page);

  onTestFinished(() => {
    act(() => root.unmount());
    page.remove();
  });

  act(() =>
    root.render(
      h(
        PanelHostData,
        { client: new QueryClient(), taskList: taskListFollowing().collections },
        h(CollectionPage, {
          frame: PAGE_FRAME.TOOLBAR,
          label: "Search",
          toolbar: null,
          filtersLook: COLLECTION_FILTERS_LOOK.BANDED,
          filters: h(SearchFilters, {
            typed: "",
            sort: MESSAGE_SEARCH_SORT.BEST,
            room: SHELL_ROOM.WIDE,
            tasks: { signedIn: false, workspace: undefined },
            places: [],
            onTyped: () => undefined,
            onSort: () => undefined,
          }),
          state: COLLECTION_STATE.EMPTY,
          loadingLabel: "Results",
        }),
      ),
    ),
  );

  const field = page.querySelector("input");

  if (field === null) throw new Error("The Search page drew no field");

  return field;
}

function placeholderWidth(field: HTMLInputElement): number {
  const words = document.body.appendChild(document.createElement("span"));
  words.style.font = getComputedStyle(field).font;
  words.style.letterSpacing = getComputedStyle(field).letterSpacing;
  words.style.whiteSpace = "pre";
  words.textContent = field.placeholder;
  const { width } = words.getBoundingClientRect();
  words.remove();

  return width;
}

test("the Search page's whole placeholder fits beside its shortcut at desktop width", async () => {
  const field = drawnField(1108);
  await document.fonts.ready;
  field.blur();

  expect(placeholderWidth(field)).toBeGreaterThan(0);
  expect(field.clientWidth).toBeGreaterThanOrEqual(placeholderWidth(field));
});
