// @vitest-environment jsdom

import {
  RECORDING_MARK_KIND as WIRE_MARK_KIND,
  type RecordingMark as WireRecordingMark,
} from "@repo/features/recording-wire";
import { RECORDING_MARK_KIND } from "@repo/ui";
import { PICTURE_STATE } from "@repo/ui/picture-read";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { PictureBlock } from "./picture-block.js";
import { toUiRecordingMarks } from "./recording-marks.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function mount(element: React.ReactElement): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(element));

  return host;
}

const VIDEO_DATA_URL = "data:video/webm;base64,GkXfow==";

const SAMPLE_MARKS: readonly WireRecordingMark[] = [
  { kind: WIRE_MARK_KIND.CHAPTER, timeMs: 0, text: "Send invite" },
  { kind: WIRE_MARK_KIND.STEP, timeMs: 0, text: "Open team settings" },
  {
    kind: WIRE_MARK_KIND.STEP,
    timeMs: 600,
    text: "Enter email and submit",
    note: "Shows pending badge",
  },
  { kind: WIRE_MARK_KIND.CHAPTER, timeMs: 1_200, text: "Accept invite" },
  { kind: WIRE_MARK_KIND.STEP, timeMs: 1_200, text: "Click accept link" },
];

describe("toUiRecordingMarks", () => {
  it("maps wire chapter text to UI chapter title and keeps steps intact", () => {
    expect(toUiRecordingMarks(SAMPLE_MARKS)).toEqual([
      { kind: RECORDING_MARK_KIND.CHAPTER, title: "Send invite", timeMs: 0 },
      { kind: RECORDING_MARK_KIND.STEP, text: "Open team settings", timeMs: 0, note: undefined },
      {
        kind: RECORDING_MARK_KIND.STEP,
        text: "Enter email and submit",
        timeMs: 600,
        note: "Shows pending badge",
      },
      { kind: RECORDING_MARK_KIND.CHAPTER, title: "Accept invite", timeMs: 1_200 },
      { kind: RECORDING_MARK_KIND.STEP, text: "Click accept link", timeMs: 1_200, note: undefined },
    ]);
  });

  it("returns empty array when marks are missing or empty", () => {
    expect(toUiRecordingMarks(undefined)).toEqual([]);
    expect(toUiRecordingMarks([])).toEqual([]);
  });
});

describe("PictureBlock chaptered video", () => {
  it("renders plain video without a step rail when no marks are provided", () => {
    const host = mount(
      createElement(PictureBlock, {
        state: { kind: PICTURE_STATE.READY, url: VIDEO_DATA_URL },
        alt: "Unmarked flow",
        caption: undefined,
      }),
    );

    expect(host.querySelector('nav[aria-label="Recording steps"]')).toBeNull();
  });

  it("renders the step rail below the video and moves active step on click", () => {
    const host = mount(
      createElement(PictureBlock, {
        state: { kind: PICTURE_STATE.READY, url: VIDEO_DATA_URL },
        alt: "Invite flow",
        caption: undefined,
        marks: SAMPLE_MARKS,
      }),
    );

    expect(host.querySelector('nav[aria-label="Recording steps"]')).not.toBeNull();
    expect(host.textContent).toContain("Send invite");
    expect(host.textContent).toContain("Accept invite");
    expect(host.textContent).toContain("Shows pending badge");

    const video = host.querySelector("video");
    expect(video).not.toBeNull();

    const buttons = [...host.querySelectorAll("button")];
    const acceptStep = buttons.find((button) => button.textContent?.includes("Click accept link"));
    expect(acceptStep).toBeDefined();
    act(() => acceptStep?.click());

    expect(acceptStep?.getAttribute("aria-current")).toBe("true");
    expect(video?.currentTime).toBe(1.2);
  });
});
