// @vitest-environment jsdom

import assert from "node:assert/strict";
import { KeptPane } from "@repo/ui";
import { act, createElement, type ReactNode, useRef } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, test, vi } from "vitest";
import { FeedViewReadsProvider, useFeedViewReads, useViewedCard } from "./feed-view-reads.js";

const FEED_HEIGHT = 400;

const SCREEN_HEIGHT = 1000;

const CARD_SHOWN_HEIGHT = 300;

function band(height: number): DOMRectReadOnly {
  const box = { x: 0, y: 0, width: 0, height, top: 0, right: 0, bottom: height, left: 0 };

  return { ...box, toJSON: () => box };
}

class ScreenObserver implements IntersectionObserver {
  readonly root: Element | Document | null;
  readonly rootMargin = "";
  readonly scrollMargin = "";
  readonly thresholds: readonly number[] = [];
  readonly #heard: IntersectionObserverCallback;

  constructor(heard: IntersectionObserverCallback, options?: IntersectionObserverInit) {
    this.#heard = heard;
    this.root = options?.root ?? null;
  }

  observe(target: Element): void {
    const screen = this.root instanceof Element ? FEED_HEIGHT : SCREEN_HEIGHT;

    const entry: IntersectionObserverEntry = {
      target,
      time: 0,
      isIntersecting: true,
      intersectionRatio: 1 / 3,
      boundingClientRect: band(CARD_SHOWN_HEIGHT * 3),
      intersectionRect: band(CARD_SHOWN_HEIGHT),
      rootBounds: band(screen),
    };

    setTimeout(() => this.#heard([entry], this), 0);
  }

  unobserve(): void {}

  disconnect(): void {}

  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }
}

function Card({ id }: { id: string }): ReactNode {
  return createElement("div", { ref: useViewedCard(id) });
}

function Feed({
  shown = true,
  onView,
}: {
  shown?: boolean;
  onView: (key: string) => void;
}): ReactNode {
  const root = useRef<HTMLDivElement | null>(null);

  const reads = useFeedViewReads({
    root,
    shown,
    activityOf: () => undefined,
    onView,
  });

  return createElement(
    "div",
    { ref: root },
    createElement(FeedViewReadsProvider, { value: reads }, createElement(Card, { id: "tall" })),
  );
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

test("A card filling half the feed it stands in is read once it has stood there a second", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("IntersectionObserver", ScreenObserver);
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  const read: string[] = [];
  const root = createRoot(document.body.appendChild(document.createElement("div")));

  await act(async () => {
    root.render(createElement(Feed, { onView: (key: string) => read.push(key) }));
  });
  act(() => vi.advanceTimersByTime(1_400));

  assert.deepEqual(read, ["tall"]);
  act(() => root.unmount());
});

test("The feed runs no timer while it is not looked at, and asks a card for a whole second again after", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("IntersectionObserver", ScreenObserver);
  const focus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  const read: string[] = [];
  const onView = (key: string) => read.push(key);
  const root = createRoot(document.body.appendChild(document.createElement("div")));

  const draw = (pageShown: boolean, shown: boolean) =>
    act(async () => {
      root.render(
        createElement(KeptPane, {
          shown: pageShown,
          children: createElement(Feed, { shown, onView }),
        }),
      );
    });

  const look = (focused: boolean) =>
    act(async () => {
      focus.mockReturnValue(focused);
      window.dispatchEvent(new Event(focused ? "focus" : "blur"));
    });

  const pauses = [
    { away: () => draw(false, true), back: () => draw(true, true) },
    { away: () => draw(true, false), back: () => draw(true, true) },
    { away: () => look(false), back: () => look(true) },
  ];

  await draw(true, true);
  act(() => vi.advanceTimersByTime(600));

  for (const { away, back } of pauses) {
    assert.equal(vi.getTimerCount(), 1);
    await away();
    assert.equal(vi.getTimerCount(), 0);
    act(() => vi.advanceTimersByTime(5_000));
    await back();
    act(() => vi.advanceTimersByTime(800));
    assert.deepEqual(read, []);
  }

  act(() => vi.advanceTimersByTime(200));
  assert.deepEqual(read, ["tall"]);
  act(() => root.unmount());
  assert.equal(vi.getTimerCount(), 0);
});
