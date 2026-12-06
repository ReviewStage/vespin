// @vitest-environment jsdom

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { DocumentOutline, OUTLINE_LEVEL, type OutlineHeading } from "./document-outline.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const HEADINGS: readonly OutlineHeading[] = [
  { key: "goal", words: "Goal", level: OUTLINE_LEVEL.SECTION },
  { key: "approach", words: "Approach", level: OUTLINE_LEVEL.SECTION },
  { key: "schema", words: "Schema", level: OUTLINE_LEVEL.SUB },
  { key: "testing", words: "Testing", level: OUTLINE_LEVEL.SECTION },
  { key: "fixtures", words: "Fixtures", level: OUTLINE_LEVEL.SUB },
];

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function Outline(): React.JSX.Element {
  const [current, setCurrent] = useState<string | undefined>("schema");

  return createElement(DocumentOutline, {
    headings: HEADINGS,
    current,
    label: "Sections",
    onJump: setCurrent,
  });
}

function draw(): HTMLElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(createElement(Outline)));

  return container;
}

function rows(container: HTMLElement): readonly string[] {
  return [...container.querySelectorAll("li button:not([aria-expanded])")].map(
    (row) => `${row.getAttribute("aria-current") === "location" ? "*" : ""}${row.textContent}`,
  );
}

function press(container: HTMLElement, words: string): void {
  const row = [...container.querySelectorAll("button")].find((each) => each.textContent === words);
  act(() => row?.click());
}

test("opens only the section holding the current heading, following a jump", () => {
  const container = draw();

  expect(rows(container)).toEqual(["Goal", "Approach", "*Schema", "Testing"]);

  press(container, "Testing");

  expect(rows(container)).toEqual(["Goal", "Approach", "*Testing", "Fixtures"]);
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

  expect(rows(container)).toEqual(["Goal", "Approach", "*Schema", "Testing"]);
});
