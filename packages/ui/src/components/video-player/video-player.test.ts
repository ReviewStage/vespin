// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { VideoPlayer } from "./video-player.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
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
