// @vitest-environment jsdom

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { STATUS_TONE } from "../../status-tone.js";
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

test("a badge that is not live never pulses, and a neutral one draws no dot", () => {
  const toned = drawn(createElement(Badge, { tone: STATUS_TONE.COMPLETE, children: "Connected" }));
  const neutral = drawn(createElement(Badge, { children: "Draft" }));

  expect(toned.querySelector("[data-live]")).toBeNull();
  expect(toned.querySelector(".ui-badge-dot")).not.toBeNull();
  expect(neutral.querySelector(".ui-badge-dot")).toBeNull();
});

test("a count over 99 is drawn capped and read whole", () => {
  const page = drawn(createElement(Badge, { count: 128 }));

  expect(page.querySelector("[aria-hidden]")?.textContent).toBe("99+");
  expect(page.querySelector(".ui-visually-hidden")?.textContent).toBe("128");
  expect(drawn(createElement(Badge, { count: 7 })).textContent).toBe("7");
});
