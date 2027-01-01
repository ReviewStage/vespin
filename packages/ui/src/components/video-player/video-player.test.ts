// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { VideoPlayer } from "./video-player.js";

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
  document.documentElement.removeAttribute("data-ui-room");
  vi.restoreAllMocks();
});

interface DrawnPlayer {
  readonly composer: HTMLTextAreaElement;
  readonly scrubber: HTMLInputElement;
}

function drawWithComposer(): DrawnPlayer {
  Object.assign(URL, { createObjectURL: () => "blob:video", revokeObjectURL: () => undefined });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockReturnValue(undefined);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);

  act(() =>
    root.render(
      createElement(VideoPlayer, {
        hasSound: () => false,
        dataUrl: "data:video/webm;base64,AAAA",
        label: "Recording",
        overlay: () => createElement("textarea", { "aria-label": "Comment" }),
      }),
    ),
  );

  act(() => {
    host.querySelector("video")?.dispatchEvent(new Event("loadedmetadata"));
  });

  const composer = host.querySelector("textarea");
  const scrubber = host.querySelector<HTMLInputElement>('input[type="range"]');

  if (composer === null || scrubber === null)
    throw new Error("the composer or scrubber was not drawn");

  return { composer, scrubber };
}

function claimedOn(target: HTMLElement, keys: readonly string[]): string[] {
  return keys.filter((key) => {
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    act(() => {
      target.dispatchEvent(event);
    });

    return event.defaultPrevented;
  });
}

test("keys typed into a composer over the video reach it, while the focused scrubber still answers the player's shortcuts", () => {
  const { composer, scrubber } = drawWithComposer();
  const keys = [" ", "k", "ArrowLeft", "ArrowRight", ",", ".", "<", ">", "Home", "End"];

  expect(claimedOn(composer, keys)).toEqual([]);
  expect(claimedOn(scrubber, ["k", ",", "<"])).toEqual(["k", ",", "<"]);
});

function speedButton(): HTMLButtonElement {
  const button = document.querySelector<HTMLButtonElement>('button[aria-label^="Playback speed"]');

  if (button === null) throw new Error("the speed button was not drawn");

  return button;
}

function speedItems(): HTMLElement[] {
  return [
    ...document.querySelectorAll<HTMLElement>(
      '[role="menu"][aria-label="Playback speed"] [role="menuitemcheckbox"]',
    ),
  ];
}

function chosenSpeeds(): (string | null)[] {
  return speedItems()
    .filter((item) => item.getAttribute("aria-checked") === "true")
    .map((item) => item.textContent);
}

test("the speed button opens a menu of every speed, fastest first, and choosing one sets the video's rate and the button's label", () => {
  drawWithComposer();
  const video = document.querySelector("video");
  expect(speedButton().getAttribute("aria-haspopup")).toBe("menu");

  act(() => speedButton().click());

  expect(speedButton().getAttribute("aria-expanded")).toBe("true");
  expect(speedItems().map((item) => item.textContent)).toEqual([
    "2×",
    "1.75×",
    "1.5×",
    "1.25×",
    "1×",
    "0.75×",
    "0.5×",
  ]);
  expect(chosenSpeeds()).toEqual(["1×"]);
  expect(document.activeElement?.textContent).toBe("1×");

  act(() => {
    speedItems()
      .find((item) => item.textContent === "1.75×")
      ?.click();
  });
  act(() => {
    video?.dispatchEvent(new Event("ratechange"));
  });

  expect(video?.playbackRate).toBe(1.75);
  expect(speedButton().textContent).toBe("1.75×");
  expect(speedButton().getAttribute("aria-label")).toBe("Playback speed: 1.75×");
  expect(speedButton().getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(speedButton());

  act(() => speedButton().click());
  expect(chosenSpeeds()).toEqual(["1.75×"]);
});

test("keys pressed in the speed menu move through it and leave the video alone", () => {
  drawWithComposer();
  const video = document.querySelector("video");

  if (video === null) throw new Error("the video was not drawn");
  video.currentTime = 3;
  act(() => speedButton().click());

  const press = (key: string) => {
    const focused = document.activeElement;

    if (!(focused instanceof HTMLElement)) throw new Error("nothing holds the focus");
    claimedOn(focused, [key]);
  };

  press("End");
  expect(document.activeElement?.textContent).toBe("0.5×");
  press("Home");
  expect(document.activeElement?.textContent).toBe("2×");
  press("ArrowDown");
  expect(document.activeElement?.textContent).toBe("1.75×");

  for (const key of [".", ">", "k"]) press(key);
  expect(video.currentTime).toBe(3);
  expect(video.playbackRate).toBe(1);
  expect(video.play).not.toHaveBeenCalled();

  press("Escape");
  expect(speedButton().getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(speedButton());
});

test("a key pressed on the speed sheet around its rows leaves the video alone", () => {
  document.documentElement.setAttribute("data-ui-room", "narrow");
  drawWithComposer();
  const video = document.querySelector("video");
  act(() => speedButton().click());
  const sheet = document.querySelector<HTMLElement>(".ui-dialog");

  if (video === null || sheet === null) throw new Error("the video or its sheet was not drawn");
  expect(sheet.querySelector('[role="menu"]')).not.toBeNull();
  claimedOn(sheet, ["k", ">"]);

  expect(video.play).not.toHaveBeenCalled();
  expect(video.playbackRate).toBe(1);
});
