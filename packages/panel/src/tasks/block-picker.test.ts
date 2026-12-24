// @vitest-environment jsdom

import { act, createElement, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { SLASH_INSERT, type SlashChoice } from "../description-editor/contract.js";
import { type BlockPicker, useBlockPicker } from "./block-picker.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const TABLE_TYPED = { start: 0, query: "table", rect: { left: 0, top: 0, bottom: 0 } };

const OFFERS = { pictures: false, mentions: false };

let root: Root | undefined;
let picker: BlockPicker | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  picker = undefined;
});

function OpenPicker({ onChoose }: { onChoose: (block: SlashChoice) => void }) {
  const room = useRef<HTMLElement | null>(null);
  picker = useBlockPicker({ room, offers: OFFERS, held: false, onChoose });

  return null;
}

test("Shift+Tab chooses the highlighted block", () => {
  const chosen: SlashChoice[] = [];
  root = createRoot(document.createElement("div"));
  act(() =>
    root?.render(createElement(OpenPicker, { onChoose: (block) => void chosen.push(block) })),
  );
  act(() => picker?.onTrigger(TABLE_TYPED));

  let taken: boolean | undefined;
  act(() => {
    taken = picker?.onKey(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true }));
  });

  expect(taken).toBe(true);
  expect(chosen).toEqual([SLASH_INSERT.TABLE]);
});
