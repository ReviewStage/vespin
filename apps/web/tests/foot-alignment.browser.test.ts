import "../src/app/app.css";
import {
  BANNER_LOOK,
  Banner,
  BUTTON_VARIANT,
  Button,
  DISCLOSURE_LOOK,
  DISCLOSURE_SUMMARY,
  Disclosure,
  DisclosureChevron,
  DisclosureSummary,
  LIST_VARIANT,
  List,
  ListRow,
  TurnEnd,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { UNREPORTED } from "@repo/ui/reported-failure";
import { act, createElement as h, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";

const COLUMN_WIDTH = 508;

Object.assign(document.documentElement.dataset, { uiProfile: "web", uiDensity: "compact" });

function drawn(children: ReactNode, width = COLUMN_WIDTH): HTMLElement {
  const column = document.body.appendChild(document.createElement("div"));
  column.style.width = `${width}px`;
  const root = createRoot(column);

  onTestFinished(() => {
    act(() => root.unmount());
    column.remove();
  });
  act(() => root.render(children));

  return column;
}

function edge(column: HTMLElement, selector: string, side: "left" | "right"): number {
  const element = column.querySelector(selector);

  if (element === null) throw new Error(`Nothing drawn for ${selector}`);

  return Math.round(
    Math.abs(element.getBoundingClientRect()[side] - column.getBoundingClientRect()[side]),
  );
}

const connect = h(Button, { variant: BUTTON_VARIANT.OUTLINE, children: "Connect Cursor" });

test.each([
  ["on one line", "Failed: your API key was refused or cannot be read", COLUMN_WIDTH],
  ["wrapped in a narrow column", "Failed: your API key was refused or cannot be read", 320],
])("a failed turn's action ends on its column's edge, %s", (_, words, width) => {
  const column = drawn(
    h(TurnEnd, { failure: UNREPORTED.INPUT, press: connect, children: words }),
    width,
  );

  expect(edge(column, "svg", "left")).toBe(0);
  expect(edge(column, "button", "right")).toBe(0);
});

test("every bar over the composer starts its glyph and ends its action on the same two lines", () => {
  const bars = {
    row: h(List, {
      label: "Goal",
      variant: LIST_VARIANT.CARD,
      children: h(ListRow, { leading: h(GLYPH.GOAL), title: "Goal", actions: connect }),
    }),
    banner: h(Banner, {
      look: BANNER_LOOK.INSET,
      glyph: h(GLYPH.OFFLINE),
      actions: connect,
      children: "Connect Cursor to run this model",
    }),
  };

  const ends = Object.values(bars).map((bar) => {
    const column = drawn(bar);

    return { glyph: edge(column, "svg", "left"), action: edge(column, "button", "right") };
  });

  const dock = drawn(
    h(Disclosure, {
      look: DISCLOSURE_LOOK.DOCK,
      children: h(DisclosureSummary, {
        look: DISCLOSURE_SUMMARY.HEAD,
        children: h(DisclosureChevron),
      }),
    }),
  );

  expect(ends[1]).toEqual(ends[0]);
  expect(edge(dock, "svg", "left")).toBe(ends[0]?.glyph);
});
