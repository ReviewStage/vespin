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

function drawWithComposer(): HTMLTextAreaElement {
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

  const composer = host.querySelector("textarea");

  if (composer === null) throw new Error("the comment composer was not drawn");

  return composer;
}

test("keys typed into a composer over the video reach it, never the player's shortcuts", () => {
  const composer = drawWithComposer();
  const keys = [" ", "k", "ArrowLeft", "ArrowRight", ",", ".", "<", ">", "Home", "End"];

  const claimed = keys.filter((key) => {
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    act(() => {
      composer.dispatchEvent(event);
    });

    return event.defaultPrevented;
  });

  expect(claimed).toEqual([]);
});
