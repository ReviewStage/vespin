// @vitest-environment jsdom

import assert from "node:assert/strict";
import { TASK_SECTION_ICON_KIND, type TaskSectionIcon } from "@repo/features/task-section-wire";
import { mount } from "@repo/ui/testing/mount";
import { act, createElement, useState } from "react";
import { beforeEach, expect, test, vi } from "vitest";
import { handState } from "../testing/app-state.js";
import { settle, withQueryClient } from "../testing/copy-feedback.js";
import { SectionIconWell } from "./section-icon-picker.js";

const BULB: TaskSectionIcon = { kind: TASK_SECTION_ICON_KIND.EMOJI, emoji: "💡" };

function Section({ onIcon }: { onIcon: (icon: TaskSectionIcon | undefined) => void }) {
  const [open, setOpen] = useState(false);

  return createElement(SectionIconWell, { icon: BULB, open, onOpenChange: setOpen, onIcon });
}

function button(label: string): HTMLButtonElement {
  const found = document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  assert.ok(found, `No button is labelled ${label}`);

  return found;
}

async function press(label: string): Promise<void> {
  await vi.waitFor(() => button(label));
  act(() => button(label).click());
  await settle();
}

beforeEach(() => handState({}));

test("an emoji with skin tones asks which, takes it, and is drawn in it from then on", async () => {
  const onIcon = vi.fn();
  mount(withQueryClient(createElement(Section, { onIcon })));
  await settle();

  await press("Change icon");
  await press("waving hand");
  expect(onIcon).not.toHaveBeenCalled();

  await press("Medium skin tone");
  expect(onIcon).toHaveBeenCalledExactlyOnceWith({ ...BULB, emoji: "👋🏽" });

  await press("Change icon");
  await vi.waitFor(() => expect(button("waving hand").textContent).toBe("👋🏽"));

  await press("brain");
  expect(onIcon).toHaveBeenLastCalledWith({ ...BULB, emoji: "🧠" });
});
