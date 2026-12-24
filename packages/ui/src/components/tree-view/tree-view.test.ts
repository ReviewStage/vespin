// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { TreeView, type TreeViewProps } from "./tree-view.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const ITEMS = [
  {
    id: "docs",
    label: "docs",
    children: [
      { id: "docs/save", label: "save.md" },
      { id: "docs/sand", label: "sand.md" },
    ],
  },
  { id: "src", label: "src", children: [{ id: "src/app", label: "app.ts" }] },
  { id: "readme", label: "README.md" },
];

const roots: Root[] = [];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  Element.prototype.scrollIntoView = () => undefined;
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
  vi.useRealTimers();
});

function draw(props: Partial<TreeViewProps> = {}) {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  const render = (next: Partial<TreeViewProps>) =>
    act(() => root.render(createElement(TreeView, { items: ITEMS, ...next })));

  render(props);
  const row = (id: string) => container.querySelector<HTMLElement>(`[data-id="${id}"]`);

  return { row, render };
}

const focused = () =>
  document.activeElement instanceof HTMLElement ? document.activeElement.dataset.id : undefined;

function press(key: string): string | undefined {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  act(() => document.activeElement?.dispatchEvent(event));

  return focused();
}

test("the arrow keys open a branch, step into it, leave it for its parent and close it", () => {
  const { row } = draw();
  act(() => row("docs")?.focus());

  expect(press("ArrowRight")).toBe("docs");
  expect(row("docs")?.getAttribute("aria-expanded")).toBe("true");
  expect(press("ArrowRight")).toBe("docs/save");
  expect(press("ArrowDown")).toBe("docs/sand");
  expect(press("ArrowDown")).toBe("src");
  expect(press("End")).toBe("readme");
  expect(press("Home")).toBe("docs");
  press("ArrowDown");
  expect(press("ArrowLeft")).toBe("docs");
  press("ArrowLeft");
  expect(row("docs")?.getAttribute("aria-expanded")).toBe("false");
  expect(press("ArrowDown")).toBe("src");
});

test("typing a name jumps to the row it starts, one letter again steps on, and a yielded letter still joins a name being typed", () => {
  const { row } = draw({
    defaultExpanded: ["docs"],
    yieldsKey: (event) => event.key === "v",
  });

  act(() => row("docs")?.focus());

  expect(press("s")).toBe("docs/save");
  expect(press("s")).toBe("docs/sand");
  vi.advanceTimersByTime(1_000);
  expect(press("s")).toBe("src");
  vi.advanceTimersByTime(1_000);
  expect(press("v")).toBe("src");
  act(() => row("docs")?.focus());
  press("s");
  press("a");
  expect(press("v")).toBe("docs/save");
});

test("a branch closed around the focused row hands the focus to the branch", () => {
  const { row, render } = draw({ expanded: ["docs"] });
  act(() => row("docs/sand")?.focus());
  render({ expanded: [] });

  expect(focused()).toBe("docs");
});
