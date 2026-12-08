// @vitest-environment jsdom

import type { SkillOption, SkillsRead } from "@repo/features/skill-mention";
import { TASK_SKILL_SOURCE } from "@repo/features/task-wire";
import { KeptPane } from "@repo/ui";
import { act, createElement, useEffect, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { useHandedWords } from "./box-words.js";
import { type SkillPicker, useSkillPicker } from "./skill-picker.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const SLASH_TYPED = { start: 0, query: "", rect: { left: 0, top: 0, bottom: 0 } };

let root: Root | undefined;

let picker: SkillPicker | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  picker = undefined;
});

function skill(name: string): SkillOption {
  return { name, description: `${name} skill.`, source: TASK_SKILL_SOURCE.WORKSPACE };
}

function OpenPicker({ source }: { source: () => Promise<SkillsRead> }): null {
  const editor = useRef(undefined);
  const room = useRef<HTMLElement | null>(null);
  const words = useHandedWords("/");

  picker = useSkillPicker({
    editor,
    room,
    words,
    source,
    onOpen: undefined,
  });

  const { onTrigger } = picker;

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

  const installed = [skill("review")];
  const source = async (): Promise<SkillsRead> => ({ skills: [...installed] });

  await drawPage(true, source);
  await drawPage(false, source);
  installed.push(skill("release"));
  await drawPage(true, source);

  expect(picker?.known?.map((each) => each.name)).toEqual(["review", "release"]);
});
