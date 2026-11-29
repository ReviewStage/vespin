// @vitest-environment jsdom

/**
 * new-above.test.ts -- a feed keeps the card the reader reads where it stood as cards land above it, says how many landed in its pill, and goes up to them on the pill's press; a reader at the top sees a card land there, with no pill. jsdom lays nothing out, so each card's height is stood in for.
 */

import assert from "node:assert/strict";
import { act, createElement, type ReactNode, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test, vi } from "vitest";
import "../../testing/resize-observer.js";
import { NewAbovePill, useNewAbove } from "./new-above.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

/** How tall every card stands, and the scroller's view. */
const CARD = 200;
const VIEW = 400;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

/** A rect `top` pixels down the window, `height` tall. */
function rect(top: number, height: number): DOMRect {
  return DOMRect.fromRect({ x: 0, y: top, width: 600, height });
}

/** The feed under test: its cards by key, in a scroller, the pill over it. */
function Feed({ keys }: { keys: readonly string[] }): ReactNode {
  const scroller = useRef<HTMLDivElement>(null);
  const newAbove = useNewAbove({ scroller, keys, narrowing: false });

  return createElement(
    "div",
    null,
    createElement(NewAbovePill, newAbove),
    createElement(
      "div",
      { ref: scroller, "data-scroller": "" },
      createElement(
        "div",
        null,
        keys.map((key) => createElement("div", { key, "data-place-key": key }, key)),
      ),
    ),
  );
}

/** A drawn feed: its scroller, and a way to hand it new keys. */
interface DrawnFeed {
  readonly box: HTMLElement;
  readonly draw: (keys: readonly string[]) => void;
}

/** Draws a feed of `keys`, each card `CARD` tall in a `VIEW`-tall scroller laid out as jsdom will not. */
function drawFeed(keys: readonly string[]): DrawnFeed {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(createElement(Feed, { keys })));
  const box = host.querySelector<HTMLElement>("[data-scroller]") ?? assert.fail("the scroller");
  let top = 0;

  Object.defineProperty(box, "scrollTop", {
    configurable: true,
    get: () => top,
    set: (to: number) => {
      const length = box.querySelectorAll("[data-place-key]").length * CARD;
      top = Math.max(0, Math.min(to, length - VIEW));
    },
  });

  // Note that a card stands where the cards before it put it, less the scroll.
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    if (this === box) return rect(0, VIEW);

    const at = [...box.querySelectorAll("[data-place-key]")].indexOf(this);

    return rect(at * CARD - top, CARD);
  });

  return {
    box,
    draw: (next) => act(() => root.render(createElement(Feed, { keys: next }))),
  };
}

/** Scrolls `box` to `to` and lets it hear the scroll, as the browser does a frame later. */
function scrollTo(box: HTMLElement, to: number): void {
  box.scrollTop = to;
  act(() => {
    box.dispatchEvent(new Event("scroll"));
  });
}

/** The pill's press, by the words it shows; none while no pill stands. */
function pill(): HTMLButtonElement | undefined {
  return [...document.querySelectorAll("button")].find((button) =>
    button.textContent?.includes("new"),
  );
}

test("cards landing above the reader leave the card they read where it stood and are counted in the pill, which goes up to them", () => {
  const feed = drawFeed(["a", "b", "c", "d", "e"]);

  // The reader reads "c", 50px above the top of the view.
  scrollTo(feed.box, 450);
  feed.draw(["new-1", "a", "b", "c", "d", "e"]);
  feed.draw(["new-2", "new-1", "a", "b", "c", "d", "e"]);

  assert.equal(feed.box.scrollTop, 450 + 2 * CARD);
  assert.equal(pill()?.textContent, "2 new");

  act(() => pill()?.click());

  assert.equal(feed.box.scrollTop, 0);
  assert.equal(pill(), undefined);
});

test("a card landing while the reader stands at the top is seen there, with no pill", () => {
  const feed = drawFeed(["a", "b", "c"]);

  feed.draw(["new-1", "a", "b", "c"]);

  assert.equal(feed.box.scrollTop, 0);
  assert.equal(pill(), undefined);
});
