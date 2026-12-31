// @vitest-environment jsdom

import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "../../testing/mount.js";
import { BeforeAfterPlayer, type ComparedMarks } from "./before-after-player.js";
import { VIDEO_PLAYER_PLACE } from "./video-player.js";

const SAMPLE_VIDEO_DATA_URL = "data:video/mp4;base64,AAAAIGZ0eXBpc29tAAACAGlzb21pc28y";

const OPEN_INVITE = { text: "Open invite", timeMs: 0 };

const MARKS: ComparedMarks = {
  chapters: [OPEN_INVITE],
  groups: [
    {
      key: "0",
      chapter: OPEN_INVITE,
      steps: [
        {
          index: 0,
          text: "Open expired invite link",
          timeMs: 0,
          beforeTimeMs: 0,
          afterTimeMs: 0,
          before: { kind: "no-note", text: "—" },
          after: { kind: "no-note", text: "—" },
        },
        {
          index: 1,
          text: "Click Accept invite",
          timeMs: 1_200,
          beforeTimeMs: 1_400,
          afterTimeMs: 1_200,
          before: { kind: "note", text: "This invite has expired" },
          after: { kind: "note", text: "Hunter Park joined Acme" },
        },
      ],
    },
  ],
};

describe("BeforeAfterPlayer", () => {
  beforeEach(() => {
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:mock-video");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders both sides, the Before vs After step table, and seeks both videos in lockstep", () => {
    const host = mount(
      createElement(BeforeAfterPlayer, {
        beforeDataUrl: SAMPLE_VIDEO_DATA_URL,
        afterDataUrl: SAMPLE_VIDEO_DATA_URL,
        label: "Invite acceptance flow",
        beforeLabel: "main",
        afterLabel: "this PR",
        marks: MARKS,
        place: VIDEO_PLAYER_PLACE.VIEWER,
      }),
    );

    const beforeVideo = host.querySelector<HTMLVideoElement>(
      'video[aria-label="Before · main: Invite acceptance flow"]',
    );

    const afterVideo = host.querySelector<HTMLVideoElement>(
      'video[aria-label="After · this PR: Invite acceptance flow"]',
    );

    expect(beforeVideo).toBeInstanceOf(HTMLVideoElement);
    expect(afterVideo).toBeInstanceOf(HTMLVideoElement);
    expect(host.textContent).toContain("This invite has expired");
    expect(host.textContent).toContain("Hunter Park joined Acme");

    const buttons = [...host.querySelectorAll("button")];

    const stepButton = buttons.find((button) =>
      button.textContent?.includes("Click Accept invite"),
    );

    expect(stepButton).toBeDefined();

    act(() => {
      stepButton?.click();
    });

    expect(beforeVideo?.currentTime).toBeCloseTo(1.4, 2);
    expect(afterVideo?.currentTime).toBeCloseTo(1.2, 2);
    expect(stepButton?.getAttribute("aria-current")).toBe("step");
  });

  it("hides the full step table inline and calls onExpand when expand is clicked", () => {
    const onExpand = vi.fn();

    const host = mount(
      createElement(BeforeAfterPlayer, {
        beforeDataUrl: SAMPLE_VIDEO_DATA_URL,
        afterDataUrl: SAMPLE_VIDEO_DATA_URL,
        label: "Invite acceptance flow",
        beforeLabel: "Before",
        afterLabel: "After",
        marks: MARKS,
        place: VIDEO_PLAYER_PLACE.INLINE,
        onExpand,
      }),
    );

    expect(host.querySelector('section[aria-label="Before and after steps"]')).toBeNull();

    const expandButton = host.querySelector<HTMLButtonElement>('button[aria-label="Expand"]');

    expect(expandButton).not.toBeNull();

    act(() => {
      expandButton?.click();
    });

    expect(onExpand).toHaveBeenCalledTimes(1);
  });

  it("plays both videos at the speed chosen from the menu", () => {
    const host = mount(
      createElement(BeforeAfterPlayer, {
        beforeDataUrl: SAMPLE_VIDEO_DATA_URL,
        afterDataUrl: SAMPLE_VIDEO_DATA_URL,
        label: "Invite acceptance flow",
        beforeLabel: "Before",
        afterLabel: "After",
        marks: MARKS,
      }),
    );

    const button = host.querySelector<HTMLButtonElement>('button[aria-label^="Playback speed"]');
    act(() => button?.click());

    const choice = [...document.querySelectorAll<HTMLElement>('[role="menuitemcheckbox"]')].find(
      (item) => item.textContent === "1.5×",
    );

    act(() => choice?.click());

    expect([...host.querySelectorAll("video")].map((video) => video.playbackRate)).toEqual([
      1.5, 1.5,
    ]);
    expect(button?.textContent).toBe("1.5×");
  });

  it("starts playing in the viewer like a single video, and waits for a press inline", () => {
    const props = {
      beforeDataUrl: SAMPLE_VIDEO_DATA_URL,
      afterDataUrl: SAMPLE_VIDEO_DATA_URL,
      label: "Invite acceptance flow",
      beforeLabel: "Before",
      afterLabel: "After",
      marks: { chapters: [], groups: [] },
    };

    const viewer = mount(
      createElement(BeforeAfterPlayer, { ...props, place: VIDEO_PLAYER_PLACE.VIEWER }),
    );

    const viewerVideos = [...viewer.querySelectorAll("video")];

    expect(viewerVideos.map((video) => video.autoplay)).toEqual([true, true]);

    act(() => {
      viewerVideos[1]?.dispatchEvent(new Event("play"));
    });

    expect(viewer.querySelector('button[aria-label="Pause"]')).not.toBeNull();

    const inline = mount(
      createElement(BeforeAfterPlayer, { ...props, place: VIDEO_PLAYER_PLACE.INLINE }),
    );

    expect([...inline.querySelectorAll("video")].map((video) => video.autoplay)).toEqual([
      false,
      false,
    ]);
  });

  it("keeps advancing the shared clock from the active clip when the longer clip finishes first", () => {
    const host = mount(
      createElement(BeforeAfterPlayer, {
        beforeDataUrl: SAMPLE_VIDEO_DATA_URL,
        afterDataUrl: SAMPLE_VIDEO_DATA_URL,
        label: "Invite acceptance flow",
        beforeLabel: "main",
        afterLabel: "this PR",
        marks: MARKS,
        place: VIDEO_PLAYER_PLACE.VIEWER,
      }),
    );

    const beforeVideo = host.querySelector<HTMLVideoElement>(
      'video[aria-label="Before · main: Invite acceptance flow"]',
    );

    const afterVideo = host.querySelector<HTMLVideoElement>(
      'video[aria-label="After · this PR: Invite acceptance flow"]',
    );

    expect(beforeVideo).not.toBeNull();
    expect(afterVideo).not.toBeNull();

    if (beforeVideo === null || afterVideo === null) return;

    Object.defineProperty(beforeVideo, "duration", { value: 8, configurable: true });
    Object.defineProperty(afterVideo, "duration", { value: 10, configurable: true });
    Object.defineProperty(beforeVideo, "paused", { value: false, configurable: true });
    Object.defineProperty(beforeVideo, "ended", { value: false, configurable: true });
    Object.defineProperty(afterVideo, "paused", { value: true, configurable: true });
    Object.defineProperty(afterVideo, "ended", { value: true, configurable: true });
    beforeVideo.currentTime = 3;
    afterVideo.currentTime = 10;

    act(() => {
      beforeVideo.dispatchEvent(new Event("timeupdate"));
    });

    expect(host.textContent).toContain("0:03 / 0:10");
  });
});
