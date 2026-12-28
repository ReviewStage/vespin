// @vitest-environment jsdom

import assert from "node:assert/strict";
import {
  DisclosureFind,
  TRACE_TRIGGER,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
} from "@repo/ui";
import { act, createElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, test, vi } from "vitest";
import { findRanges, releaseFolds, reveal } from "./find-matches.js";

afterEach(() => {
  document.body.innerHTML = "";
});

test("A page's find leaves out a find scope nested in it, which finds its own words", () => {
  const page = document.body.appendChild(document.createElement("div"));
  page.innerHTML =
    "<p>Ship the release</p><section data-find-scope><p>Hold the release</p></section>";
  const pane = page.querySelector("section");
  assert.ok(pane !== null);

  assert.equal(findRanges(page, "release").length, 1);
  assert.equal(findRanges(pane, "release").length, 1);
});

function fold(name: string, body: ReactNode): ReactNode {
  return createElement(TraceCollapsible, {
    children: [
      createElement(TraceCollapsibleTrigger, { key: "line", children: name }),
      createElement(TraceCollapsibleContent, { key: "body", children: body }),
    ],
  });
}

test("Find opens every fold a match sits in, and closes them again unless they were pressed", async () => {
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const page = document.body.appendChild(document.createElement("div"));
  const root = createRoot(page);
  const folds = new Set<HTMLElement>();

  const draw = (finding: boolean) =>
    act(async () =>
      root.render(
        createElement(DisclosureFind, {
          finding,
          children: fold("3 tool calls", fold("Ran the tests", "Ship the release")),
        }),
      ),
    );

  await draw(false);
  assert.equal(findRanges(page, "release").length, 0);
  await draw(true);

  const lines = [...page.querySelectorAll<HTMLElement>(TRACE_TRIGGER)];
  const open = () => lines.map((line) => line.getAttribute("aria-expanded"));

  const find = () =>
    act(async () => {
      const [range] = findRanges(page, "release");
      assert.ok(range !== undefined);
      reveal(range, page, folds);
    });

  const press = async (line: HTMLElement | undefined) => act(async () => line?.click());

  assert.deepEqual(open(), ["false", "false"]);
  await find();
  assert.deepEqual(open(), ["true", "true"]);
  await act(async () => releaseFolds(folds));
  assert.deepEqual(open(), ["false", "false"]);

  await find();
  await press(lines[0]);
  await press(lines[0]);
  await act(async () => releaseFolds(folds));
  assert.deepEqual(open(), ["true", "false"]);
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});
