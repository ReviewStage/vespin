// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { CodeCard } from "./code-card.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

interface CardProps {
  code?: string;
  lineNumbers?: boolean;
  highlightedLines?: readonly number[];
}

function card(props: CardProps): React.JSX.Element {
  return createElement(CodeCard, {
    title: "cut.ts",
    code: "one\ntwo\nthree\n",
    copy: async () => undefined,
    ...props,
  });
}

function drawCard(props: CardProps): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(card(props)));

  return host;
}

test("numbers its lines out of a screen reader's way and marks the highlighted ones", () => {
  const rows = [
    ...drawCard({ lineNumbers: true, highlightedLines: [2] }).querySelectorAll("[data-row]"),
  ];

  expect(rows.map((row) => row.textContent)).toEqual(["1one", "2two", "3three"]);
  expect(rows.map((row) => row.querySelector("[aria-hidden]")?.textContent)).toEqual([
    "1",
    "2",
    "3",
  ]);
  expect(rows.map((row) => row.hasAttribute("data-marked"))).toEqual([false, true, false]);
});

test("counts on through the lines under the cut", () => {
  const code = Array.from({ length: 45 }, () => "x").join("\n");

  const rows = drawCard({ code, lineNumbers: true, highlightedLines: [45] }).querySelectorAll(
    "[data-row]",
  );

  expect(rows[44]?.textContent).toBe("45x");
  expect(rows[44]?.hasAttribute("data-marked")).toBe(true);
});

test("takes a tab stop only while its lines scroll sideways, numbers included", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );

  const width = vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(0);
  const body = drawCard({}).querySelector("pre")?.parentElement;

  expect(body?.hasAttribute("tabindex")).toBe(false);

  width.mockReturnValue(900);
  await act(async () => roots[0]?.render(card({ lineNumbers: true })));

  expect(body?.tabIndex).toBe(0);
  expect(body?.getAttribute("role")).toBe("region");
  expect(body?.getAttribute("aria-label")).toBe("Code");

  width.mockReturnValue(0);
  await act(async () => roots[0]?.render(card({})));

  expect(body?.hasAttribute("tabindex")).toBe(false);
});
