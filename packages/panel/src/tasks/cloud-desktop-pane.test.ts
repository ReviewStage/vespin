import { it } from "@effect/vitest";
import {
  BROWSER_LIVE_SERVER,
  type BrowserLiveServerMessage,
} from "@repo/features/browser-live-wire";
import { Duration, Effect, Fiber, Stream } from "effect";
import { TestClock } from "effect/testing";
import { describe, expect } from "vitest";
import {
  type BrowserLiveListener,
  type CloudBrowserView,
  cloudBrowserLive,
} from "./cloud-browser-live.js";
import { DESKTOP_WORDS, desktopNoticeOf } from "./cloud-desktop-pane.js";

const FRAME: BrowserLiveServerMessage = {
  type: BROWSER_LIVE_SERVER.FRAME,
  data: "",
  pageWidth: 1280,
  pageHeight: 800,
};

const DROPPED_CODE = 1006;

describe("cloud desktop notice", () => {
  it.effect(
    "says nothing is open while the desktop shows only its taskbar, steps aside for a window, and forgets it across a reconnect",
    () =>
      Effect.gen(function* () {
        let listener: BrowserLiveListener | undefined;
        let opens = 0;
        const views: CloudBrowserView[] = [];

        const live = cloudBrowserLive({
          open: (_target, opened) => {
            listener = opened;
            opens += 1;

            return { send: () => undefined, close: () => undefined };
          },
          target: { agentId: "agent-1", tabId: "desktop" },
          viewport: () => ({ width: 1280, height: 800 }),
          onFrame: () => undefined,
          onInspected: () => undefined,
          onPicked: () => undefined,
        });

        const fiber = yield* Effect.forkChild(
          Stream.runForEach(live.views, (view) => Effect.sync(() => void views.push(view))),
        );

        for (let step = 0; step < 50 && listener === undefined; step += 1) {
          yield* Effect.yieldNow;
        }

        const hear = (message: BrowserLiveServerMessage) =>
          Effect.gen(function* () {
            listener?.message(JSON.stringify(message));

            for (let step = 0; step < 5; step += 1) yield* Effect.yieldNow;
          });

        const notice = () => {
          const view = views.at(-1);

          return view === undefined ? undefined : desktopNoticeOf(view);
        };

        yield* hear(FRAME);
        expect(notice()).toBeUndefined();

        yield* hear({ type: BROWSER_LIVE_SERVER.DESKTOP, empty: true });
        expect(notice()).toEqual({ waiting: false, words: DESKTOP_WORDS.EMPTY });

        yield* hear({ type: BROWSER_LIVE_SERVER.DESKTOP, empty: false });
        expect(notice()).toBeUndefined();

        yield* hear({ type: BROWSER_LIVE_SERVER.DESKTOP, empty: true });
        listener?.closed(DROPPED_CODE);
        yield* TestClock.adjust(Duration.seconds(1));

        for (let step = 0; step < 50 && opens < 2; step += 1) yield* Effect.yieldNow;

        yield* hear(FRAME);
        expect(opens).toBe(2);
        expect(notice()).toBeUndefined();

        yield* Fiber.interrupt(fiber);
      }),
  );
});
