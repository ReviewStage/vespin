// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, expect, test } from "vitest";
import { SHARE_SOURCE_KIND, SharePicker, type ShareSource } from "./share-picker.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const roots: Root[] = [];

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => {
    for (const root of roots.splice(0)) root.unmount();
  });
  document.body.replaceChildren();
});

const SOURCES: readonly ShareSource[] = [
  { id: "w1", kind: SHARE_SOURCE_KIND.WINDOW, name: "Safari", thumbnail: undefined },
  { id: "w2", kind: SHARE_SOURCE_KIND.WINDOW, name: "Simulator", thumbnail: undefined },
  { id: "w3", kind: SHARE_SOURCE_KIND.WINDOW, name: "Terminal", thumbnail: undefined },
  { id: "w4", kind: SHARE_SOURCE_KIND.WINDOW, name: "Notes", thumbnail: undefined },
  { id: "d1", kind: SHARE_SOURCE_KIND.DISPLAY, name: "Built-in Display", thumbnail: undefined },
];

interface Heard {
  shared: string[];
  cancels: number;
}

interface OpenPicker {
  readonly heard: Heard;
  readonly found: (next: readonly ShareSource[]) => void;
}

function picker(sources: readonly ShareSource[] | undefined): OpenPicker {
  const heard: Heard = { shared: [], cancels: 0 };
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  const draw = (shown: readonly ShareSource[] | undefined) =>
    act(() =>
      root.render(
        createElement(SharePicker, {
          open: true,
          agentName: "Call card",
          sources: shown,
          onShare: (source) => heard.shared.push(source.name),
          onCancel: () => {
            heard.cancels += 1;
          },
        }),
      ),
    );

  draw(sources);

  return { heard, found: draw };
}

function key(name: string): void {
  act(() => {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent("keydown", { key: name, bubbles: true }),
    );
  });
}

function tiles(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[role="option"]')];
}

function tile(name: string): HTMLElement {
  return tiles().find((each) => each.textContent === name) ?? expect.fail(`no ${name} tile`);
}

function chosen(): string | null | undefined {
  return document.querySelector('[role="option"][aria-selected="true"]')?.textContent;
}

function button(name: string): HTMLButtonElement {
  const found = [...document.querySelectorAll("button")].find((each) => each.textContent === name);

  return found ?? expect.fail(`no ${name} button`);
}

test("it opens on the first window, the arrows move the pick across and down the grid, Return shares it, and Escape cancels", () => {
  const { heard } = picker(SOURCES);
  expect(tiles().map((each) => each.textContent)).toEqual([
    "Safari",
    "Simulator",
    "Terminal",
    "Notes",
  ]);
  expect(chosen()).toBe("Safari");
  expect(document.activeElement).toBe(tile("Safari"));
  key("ArrowRight");
  expect(chosen()).toBe("Simulator");
  key("ArrowLeft");
  key("ArrowDown");
  expect(chosen()).toBe("Notes");
  expect(document.activeElement).toBe(tile("Notes"));
  key("Enter");
  expect(heard.shared).toEqual(["Notes"]);
  key("Escape");
  expect(heard.cancels).toBe(1);
});

test("a press picks a tile without sharing it, a double-click shares it, and Share shares the pick", () => {
  const { heard } = picker(SOURCES);
  act(() => tile("Terminal").click());
  expect(chosen()).toBe("Terminal");
  expect(heard.shared).toEqual([]);
  act(() => {
    tile("Simulator").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
  });
  expect(heard.shared).toEqual(["Simulator"]);
  act(() => button("Share").click());
  expect(heard.shared).toEqual(["Simulator", "Terminal"]);
});

test("Displays lists the displays alone, and with nothing to pick Share cannot be pressed", () => {
  picker(SOURCES);
  act(() => button("Displays").click());
  expect(tiles().map((each) => each.textContent)).toEqual(["Built-in Display"]);
  expect(chosen()).toBe("Built-in Display");

  act(() => {
    for (const root of roots.splice(0)) root.unmount();
  });
  const { heard } = picker([]);
  expect(document.body.textContent).toContain("No windows to share");
  expect(tiles()).toEqual([]);
  expect(button("Share").disabled).toBe(true);
  key("Enter");
  expect(heard.shared).toEqual([]);
});

test("opened while it is still finding windows, it moves onto the first one once they come", () => {
  const { heard, found } = picker(undefined);
  expect(tiles()).toEqual([]);
  found(SOURCES);
  expect(document.activeElement).toBe(tile("Safari"));
  key("Enter");
  expect(heard.shared).toEqual(["Safari"]);
});
