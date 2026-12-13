import {
  BROWSER_LIVE_CLIENT,
  BROWSER_LIVE_SERVER,
  BROWSER_VIEWPORT_PRESET,
  BROWSER_VIEWPORT_PRESET_SIZE,
} from "@repo/features/browser-live-wire";
import { Effect, Fiber, Stream } from "effect";
import { describe, expect, test } from "vitest";
import {
  type BrowserLiveListener,
  CLOUD_BROWSER_PHASE,
  cloudBrowserLive,
} from "./cloud-browser-live.js";
import { viewportPresetOf } from "./cloud-browser-pane.js";

describe("cloud browser viewport presets", () => {
  test("viewportPresetOf matches desktop, tablet, and phone frame dimensions", () => {
    expect(viewportPresetOf(undefined)).toBeUndefined();
    expect(viewportPresetOf(BROWSER_VIEWPORT_PRESET_SIZE[BROWSER_VIEWPORT_PRESET.DESKTOP])).toBe(
      BROWSER_VIEWPORT_PRESET.DESKTOP,
    );
    expect(viewportPresetOf(BROWSER_VIEWPORT_PRESET_SIZE[BROWSER_VIEWPORT_PRESET.TABLET])).toBe(
      BROWSER_VIEWPORT_PRESET.TABLET,
    );
    expect(viewportPresetOf(BROWSER_VIEWPORT_PRESET_SIZE[BROWSER_VIEWPORT_PRESET.PHONE])).toBe(
      BROWSER_VIEWPORT_PRESET.PHONE,
    );
    expect(viewportPresetOf({ width: 999, height: 777 })).toBeUndefined();
  });

  test("cloudBrowserLive sends viewport-preset messages over the live socket", async () => {
    const sent: string[] = [];
    let activeListener: BrowserLiveListener | undefined;

    const live = cloudBrowserLive({
      open: (_target, listener) => {
        activeListener = listener;

        return {
          send: (text) => void sent.push(text),
          close: () => undefined,
        };
      },
      target: { agentId: "agent-1", tabId: "tab-1" },
      viewport: () => ({ width: 800, height: 600 }),
      onFrame: () => undefined,
      onInspected: () => undefined,
      onPicked: () => undefined,
    });

    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const fiber = yield* Effect.forkChild(Stream.runForEach(live.views, () => Effect.void));

          for (let step = 0; step < 50 && activeListener === undefined; step += 1) {
            yield* Effect.yieldNow;
          }

          activeListener?.message(
            JSON.stringify({
              type: BROWSER_LIVE_SERVER.PAGE,
              address: "https://example.test",
              title: "Example",
              loading: false,
            }),
          );
          yield* Effect.yieldNow;

          live.setViewportPreset(BROWSER_VIEWPORT_PRESET.PHONE);
          live.setViewportPreset(BROWSER_VIEWPORT_PRESET.TABLET);
          live.setViewportPreset(BROWSER_VIEWPORT_PRESET.DESKTOP);

          yield* Fiber.interrupt(fiber);
        }),
      ),
    );

    const parsed = sent.map((text) => JSON.parse(text));

    const presets = parsed.filter(
      (message) => message.type === BROWSER_LIVE_CLIENT.VIEWPORT_PRESET,
    );

    expect(presets).toEqual([
      { type: BROWSER_LIVE_CLIENT.VIEWPORT_PRESET, preset: BROWSER_VIEWPORT_PRESET.PHONE },
      { type: BROWSER_LIVE_CLIENT.VIEWPORT_PRESET, preset: BROWSER_VIEWPORT_PRESET.TABLET },
      { type: BROWSER_LIVE_CLIENT.VIEWPORT_PRESET, preset: BROWSER_VIEWPORT_PRESET.DESKTOP },
    ]);
    expect(CLOUD_BROWSER_PHASE.LIVE).toBe("live");
  });
});
