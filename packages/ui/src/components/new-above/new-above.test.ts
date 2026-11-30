// @vitest-environment jsdom

/**
 * new-above.test.ts -- a feed keeps the card the reader reads where it stood as cards land above it, says how many landed in its pill, and goes up to them on the pill's press; a reader at the top sees a card land there, with no pill. jsdom lays nothing out, so each card's height is stood in for.
 */

import assert from "node:assert/strict";
import { act, createElement, type ReactNode, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test, vi } from "vitest";
import { relayout } from "../../testing/resize-observer.js";
import { NEW_ITEMS_TOWARD, NewItemsPill, useNewAbove } from "./new-above.js";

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

/** No card holds parts. */
const NO_PARTS: ReadonlyMap<string, readonly string[]> = new Map();

/** The feed under test: its cards by key, each holding its parts where `parts` names some, in a scroller, the pill over it. */
function Feed({
  keys,
  parts,
}: {
  keys: readonly string[];
  parts: ReadonlyMap<string, readonly string[]>;
}): ReactNode {
  const scroller = useRef<HTMLDivElement>(null);
  const newAbove = useNewAbove({ scroller, keys, narrowing: false });

  return createElement(
    "div",
    null,
    createElement(NewItemsPill, { toward: NEW_ITEMS_TOWARD.UP, ...newAbove }),
    createElement(
      "div",
      { ref: scroller, "data-scroller": "" },
      createElement(
        "div",
        null,
        keys.map((key) =>
          createElement(
            "div",
            { key, "data-place-key": key },
            (parts.get(key) ?? []).map((part) =>
              createElement("div", { key: part, "data-place-part": part }, part),
            ),
          ),
        ),
      ),
    ),
  );
}

/** A drawn feed: its scroller, each card's height by its key, a way to hand it new keys, and a card's box by its key. */
interface DrawnFeed {
  readonly box: HTMLElement;
  readonly heights: Map<string, number>;
  readonly draw: (keys: readonly string[]) => void;
  readonly card: (key: string) => HTMLElement;
}

/** Draws a feed of `keys`, each card `CARD` tall unless `heights` says otherwise, or as tall as its `parts` stand one under another, each `heights` says, in a `VIEW`-tall scroller laid out as jsdom will not. */
function drawFeed(
  keys: readonly string[],
  parts: ReadonlyMap<string, readonly string[]> = NO_PARTS,
): DrawnFeed {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(createElement(Feed, { keys, parts })));
  const box = host.querySelector<HTMLElement>("[data-scroller]") ?? assert.fail("the scroller");
  const heights = new Map<string, number>();
  const cards = () => [...box.querySelectorAll<HTMLElement>("[data-place-key]")];

  const partsOf = (card: HTMLElement) => [
    ...card.querySelectorAll<HTMLElement>("[data-place-part]"),
  ];

  const partHeight = (part: HTMLElement) => heights.get(part.dataset.placePart ?? "") ?? 0;

  const height = (card: HTMLElement) =>
    partsOf(card).length > 0
      ? partsOf(card).reduce((sum, part) => sum + partHeight(part), 0)
      : (heights.get(card.dataset.placeKey ?? "") ?? CARD);

  let top = 0;

  Object.defineProperty(box, "scrollTop", {
    configurable: true,
    get: () => top,
    set: (to: number) => {
      const length = cards().reduce((sum, card) => sum + height(card), 0);
      top = Math.max(0, Math.min(to, length - VIEW));
    },
  });

  // Note that a card stands where the cards before it put it, less the scroll.
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    if (this === box) return rect(0, VIEW);

    const card = this.closest<HTMLElement>("[data-place-key]") ?? assert.fail("a card");

    const cardTop = cards()
      .slice(0, cards().indexOf(card))
      .reduce((sum, each) => sum + height(each), 0);

    if (this === card) return rect(cardTop - top, height(card));

    // Note that a part stands where the parts before it in its card put it.
    const before = partsOf(card).slice(0, partsOf(card).indexOf(this));

    return rect(
      before.reduce((sum, part) => sum + partHeight(part), cardTop) - top,
      partHeight(this),
    );
  });

  return {
    box,
    heights,
    draw: (next) => act(() => root.render(createElement(Feed, { keys: next, parts }))),
    card: (key) => cards().find((card) => card.dataset.placeKey === key) ?? assert.fail(key),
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

test("a card above growing as one below lets its box go, the whole the same height, leaves the card read where it stood", () => {
  const feed = drawFeed(["a", "b", "c", "d", "e"]);

  // The reader reads "c", 50px above the top of the view; "a" grows by 88px as "e" shrinks by as much.
  scrollTo(feed.box, 450);
  feed.heights.set("a", CARD + 88);
  feed.heights.set("e", CARD - 88);
  act(() => relayout([feed.card("a"), feed.card("e")]));

  assert.equal(feed.box.scrollTop, 450 + 88);
});

test("a card landing while the reader stands at the top is seen there, with no pill", () => {
  const feed = drawFeed(["a", "b", "c"]);

  feed.draw(["new-1", "a", "b", "c"]);

  assert.equal(feed.box.scrollTop, 0);
  assert.equal(pill(), undefined);
});

test("a reply laid in above the part of a card the reader reads, its top above the view, leaves that part where it stood", () => {
  // "b" holds its message and its box, 150px each; the reader reads its box, the message above the view.
  const feed = drawFeed(["a", "b", "c", "d"], new Map([["b", ["b-message", "b-box"]]]));

  feed.heights.set("b-message", 150);
  feed.heights.set("b-box", 150);
  scrollTo(feed.box, CARD + 160);

  // A reply 60px tall lands between them, above the box.
  feed.heights.set("b-message", 210);
  act(() => relayout([feed.card("b")]));

  assert.equal(feed.box.scrollTop, CARD + 160 + 60);
});
