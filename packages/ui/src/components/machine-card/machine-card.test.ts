// @vitest-environment jsdom

import assert from "node:assert/strict";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, test } from "vitest";
import { MachineCard, MachineCardGrid } from "../../index.js";
import { STATUS_TONE } from "../../status-tone.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

let root: Root | undefined;

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
});

function drawCard(usage: readonly { label: string; usedPercent: number }[] | undefined): void {
  root = createRoot(document.body.appendChild(document.createElement("div")));

  act(() =>
    root?.render(
      createElement(MachineCardGrid, {
        label: "Machines",
        children: createElement(MachineCard, {
          mark: null,
          name: "build-box",
          state: { tone: STATUS_TONE.COMPLETE, words: "Online" },
          detail: "Linux",
          usage,
          section: { title: "Running", count: "2 agents" },
          children: "Fix the login",
        }),
      }),
    ),
  );
}

test("a machine reads as a list item named for it, with its meters only where usage was reported", () => {
  drawCard(undefined);
  const card = document.querySelector('[role="list"][aria-label="Machines"] > li');

  assert.equal(card?.getAttribute("aria-label"), "build-box");
  assert.equal(card?.querySelector("h3")?.textContent, "build-box");
  assert.match(card?.textContent ?? "", /Online.*Linux.*Running.*2 agents.*Fix the login/su);
  assert.doesNotMatch(card?.textContent ?? "", /CPU|%/u);

  act(() => root?.unmount());
  document.body.replaceChildren();
  drawCard([
    { label: "CPU", usedPercent: 34 },
    { label: "Memory", usedPercent: 61 },
  ]);

  assert.match(document.body.textContent, /CPU.*34%.*Memory.*61%.*Running/su);
});
