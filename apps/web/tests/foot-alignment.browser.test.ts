import "../src/app/app.css";
import { MessageContent } from "@repo/panel/ai-elements/message";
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
  Skeleton,
  TurnEnd,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { UNREPORTED } from "@repo/ui/reported-failure";
import { act, createElement as h, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";

const COLUMN_WIDTH = 508;
const CONTENT_INSET = 17;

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

test("an unboxed turn end stays on the words' lines and a card spans the composer's outer edges", () => {
  const pane = drawn(
    h(
      "div",
      { className: "places-shell" },
      h(
        "div",
        { className: "desktop-main" },
        h(
          "div",
          { className: "desktop-agent" },
          h(
            "div",
            { className: "conversation-log" },
            h("p", null, "Pushed to the branch."),
            h(
              "div",
              { className: "agent-log-row" },
              h(TurnEnd, { failure: UNREPORTED.INPUT, press: connect, children: "Failed" }),
            ),
            h(
              "div",
              { className: "agent-log-row" },
              h(
                MessageContent,
                null,
                h("section", { className: "agent-log-box" }, "Connection lost"),
              ),
            ),
          ),
          h(
            "div",
            { className: "agent-tab-foot" },
            h("div", { className: "agent-composer" }, h("form", null, "Send a follow-up")),
          ),
        ),
      ),
    ),
    COLUMN_WIDTH + 2 * 24,
  );

  const outer = { left: edge(pane, "form", "left"), right: edge(pane, "form", "right") };

  expect(edge(pane, "svg", "left")).toBe(outer.left + CONTENT_INSET);
  expect(edge(pane, ".conversation-log > p", "left")).toBe(outer.left + CONTENT_INSET);
  expect(edge(pane, "button", "right")).toBe(outer.right + CONTENT_INSET);
  expect(edge(pane, "section", "left")).toBe(outer.left);
  expect(edge(pane, "section", "right")).toBe(outer.right);

  const card = pane.querySelector("section");
  card?.scrollIntoView();
  const box = card?.getBoundingClientRect() ?? new DOMRect();

  expect(document.elementFromPoint(box.left + 1, box.top + box.height / 2)).toBe(card);
});

test("a skeleton line stands as tall as the line of text it holds the place of", () => {
  const words = drawn("Words");
  const skeleton = drawn(h(Skeleton));

  expect(skeleton.getBoundingClientRect().height).toBe(words.getBoundingClientRect().height);
});
