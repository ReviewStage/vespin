// @vitest-environment jsdom

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { DocumentRule } from "../document-rule/document-rule.js";
import { FormatToolbar } from "../format-toolbar/format-toolbar.js";
import { LabeledRule } from "../labeled-rule/labeled-rule.js";
import { SEPARATOR_ORIENTATION, Separator } from "./separator.js";

function drawn(element: React.JSX.Element): Element[] {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(element);

  return [...host.querySelectorAll("hr, [role=separator]")];
}

test("purely visual separators default to role=none and opt into role=separator when decorative is false", () => {
  const defaultSep = drawn(createElement(Separator));

  const semanticVertical = drawn(
    createElement(Separator, {
      orientation: SEPARATOR_ORIENTATION.VERTICAL,
      decorative: false,
    }),
  );

  const defaultDoc = drawn(createElement(DocumentRule));
  const semanticDoc = drawn(createElement(DocumentRule, { decorative: false }));

  const toolbar = drawn(
    createElement(FormatToolbar, {
      choices: [
        { action: "writing-bold", label: "Bold" },
        { action: "writing-italic", label: "Italic" },
      ],
      link: { action: "writing-link", label: "Link" },
      marks: [],
      onMark: () => {},
    }),
  );

  const labeled = drawn(createElement(LabeledRule, null, "Today"));

  for (const rule of [...defaultSep, ...defaultDoc, ...toolbar]) {
    expect(rule.getAttribute("role")).toBe("none");
    expect(rule.hasAttribute("aria-orientation")).toBe(false);
    expect(rule.hasAttribute("aria-hidden")).toBe(false);
    expect(rule.hasAttribute("tabindex")).toBe(false);
  }

  expect(
    semanticVertical.map((rule) => [
      rule.getAttribute("role"),
      rule.getAttribute("aria-orientation"),
    ]),
  ).toEqual([["separator", "vertical"]]);
  expect(
    semanticDoc.map((rule) => [rule.getAttribute("role"), rule.getAttribute("aria-orientation")]),
  ).toEqual([["separator", "horizontal"]]);
  expect(
    labeled.map((rule) => [rule.getAttribute("role"), rule.getAttribute("aria-orientation")]),
  ).toEqual([["separator", "horizontal"]]);
});

test("a labeled rule is named by its label", () => {
  const [rule] = drawn(createElement(LabeledRule, null, "Today"));
  const label = rule?.getAttribute("aria-labelledby") ?? "";

  expect(rule?.querySelector(`[id="${label}"]`)?.textContent).toBe("Today");
});
