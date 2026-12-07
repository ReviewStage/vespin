// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { DocumentOutline, type OutlineHeading } from "./document-outline.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const HEADINGS: readonly OutlineHeading[] = [
  { key: "goal", words: "Goal", level: 2 },
  { key: "approach", words: "Approach", level: 2 },
  { key: "schema", words: "Schema", level: 3 },
  { key: "testing", words: "Testing", level: 2 },
  { key: "fixtures", words: "Fixtures", level: 3 },
];

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

interface Drawn {
  readonly container: HTMLElement;
  readonly read: (current: string) => void;
}

function draw(headings: readonly OutlineHeading[] = HEADINGS, first = "schema"): Drawn {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);

  const render = (current: string) =>
    root.render(
      createElement(DocumentOutline, { headings, current, label: "Sections", onJump: render }),
    );

  act(() => render(first));

  return { container, read: (current) => act(() => render(current)) };
}

function depthOf(row: Element): number {
  let depth = -1;

  for (let at: Element | null = row; at !== null; at = at.parentElement) {
    if (at.tagName === "OL") depth += 1;
  }

  return depth;
}

function rows(container: HTMLElement): readonly string[] {
  return [...container.querySelectorAll("li button:not([aria-expanded])")].map(
    (row) =>
      `${"  ".repeat(depthOf(row))}${row.getAttribute("aria-current") === "location" ? "*" : ""}${row.textContent}`,
  );
}

function press(container: HTMLElement, words: string): void {
  const row = [...container.querySelectorAll("button")].find((each) => each.textContent === words);
  act(() => row?.click());
}

test("opens only the section holding the current heading, following a jump", () => {
  const { container } = draw();

  expect(rows(container)).toEqual(["Goal", "Approach", "  *Schema", "Testing"]);

  press(container, "Testing");

  expect(rows(container)).toEqual(["Goal", "Approach", "*Testing", "  Fixtures"]);
});

test.each([
  {
    name: "an H1 mid-document takes the H2s and H3s after it",
    headings: [
      { key: "goal", words: "Goal", level: 2 },
      { key: "part", words: "Part two", level: 1 },
      { key: "approach", words: "Approach", level: 2 },
      { key: "schema", words: "Schema", level: 3 },
    ],
    current: "schema",
    drawn: ["Goal", "Part two", "  Approach", "    *Schema"],
  },
  {
    name: "H4 and smaller nest one step under the nearest higher heading",
    headings: [
      { key: "approach", words: "Approach", level: 2 },
      { key: "schema", words: "Schema", level: 4 },
      { key: "columns", words: "Columns", level: 5 },
      { key: "testing", words: "Testing", level: 2 },
    ],
    current: "columns",
    drawn: ["Approach", "  Schema", "    *Columns", "Testing"],
  },
])("nests by heading level: $name", ({ headings, current, drawn }) => {
  expect(rows(draw(headings, current).container)).toEqual(drawn);
});

test.each([
  {
    name: "a section",
    headings: HEADINGS,
    first: "schema",
    fold: "Approach",
    away: "testing",
    drawn: ["Goal", "Approach", "  *Schema", "Testing"],
  },
  {
    name: "a nested part",
    headings: [
      { key: "approach", words: "Approach", level: 2 },
      { key: "schema", words: "Schema", level: 3 },
      { key: "columns", words: "Columns", level: 4 },
      { key: "email", words: "Email", level: 3 },
    ],
    first: "columns",
    fold: "Schema",
    away: "email",
    drawn: ["Approach", "  Schema", "    *Columns", "  Email"],
  },
])(
  "reopens $name folded by hand once the reader comes back to it",
  ({ headings, first, fold, away, drawn }) => {
    const { container, read } = draw(headings, first);
    act(() =>
      container.querySelector<HTMLElement>(`[aria-label="Hide the parts of ${fold}"]`)?.click(),
    );
    read(away);
    read(first);

    expect(rows(container)).toEqual(drawn);
  },
);
