// @vitest-environment jsdom

import assert from "node:assert/strict";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, test } from "vitest";
import { KeptPane } from "../kept-pane/kept-pane.js";
import { ANNOUNCE, Announcer, useAnnounce } from "./announcer.js";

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

function Said({ words }: { readonly words: string }): null {
  useAnnounce(ANNOUNCE.POLITE, words);

  return null;
}

function spoken(): string {
  return document.querySelector('[role="status"]')?.textContent ?? "";
}

test("a kept page says nothing while it is hidden and speaks again once it is shown", () => {
  root = createRoot(document.body.appendChild(document.createElement("div")));

  const draw = (shown: boolean, words: string) =>
    act(() =>
      root?.render(
        createElement(
          Fragment,
          null,
          createElement(Announcer),
          createElement(KeptPane, { shown, children: createElement(Said, { words }) }),
        ),
      ),
    );

  draw(true, "");
  draw(false, "");
  draw(false, "The agent replied");
  assert.equal(spoken(), "");

  draw(true, "The agent replied");
  draw(true, "The agent stopped");
  assert.equal(spoken(), "The agent stopped");
});
