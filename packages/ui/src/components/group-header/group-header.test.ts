// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { DisclosureFind } from "../disclosure/disclosure.js";
import { GROUP_LOOK, GroupHeader } from "./group-header.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const FOLDED_WORDS = "Ship the handled release notes";

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function folded(finding: boolean): React.JSX.Element {
  return createElement(DisclosureFind, {
    finding,
    children: createElement(GroupHeader, {
      look: GROUP_LOOK.SECTION,
      label: "Handled",
      fold: { open: false, onOpenChange: () => undefined },
      children: FOLDED_WORDS,
    }),
  });
}

test("a folded section lends find its rows, opens on a match, and folds again when find closes", () => {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(folded(true)));

  const header = container.querySelector("button");

  const rows = [...container.querySelectorAll("div")].find(
    (each) => each.textContent === FOLDED_WORDS,
  );

  expect(header?.getAttribute("aria-expanded")).toBe("false");
  expect(rows?.getAttribute("hidden")).toBe("until-found");

  act(() => {
    rows?.dispatchEvent(new Event("beforematch", { bubbles: true }));
  });

  expect(header?.getAttribute("aria-expanded")).toBe("true");

  act(() => root.render(folded(false)));

  expect(header?.getAttribute("aria-expanded")).toBe("false");
  expect(container.textContent).not.toContain(FOLDED_WORDS);
});
