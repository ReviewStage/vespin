// @vitest-environment jsdom

import { act, createElement, useState } from "react";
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

function Outline({
  headings = HEADINGS,
  first = "schema",
}: {
  headings?: readonly OutlineHeading[];
  first?: string;
}): React.JSX.Element {
  const [current, setCurrent] = useState<string | undefined>(first);

  return createElement(DocumentOutline, {
    headings,
    current,
    label: "Sections",
    onJump: setCurrent,
  });
}

function draw(props: Parameters<typeof Outline>[0] = {}): HTMLElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(createElement(Outline, props)));

  return container;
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
  const container = draw();

  expect(rows(container)).toEqual(["Goal", "Approach", "  *Schema", "Testing"]);

  press(container, "Testing");

  expect(rows(container)).toEqual(["Goal", "Approach", "*Testing", "  Fixtures"]);
});

test("reopens a section folded by hand once the reader comes back to it", () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);

  const read = (current: string) =>
    act(() =>
      root.render(
        createElement(DocumentOutline, {
          headings: HEADINGS,
          current,
          label: "Sections",
          onJump: () => undefined,
        }),
      ),
    );

  read("schema");
  act(() =>
    container.querySelector<HTMLElement>('[aria-label="Hide the parts of Approach"]')?.click(),
  );
  expect(rows(container)).toEqual(["Goal", "Approach", "Testing"]);
  read("testing");
  read("schema");

  expect(rows(container)).toEqual(["Goal", "Approach", "  *Schema", "Testing"]);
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
  {
    name: "a level below 1 stands at the top",
    headings: [
      { key: "goal", words: "Goal", level: 2 },
      { key: "loose", words: "Loose", level: 0 },
    ],
    current: "loose",
    drawn: ["Goal", "*Loose"],
  },
])("nests by heading level: $name", ({ headings, current, drawn }) => {
  expect(rows(draw({ headings, first: current }))).toEqual(drawn);
});

test("reopens a nested part folded by hand once the reader comes back to it", () => {
  const headings: readonly OutlineHeading[] = [
    { key: "approach", words: "Approach", level: 2 },
    { key: "schema", words: "Schema", level: 3 },
    { key: "columns", words: "Columns", level: 4 },
    { key: "email", words: "Email", level: 3 },
  ];

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);

  const read = (current: string) =>
    act(() =>
      root.render(
        createElement(DocumentOutline, {
          headings,
          current,
          label: "Sections",
          onJump: () => undefined,
        }),
      ),
    );

  read("columns");
  act(() =>
    container.querySelector<HTMLElement>('[aria-label="Hide the parts of Schema"]')?.click(),
  );
  read("email");
  read("columns");

  expect(rows(container)).toEqual(["Approach", "  Schema", "    *Columns", "  Email"]);
});
