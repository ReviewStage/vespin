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

function drawn(rects: number): void {
  // SAFETY: useNearView reads only the list's length to learn whether the element is drawn.
  const list = { length: rects } as DOMRectList;

  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue(list);
}

function Card({ held }: { held: boolean }): React.JSX.Element {
  const [place, { near, height }] = useNearView(() => held);

  return createElement("div", { ref: place }, `${near ? "near" : "far"} ${String(height)}`);
}

function mount(held: boolean): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(createElement(Card, { held })));

  return host;
}

function reported(near: boolean, height: number): void {
  act(() => report(near, height));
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
      constructor(
        heard: (
          entries: readonly { isIntersecting: boolean; boundingClientRect: DOMRect }[],
        ) => void,
      ) {
        report = (near, height) =>
          heard([{ isIntersecting: near, boundingClientRect: new DOMRect(0, 0, 0, height) }]);
      }

      observe(): void {}
      disconnect(): void {}
    },
  );
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("a card that leaves the view keeps the height it stood at, and is near again once back", () => {
  drawn(1);
  const card = mount(false);

  reported(false, 240);
  expect(card.textContent).toBe("far 240");

  reported(true, 240);
  expect(card.textContent).toBe("near 240");
});

test("a held card stays near while it is out of view", () => {
  drawn(1);
  const card = mount(true);

  reported(true, 240);
  reported(false, 240);

  expect(card.textContent).toBe("near undefined");
});

test("a card that is not drawn, under a hidden page, is never judged far", () => {
  drawn(0);
  const card = mount(false);

  reported(true, 240);
  reported(false, 0);

  expect(card.textContent).toBe("far undefined");
});
