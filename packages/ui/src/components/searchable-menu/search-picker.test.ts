// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { SearchPicker } from "../../index.js";

class StandInResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", StandInResizeObserver);
  Element.prototype.scrollIntoView ??= () => undefined;
});

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

test("typing narrows the list, and Enter picks the match and clears the search; a press outside closes it", () => {
  const picked: string[] = [];
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() =>
    root.render(
      createElement(SearchPicker, {
        label: "Add people",
        rows: [
          { id: "ada", label: "Ada Reyes" },
          { id: "grace", label: "Grace Lund" },
        ],
        noMatch: "No match",
        onPick: (id: string) => picked.push(id),
      }),
    ),
  );
  const field = document.querySelector("input");

  if (field === null) throw new Error("the search field was not drawn");
  const options = () => [...document.querySelectorAll('[role="option"]')];
  expect(options()).toHaveLength(0);

  act(() => field.focus());
  expect(options()).toHaveLength(2);
  act(() => {
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  });
  expect(field.getAttribute("aria-expanded")).toBe("false");

  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, "gra");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(options().map((option) => option.textContent)).toEqual(["Grace Lund"]);

  act(() => {
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  expect(picked).toEqual(["grace"]);
  expect(field.value).toBe("");
  act(() => root.unmount());
});
