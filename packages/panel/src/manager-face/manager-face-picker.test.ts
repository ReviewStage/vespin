// @vitest-environment jsdom

import {
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_COLOR,
  type ManagerFace,
} from "@repo/features/manager-face";
import { BugIcon, RocketIcon } from "@repo/ui/icons";
import { mount } from "@repo/ui/testing/mount";
import { act, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";
import { settle, testQueryClientNow, withQueryClient } from "../testing/copy-feedback.js";
import { MANAGER_FACE_SIZE, ManagerFace as ManagerFaceMark } from "./manager-face.js";
import { ManagerFacePicker, ManagerFaceWell } from "./manager-face-picker.js";

const CAT: ManagerFace = {
  character: MANAGER_FACE_CHARACTER.CAT,
  color: MANAGER_FACE_COLOR.BLUE,
};

const ROCKET: ManagerFace = { ...CAT, glyph: "rocket" };

const TONE_MEMORY = { kept: [], keep: vi.fn() };

beforeEach(() => {
  testQueryClientNow().setQueryData(["icon-picker-glyphs"], { Bug: BugIcon, Rocket: RocketIcon });
});

function tabs(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[role="tab"]')];
}

function activeTab(): string | null | undefined {
  return tabs().find((tab) => tab.getAttribute("aria-selected") === "true")?.textContent;
}

async function drawPicker(face: ManagerFace | undefined, recent: readonly ManagerFace[] = []) {
  const onChange = vi.fn<(next: ManagerFace) => void>();

  mount(
    withQueryClient(
      createElement(ManagerFacePicker, {
        face,
        recent: { read: () => recent, write: vi.fn() },
        toneMemory: TONE_MEMORY,
        onChange,
      }),
    ),
  );
  await settle();

  return onChange;
}

async function press(label: string) {
  const choice = await vi.waitFor(() => {
    const found = document.querySelector<HTMLElement>(`button[aria-label="${label}"]`);
    expect(found).toBeTruthy();

    return found;
  });

  await act(async () => choice?.click());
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

test.each([
  { worn: "no face", face: undefined, color: MANAGER_FACE_COLOR.GRAY },
  { worn: "a blue face", face: CAT, color: MANAGER_FACE_COLOR.BLUE },
])("one press picks an emoji over $worn, in $color for Slack", async ({ face, color }) => {
  const onChange = await drawPicker(face);
  await press("brain");

  expect(onChange).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ color, emoji: "🧠" }));
});

test("an emoji with skin tones asks for the tone alone, and a tone picks it", async () => {
  const onChange = await drawPicker(CAT);
  await press("waving hand");

  expect(onChange).not.toHaveBeenCalled();
  expect(document.querySelector('button[aria-label="Teal"]')).toBeNull();

  await press("Dark skin tone");
  expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...CAT, emoji: "👋🏿" });
});

test("in Recent, an emoji is picked in one press, and an icon still asks for its color", async () => {
  const onChange = await drawPicker(CAT, [
    { ...CAT, color: MANAGER_FACE_COLOR.PINK, emoji: "🚀" },
    ROCKET,
  ]);

  act(() => tabs()[1]?.click());
  await press("🚀");
  expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...CAT, emoji: "🚀" });

  await press("Blue rocket");
  expect(onChange).toHaveBeenCalledOnce();
  await press("Teal");
  expect(onChange).toHaveBeenLastCalledWith({ ...ROCKET, color: MANAGER_FACE_COLOR.TEAL });
});

test("an emoji face is drawn the same whatever its color", () => {
  const drawn = [MANAGER_FACE_COLOR.PINK, MANAGER_FACE_COLOR.GREEN].map((color) =>
    renderToStaticMarkup(
      createElement(ManagerFaceMark, {
        face: { ...CAT, color, emoji: "🚀" },
        size: MANAGER_FACE_SIZE.ROW,
      }),
    ),
  );

  expect(drawn[0]).toContain("🚀");
  expect(drawn[0]).toBe(drawn[1]);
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
