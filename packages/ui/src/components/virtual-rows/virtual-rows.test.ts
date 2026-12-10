// @vitest-environment jsdom

import assert from "node:assert/strict";
import { act, createElement, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, test, vi } from "vitest";
import { VirtualRows } from "./virtual-rows.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

class StandInResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", StandInResizeObserver);
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const KEYS = ["message"];

test("a row its caller draws again with new words under the same key shows the new words", () => {
  let write: (words: string) => void = () => {};

  function Streaming(): React.JSX.Element {
    const scroller = useRef<HTMLDivElement>(null);
    const [words, setWords] = useState("The agent is");
    write = setWords;

    return createElement(
      "div",
      { ref: scroller },
      createElement(VirtualRows, {
        scroller,
        keys: KEYS,
        estimate: 40,
        children: () => createElement("p", null, words),
      }),
    );
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  act(() => root.render(createElement(Streaming)));
  assert.equal(document.querySelector("p")?.textContent, "The agent is");

  act(() => write("The agent is writing"));

  assert.equal(document.querySelector("p")?.textContent, "The agent is writing");
});
