// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import {
  DocumentOutline,
  minimapLinesOf,
  type OutlineHeading,
  type OutlineMark,
  outlineLinesOf,
  outlineMarkGroupsOf,
} from "./document-outline.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const HEADINGS: readonly OutlineHeading[] = [
  { key: "goal", words: "Goal", level: 2 },
  { key: "approach", words: "Approach", level: 2 },
  { key: "schema", words: "Schema", level: 3 },
  { key: "columns", words: "Columns", level: 4 },
  { key: "testing", words: "Testing", level: 2 },
];

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

interface Drawn {
  readonly jumps: string[];
  readonly read: (current: string) => void;
}

function draw(headings: readonly OutlineHeading[] = HEADINGS, first = "schema"): Drawn {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  const jumps: string[] = [];

  const render = (current: string) =>
    root.render(
      createElement(DocumentOutline, {
        headings,
        current,
        label: "Outline",
        onJump: (key: string) => jumps.push(key),
      }),
    );

  act(() => render(first));

  return { jumps, read: (current) => act(() => render(current)) };
}

function minimap(): HTMLButtonElement {
  const found = document.querySelector<HTMLButtonElement>('button[aria-label="Outline"]');

  if (found === null) throw new Error("no minimap");

  return found;
}

function ticks(): readonly string[] {
  return [...minimap().querySelectorAll("span")].map(
    (tick) => `${tick.dataset.depth}${tick.hasAttribute("data-current") ? "*" : ""}`,
  );
}

function rows(): readonly HTMLButtonElement[] {
  return [...document.querySelectorAll<HTMLButtonElement>("nav li button")];
}

function rowWords(): readonly string[] {
  return rows().map(
    (row) =>
      `${row.style.getPropertyValue("--ui-outline-depth")}${row.getAttribute("aria-current") === "location" ? "*" : ""}${row.textContent}`,
  );
}

async function settle(): Promise<void> {
  await act(async () => undefined);
}

function key(target: Element | null, name: string): void {
  act(() => {
    target?.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true }));
  });
}

async function openByPress(): Promise<void> {
  act(() => minimap().click());
  await settle();
}

test("draws one tick per heading, shortening by depth and inking the current one", () => {
  const { read } = draw();

  expect(ticks()).toEqual(["0", "0", "1*", "2", "0"]);

  read("testing");

  expect(ticks()).toEqual(["0", "0", "1", "2", "0*"]);
});

test("draws nothing for a document without headings", () => {
  draw([]);

  expect(document.querySelector('button[aria-label="Outline"]')).toBeNull();
});

test.each([
  {
    name: "an H1 mid-document takes the H2s after it",
    headings: [
      { key: "goal", words: "Goal", level: 2 },
      { key: "part", words: "Part two", level: 1 },
      { key: "approach", words: "Approach", level: 2 },
    ],
    depths: [0, 0, 1],
  },
  {
    name: "a skipped level nests one step under the nearest higher heading",
    headings: [
      { key: "approach", words: "Approach", level: 2 },
      { key: "schema", words: "Schema", level: 4 },
      { key: "testing", words: "Testing", level: 2 },
    ],
    depths: [0, 1, 0],
  },
])("nests by heading level: $name", ({ headings, depths }) => {
  expect(outlineLinesOf(headings).map((line) => line.depth)).toEqual(depths);
});

test("pressing the minimap opens a card of every heading with the current one marked", async () => {
  draw();

  expect(rows()).toEqual([]);

  await openByPress();

  expect(rowWords()).toEqual(["0Goal", "0Approach", "1*Schema", "2Columns", "0Testing"]);
});

test("choosing a heading jumps to it and closes the card", async () => {
  const { jumps } = draw();
  await openByPress();

  act(() =>
    rows()
      .find((row) => row.textContent === "Testing")
      ?.click(),
  );
  await settle();

  expect(jumps).toEqual(["testing"]);
  expect(minimap().getAttribute("aria-expanded")).toBe("false");
});

test("Escape from a focused heading closes the card and hands focus back to the minimap", async () => {
  draw();
  act(() => minimap().focus());
  key(minimap(), "ArrowDown");
  await settle();

  key(document.activeElement, "Escape");
  await settle();

  expect(minimap().getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(minimap());
});

test("an arrow key on the minimap opens the card on the current heading, then steps through it", async () => {
  draw();
  act(() => minimap().focus());

  key(minimap(), "ArrowDown");
  await settle();

  expect(document.activeElement?.textContent).toBe("Schema");

  key(document.activeElement, "ArrowDown");

  expect(document.activeElement?.textContent).toBe("Columns");
});

test("a long outline keeps the minimap short and always keeps the current tick", () => {
  const lines = outlineLinesOf(
    Array.from({ length: 120 }, (_, at) => ({ key: String(at), words: `Part ${at}`, level: 2 })),
  );

  const shown = minimapLinesOf(lines, "117", 40);

  expect(shown).toHaveLength(40);
  expect(shown.map((line) => line.heading.key)).toContain("117");
  expect(minimapLinesOf(lines.slice(0, 12), "3", 40)).toHaveLength(12);
});

const PLACED: readonly OutlineHeading[] = [
  { key: "goal", words: "Goal", level: 2, at: 0.1 },
  { key: "approach", words: "Approach", level: 2, at: 0.5 },
  { key: "testing", words: "Testing", level: 2, at: 0.9 },
];

test("a comment tick stands between the section ticks around its place in the page, and close ones merge", () => {
  const lines = outlineLinesOf(PLACED);

  const groups = outlineMarkGroupsOf(lines, [
    { key: "top", at: 0, count: 1 },
    { key: "between", at: 0.2, count: 1 },
    { key: "on", at: 0.5, count: 2 },
    { key: "beside", at: 0.52, count: 1 },
    { key: "end", at: 0.95, count: 1 },
  ]);

  expect(groups.map(({ keys, count }) => ({ keys, count }))).toEqual([
    { keys: ["top"], count: 1 },
    { keys: ["between"], count: 1 },
    { keys: ["on", "beside"], count: 3 },
    { keys: ["end"], count: 1 },
  ]);

  for (const [at, slot] of [-0.5, 0.25, 1.025, 2.25].entries()) {
    expect(groups[at]?.slot).toBeCloseTo(slot);
  }

  expect(outlineMarkGroupsOf(outlineLinesOf(HEADINGS), [{ key: "on", at: 0.5, count: 1 }])).toEqual(
    [],
  );
});

test("pressing a comment tick opens every thread it merges, and none is drawn without threads", () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  const opened: (readonly string[])[] = [];

  const render = (items: readonly OutlineMark[]) =>
    root.render(
      createElement(DocumentOutline, {
        headings: PLACED,
        current: undefined,
        label: "Outline",
        onJump: () => undefined,
        marks: {
          items,
          label: (count: number) => `Open ${count}`,
          onOpen: (keys: readonly string[]) => opened.push(keys),
        },
      }),
    );

  act(() => render([]));

  expect(document.querySelector('button[aria-label^="Open"]')).toBeNull();

  act(() =>
    render([
      { key: "on", at: 0.5, count: 2 },
      { key: "beside", at: 0.51, count: 1 },
    ]),
  );
  const tick = document.querySelector<HTMLButtonElement>('button[aria-label="Open 3"]');

  act(() => tick?.click());

  expect(opened).toEqual([["on", "beside"]]);
  expect(ticks()).toEqual(["0", "0", "0"]);
});
