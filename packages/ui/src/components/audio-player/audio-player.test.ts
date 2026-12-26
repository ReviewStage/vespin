// @vitest-environment jsdom

import { act, createElement } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { mount } from "../../testing/mount.js";
import { InlineSoundClip } from "./sound-clip-player.js";

afterEach(() => vi.restoreAllMocks());

test("a clip's buttons seek within its length and mute it", () => {
  Object.assign(URL, { createObjectURL: () => "blob:clip", revokeObjectURL: () => undefined });
  vi.spyOn(HTMLMediaElement.prototype, "duration", "get").mockReturnValue(15);

  const host = mount(
    createElement(InlineSoundClip, { dataUrl: "data:audio/wav;base64,AAAA", label: "Tone" }),
  );

  const audio = host.querySelector("audio");

  const press = (name: string) =>
    act(() => host.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)?.click());

  press("Forward 10 seconds");
  expect(audio?.currentTime).toBe(10);
  press("Forward 10 seconds");
  expect(audio?.currentTime).toBe(15);
  press("Back 10 seconds");
  expect(audio?.currentTime).toBe(5);

  press("Mute");
  expect(audio?.muted).toBe(true);
  press("Unmute");
  expect(audio?.muted).toBe(false);
});
