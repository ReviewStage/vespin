// @vitest-environment jsdom

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { STATUS_TONE } from "../../status-tone.js";
import { VISUALLY_HIDDEN_UNDER } from "../visually-hidden/visually-hidden.js";
import { Badge } from "./badge.js";

function drawn(badge: React.JSX.Element): HTMLElement {
  const page = document.createElement("div");
  page.innerHTML = renderToStaticMarkup(badge);

  return page;
}

test("a live badge pulses a dot hidden from screen readers, at any tone", () => {
  for (const tone of Object.values(STATUS_TONE)) {
    const page = drawn(createElement(Badge, { tone, live: true, children: "Running" }));
    const dot = page.querySelector("[data-live]");

    expect(dot?.getAttribute("aria-hidden")).toBe("true");
    expect(page.textContent).toBe("Running");
  }
});

test("a badge draws a still dot only when asked, or to stand in for words it gives up", () => {
  const tone = STATUS_TONE.ATTENTION;
  const plain = drawn(createElement(Badge, { tone, children: "Needs you" }));
  const dotted = drawn(createElement(Badge, { tone, dot: true, children: "Needs you" }));

  const narrowing = drawn(
    createElement(Badge, {
      tone,
      hideWordsUnder: VISUALLY_HIDDEN_UNDER.SNUG,
      children: "Needs you",
    }),
  );

  expect(plain.querySelector(".ui-badge-dot")).toBeNull();
  expect(dotted.querySelector(".ui-badge-dot")).not.toBeNull();
  expect(dotted.querySelector("[data-live]")).toBeNull();
  expect(narrowing.querySelector(".ui-badge-dot")).not.toBeNull();
});

test("a count over 99 is drawn capped and read whole", () => {
  const page = drawn(createElement(Badge, { count: 128 }));

  expect(page.querySelector("[aria-hidden]")?.textContent).toBe("99+");
  expect(page.querySelector(".ui-visually-hidden")?.textContent).toBe("128");
  expect(drawn(createElement(Badge, { count: 7 })).textContent).toBe("7");
});
