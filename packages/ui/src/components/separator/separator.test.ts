// @vitest-environment jsdom

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { DocumentRule } from "../document-rule/document-rule.js";
import { FormatToolbar } from "../format-toolbar/format-toolbar.js";
import { LabeledRule } from "../labeled-rule/labeled-rule.js";

function drawn(element: React.JSX.Element): Element[] {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(element);

  return [...host.querySelectorAll("hr, [role=separator]")];
}

test("each rule is a separator that says which way it runs, and takes no focus", () => {
  const document = drawn(createElement(DocumentRule));
  const labeled = drawn(createElement(LabeledRule, null, "Today"));
  const toolbar = drawn(createElement(FormatToolbar, { marks: [], onMark: () => {} }));

  const ways = (rules: Element[]) => rules.map((rule) => rule.getAttribute("aria-orientation"));

  expect(ways(document)).toEqual(["horizontal"]);
  expect(ways(labeled)).toEqual(["horizontal"]);
  expect(ways(toolbar)).toEqual(["vertical"]);

  for (const rule of [...document, ...labeled, ...toolbar]) {
    expect(rule.hasAttribute("aria-hidden")).toBe(false);
    expect(rule.hasAttribute("tabindex")).toBe(false);
  }
});

test("a labeled rule is named by its label", () => {
  const [rule] = drawn(createElement(LabeledRule, null, "Today"));
  const label = rule?.getAttribute("aria-labelledby") ?? "";

  expect(rule?.querySelector(`[id="${label}"]`)?.textContent).toBe("Today");
});
