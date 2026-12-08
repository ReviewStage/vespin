// @vitest-environment jsdom

import type { SkillsRead } from "@repo/features/skill-mention";
import { KeptPane } from "@repo/ui";
import { act, createElement, useEffect, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { useHandedWords } from "./box-words.js";
import { useSkillPicker } from "./skill-picker.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const SLASH_TYPED = { start: 0, query: "", rect: { left: 0, top: 0, bottom: 0 } };

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
});

function OpenPicker({ source }: { source: () => Promise<SkillsRead> }): null {
  const editor = useRef(undefined);
  const room = useRef<HTMLElement | null>(null);
  const words = useHandedWords("/");

  const { onTrigger } = useSkillPicker({
    editor,
    room,
    words,
    source,
    onOpen: undefined,
  });

  useEffect(() => onTrigger(SLASH_TYPED), [onTrigger]);

  return null;
}

async function drawPage(shown: boolean, source: () => Promise<SkillsRead>): Promise<void> {
  await act(async () => {
    root?.render(
      createElement(KeptPane, { shown, children: createElement(OpenPicker, { source }) }),
    );
  });
}

test("an open skill picker reads the skills again when its kept page is shown again", async () => {
  root = createRoot(document.createElement("div"));

  let reads = 0;

  const source = async (): Promise<SkillsRead> => {
    reads += 1;

    return { skills: [] };
  };

  await drawPage(true, source);
  const readOnOpen = reads;
  await drawPage(false, source);
  await drawPage(true, source);

  expect(reads).toBe(readOnOpen + 1);
});
