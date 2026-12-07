// @vitest-environment jsdom

import assert from "node:assert/strict";
import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, test } from "vitest";
import { COLUMN, type ColumnKeysAsk, useColumnKeys } from "../tasks/tab-press.js";
import { type ColumnFocus, useColumnFocus } from "./side-panel.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  document.body.innerHTML = "";
});

test("A press's keys move the column focus once, and a redraw or a remounted page leaves the reader's own focus", () => {
  let ask: ColumnKeysAsk | undefined;
  let focus: ColumnFocus | undefined;

  function Page({ keys }: { keys: ColumnKeysAsk }): null {
    focus = useColumnFocus(keys.keys, keys.takeKeys);

    return null;
  }

  function Window({ shown }: { shown: boolean }): React.ReactNode {
    ask = useColumnKeys();

    return shown ? createElement(Page, { keys: ask }) : null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const draw = (shown: boolean) => act(() => root.render(createElement(Window, { shown })));

  draw(true);
  act(() => ask?.onKeys(COLUMN.SIDE));
  assert.equal(focus?.focus, COLUMN.SIDE);

  act(() => focus?.setFocus(COLUMN.MAIN));
  draw(true);
  assert.equal(focus?.focus, COLUMN.MAIN);

  draw(false);
  draw(true);
  assert.equal(focus?.focus, COLUMN.MAIN);

  act(() => ask?.onKeys(COLUMN.SIDE));
  assert.equal(focus?.focus, COLUMN.SIDE);
  act(() => root.unmount());
});

test("Keys asked as a press opens another page move the opened page's focus, not the page it leaves", () => {
  let ask: ColumnKeysAsk | undefined;
  let open: ((page: string) => void) | undefined;
  const focusOf = new Map<string, ColumnFocus>();

  function Page({ name, keys }: { name: string; keys: ColumnKeysAsk }): null {
    focusOf.set(name, useColumnFocus(keys.keys, keys.takeKeys));

    return null;
  }

  function Window(): React.ReactNode {
    const [page, setPage] = useState("left");
    ask = useColumnKeys();
    open = setPage;

    return createElement(Page, { key: page, name: page, keys: ask });
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root.render(createElement(Window)));

  act(() => {
    open?.("opened");
    ask?.onKeys(COLUMN.SIDE);
  });

  assert.equal(focusOf.get("opened")?.focus, COLUMN.SIDE);
  act(() => root.unmount());
});
