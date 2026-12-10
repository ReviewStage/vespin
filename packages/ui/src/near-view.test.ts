// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useNearView } from "./near-view.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

let report: (near: boolean, height: number) => void = () => undefined;

let holding = false;

const held = () => holding;

function drawn(rects: number): void {
  // SAFETY: useNearView reads only the list's length to learn whether the element is drawn.
  const list = { length: rects } as DOMRectList;

  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue(list);
}

function Card(): React.JSX.Element {
  const [place, { near, height }] = useNearView(held);

  return createElement("div", { ref: place }, `${near ? "near" : "far"} ${String(height)}`);
}

function mount(hold: boolean): HTMLElement {
  holding = hold;
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(createElement(Card)));

  return host;
}

function reported(near: boolean, height: number): void {
  act(() => report(near, height));
}

function standingAt(top: number, height: number): void {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, top, 100, height),
  );
}

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );

  vi.stubGlobal(
    "IntersectionObserver",
    class {
      delivered: boolean | undefined = undefined;
      watching = false;

      constructor(
        heard: (
          entries: readonly { isIntersecting: boolean; boundingClientRect: DOMRect }[],
        ) => void,
      ) {
        report = (near, height) => {
          if (!this.watching || this.delivered === near) return;
          this.delivered = near;
          heard([{ isIntersecting: near, boundingClientRect: new DOMRect(0, 0, 0, height) }]);
        };
      }

      observe(): void {
        if (this.watching) return;
        this.watching = true;
        this.delivered = undefined;
      }

      unobserve(): void {
        this.watching = false;
      }

      disconnect(): void {
        this.watching = false;
      }
    },
  );
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("a card standing in view is near from its first frame", () => {
  drawn(1);
  standingAt(0, 240);

  expect(mount(false).textContent).toBe("near undefined");
});

test("a card that leaves the view keeps the height it stood at, and is near again once back", () => {
  drawn(1);
  standingAt(9000, 240);
  const card = mount(false);

  reported(false, 240);
  expect(card.textContent).toBe("far 240");

  reported(true, 240);
  expect(card.textContent).toBe("near 240");
});

test("a held card stays near while it is out of view, and goes far once focus leaves it", () => {
  drawn(1);
  standingAt(0, 240);
  const card = mount(true);

  standingAt(9000, 240);
  reported(false, 240);
  expect(card.textContent).toBe("near undefined");

  holding = false;
  act(() => card.firstElementChild?.dispatchEvent(new FocusEvent("focusout")));
  reported(false, 240);
  expect(card.textContent).toBe("far 240");
});

test("a card that focus leaves while the feed stands elsewhere for a moment is near once the view says so", () => {
  drawn(1);
  standingAt(0, 240);
  const card = mount(true);
  reported(true, 240);

  holding = false;
  standingAt(9000, 240);
  act(() => card.firstElementChild?.dispatchEvent(new FocusEvent("focusout")));
  standingAt(0, 240);
  reported(true, 240);

  expect(card.textContent).toBe("near undefined");
});

test("a card that is not drawn, under a hidden page, is never judged far", () => {
  drawn(0);
  const card = mount(false);

  reported(true, 240);
  reported(false, 0);

  expect(card.textContent).toBe("far undefined");
});
