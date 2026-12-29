// @vitest-environment jsdom

import {
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_COLOR,
  type ManagerFace,
} from "@repo/features/manager-face";
import { mount } from "@repo/ui/testing/mount";
import { act, createElement } from "react";
import { expect, test, vi } from "vitest";
import { settle, withQueryClient } from "../testing/copy-feedback.js";
import { ManagerFacePicker, ManagerFaceWell } from "./manager-face-picker.js";

vi.mock("lucide-react", async (importOriginal) => {
  const lucide = await importOriginal<typeof import("lucide-react")>();

  return { ...lucide, icons: { Bug: lucide.icons.Bug, Rocket: lucide.icons.Rocket } };
});

const CAT: ManagerFace = {
  character: MANAGER_FACE_CHARACTER.CAT,
  color: MANAGER_FACE_COLOR.BLUE,
};

const ROCKET: ManagerFace = { ...CAT, glyph: "rocket" };

const TONE_MEMORY = { kept: [], keep: vi.fn() };

function tabs(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[role="tab"]')];
}

function activeTab(): string | null | undefined {
  return tabs().find((tab) => tab.getAttribute("aria-selected") === "true")?.textContent;
}

async function drawPicker(face: ManagerFace | undefined, recent: readonly ManagerFace[] = []) {
  mount(
    withQueryClient(
      createElement(ManagerFacePicker, {
        face,
        recent: { read: () => recent, write: vi.fn() },
        toneMemory: TONE_MEMORY,
        onChange: vi.fn(),
      }),
    ),
  );
  await settle();
}

test.each([
  { worn: "no face", face: undefined, opens: "Emoji" },
  { worn: "a character", face: CAT, opens: "Emoji" },
  { worn: "an emoji", face: { ...CAT, emoji: "🚀" }, opens: "Emoji" },
  { worn: "an icon", face: ROCKET, opens: "Icons" },
])("the picker offers Emoji then Icons, and opens on $opens for $worn", async ({ face, opens }) => {
  await drawPicker(face);

  expect(tabs().map((tab) => tab.textContent)).toEqual(["Emoji", "Icons"]);
  expect(activeTab()).toBe(opens);
});

test("Recent, in Icons, leaves out a character picked before", async () => {
  await drawPicker(undefined, [CAT, ROCKET]);
  act(() => tabs()[1]?.click());

  await vi.waitFor(() =>
    expect(document.querySelector('button[aria-label="Blue rocket"]')).toBeTruthy(),
  );
  expect(document.querySelector('button[aria-label="Blue cat"]')).toBeNull();
});

test("a Manager that wears a character is still drawn in it", () => {
  mount(
    createElement(ManagerFaceWell, {
      face: CAT,
      recent: { read: () => [], write: vi.fn() },
      toneMemory: TONE_MEMORY,
      open: false,
      onOpenChange: vi.fn(),
      onChange: vi.fn(),
    }),
  );

  const well = document.querySelector('button[aria-label="Change face, Blue cat"]');
  expect(well?.querySelector("svg.ui-manager-face-body")).toBeTruthy();
});
