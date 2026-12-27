// @vitest-environment jsdom

import { act, createElement, createRef } from "react";
import { expect, test } from "vitest";
import { mount } from "../../testing/mount.js";
import {
  chapterSegments,
  RECORDING_MARK_KIND,
  type RecordingMarkGroup,
} from "./recording-marks.js";
import { RECORDING_STEP_RAIL_VIEW, RecordingStepRail } from "./recording-step-rail.js";
import { VideoPlayer, type VideoPlayerHandle } from "./video-player.js";

const { CHAPTER, STEP } = RECORDING_MARK_KIND;

const FLAT_GROUPS: readonly RecordingMarkGroup[] = [
  {
    key: "steps",
    chapter: undefined,
    steps: [
      { index: 0, step: { kind: STEP, text: "Open settings", timeMs: 0 } },
      {
        index: 1,
        step: {
          kind: STEP,
          text: "Switch to annual plan",
          timeMs: 6_000,
          note: "20% discount shown",
        },
      },
      { index: 2, step: { kind: STEP, text: "Confirm payment", timeMs: 14_000 } },
      { index: 3, step: { kind: STEP, text: "Verify invoice banner", timeMs: 22_000 } },
    ],
  },
];

const CHAPTERED_GROUPS: readonly RecordingMarkGroup[] = [
  {
    key: "sign-in",
    chapter: { kind: CHAPTER, title: "Sign in", timeMs: 0 },
    steps: [
      { index: 0, step: { kind: STEP, text: "Open sign-in page", timeMs: 0 } },
      { index: 1, step: { kind: STEP, text: "Submit credentials", timeMs: 5_000 } },
    ],
  },
  {
    key: "create-task",
    chapter: { kind: CHAPTER, title: "Create task", timeMs: 18_000 },
    steps: [
      { index: 2, step: { kind: STEP, text: "Open dialog", timeMs: 18_000 } },
      {
        index: 3,
        step: { kind: STEP, text: "Save task", timeMs: 25_000, note: "Starts agent" },
      },
    ],
  },
];

test("chapterSegments computes ordered second ranges and playhead labels", () => {
  const segments = chapterSegments(
    [
      { kind: CHAPTER, title: "Second", timeMs: 18_000 },
      { kind: CHAPTER, title: "First", timeMs: 0 },
    ],
    60_000,
  );

  expect(segments).toEqual([
    { label: "First", start: 0, end: 18, valueText: "0:00" },
    { label: "Second", start: 18, end: 60, valueText: "0:18" },
  ]);
  expect(chapterSegments([], 60_000)).toEqual([]);

  expect(
    chapterSegments([{ kind: CHAPTER, title: "First", timeMs: 1_200 }], 60_000, [500]),
  ).toEqual([{ label: "First", start: 0, end: 60, valueText: "0:00", note: "1 comment" }]);
});

test("chapterSegments names the comments whose time falls inside each chapter", () => {
  const segments = chapterSegments(
    [
      { kind: CHAPTER, title: "First", timeMs: 0 },
      { kind: CHAPTER, title: "Second", timeMs: 18_000 },
      { kind: CHAPTER, title: "Third", timeMs: 50_000 },
    ],
    60_000,
    [17_999, 18_000, 40_000, 0],
  );

  expect(segments.map((segment) => segment.note)).toEqual(["2 comments", "2 comments", undefined]);
});

test("RecordingStepRail renders flat steps, marks the active step, and seeks on click", () => {
  const sought: number[] = [];

  const container = mount(
    createElement(RecordingStepRail, {
      groups: FLAT_GROUPS,
      currentTimeMs: 7_500,
      onSeek: (timeMs) => sought.push(timeMs),
    }),
  );

  expect(container.querySelectorAll("h3")).toHaveLength(0);
  expect(container.textContent).toContain("20% discount shown");
  expect(container.textContent).toContain("0:06");

  const active = container.querySelector('[aria-current="true"]');
  expect(active?.textContent).toContain("Switch to annual plan");

  const buttons = [...container.querySelectorAll("button")];
  act(() => {
    buttons[2]?.click();
  });

  expect(sought).toEqual([14_000]);
});

test("RecordingStepRail renders collapsible chapter headings that fold their steps", () => {
  const sought: number[] = [];

  const container = mount(
    createElement(RecordingStepRail, {
      groups: CHAPTERED_GROUPS,
      currentTimeMs: 20_000,
      onSeek: (timeMs) => sought.push(timeMs),
    }),
  );

  const headings = [...container.querySelectorAll<HTMLButtonElement>("h3 button")];
  expect(headings.map((button) => button.textContent)).toEqual(["Sign in", "Create task"]);
  expect(headings[0]?.getAttribute("aria-expanded")).toBe("true");
  expect(container.textContent).toContain("Open sign-in page");

  act(() => {
    headings[0]?.click();
  });

  expect(headings[0]?.getAttribute("aria-expanded")).toBe("false");
  expect(container.textContent).not.toContain("Open sign-in page");
  expect(container.textContent).toContain("Save task");

  const saveButton = [...container.querySelectorAll("button")].find(
    (button) => button.textContent?.includes("Save task") === true,
  );

  act(() => {
    saveButton?.click();
  });

  expect(sought).toEqual([25_000]);
});

test("RecordingStepRail counts the comments inside each chapter on its heading", () => {
  const container = mount(
    createElement(RecordingStepRail, {
      groups: CHAPTERED_GROUPS,
      currentTimeMs: 0,
      onSeek: () => undefined,
      commentTimesMs: [21_000, 4_000, 30_000],
    }),
  );

  const headings = [...container.querySelectorAll<HTMLButtonElement>("h3 button")];
  expect(headings.map((button) => button.textContent)).toEqual([
    "Sign in1 comment",
    "Create task2 comments",
  ]);
});

test("RecordingStepRail collapsed view renders MarkStrip and expands on press", () => {
  let expanded = 0;

  const container = mount(
    createElement(RecordingStepRail, {
      groups: FLAT_GROUPS,
      currentTimeMs: 6_000,
      view: RECORDING_STEP_RAIL_VIEW.COLLAPSED,
      onSeek: () => undefined,
      onExpand: () => {
        expanded += 1;
      },
    }),
  );

  const strip = container.querySelector('[data-pressable="true"]');
  expect(strip).not.toBeNull();
  expect(container.querySelectorAll("li")).toHaveLength(0);

  act(() => {
    strip?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });

  expect(expanded).toBe(1);
});

test("VideoPlayer preserves a seek requested before loadedmetadata", () => {
  const player = createRef<VideoPlayerHandle>();
  const times: number[] = [];

  const container = mount(
    createElement(VideoPlayer, {
      ref: player,
      dataUrl: "data:video/mp4;base64,AAAA",
      label: "Before metadata",
      hasSound: () => false,
      onTimeChange: (timeMs) => times.push(timeMs),
    }),
  );

  const video = container.querySelector<HTMLVideoElement>("video");
  expect(video).not.toBeNull();

  act(() => {
    player.current?.seek(12_000);
  });

  Object.defineProperty(video, "duration", { configurable: true, value: 30 });

  act(() => {
    video?.dispatchEvent(new Event("loadedmetadata"));
  });

  expect(video?.currentTime).toBe(12);
  expect(times.at(-1)).toBe(12_000);
});
