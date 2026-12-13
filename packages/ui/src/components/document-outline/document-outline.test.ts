// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { DocumentOutline, type OutlineHeading, outlineLinesOf } from "./document-outline.js";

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
  await act(async () => {
    await new Promise((done) => setTimeout(done, 0));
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

test("Escape closes the card", async () => {
  draw();
  await openByPress();

  expect(minimap().getAttribute("aria-expanded")).toBe("true");

  act(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
  });
  await settle();

  expect(minimap().getAttribute("aria-expanded")).toBe("false");
});

test("arrow keys step through the card's headings", async () => {
  draw();
  await openByPress();
  const [first, second] = rows();
  act(() => first?.focus());

  act(() => {
    first?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
  });

  expect(document.activeElement).toBe(second);
});
