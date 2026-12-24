// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { IntegrationBeam } from "./integration-beam.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const CYCLE_START_MS = 400;
const TRAVEL_MS = 1500;

let root: Root;
let see: (isIntersecting: boolean) => void;

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();

  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(heard: (entries: readonly { isIntersecting: boolean }[]) => void) {
        see = (isIntersecting) => act(() => heard([{ isIntersecting }]));
      }
      observe(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
  Object.assign(SVGElement.prototype, {
    getTotalLength: () => 100,
    getPointAtLength: (x: number) => ({ x, y: 0 }),
  });
  Object.assign(HTMLElement.prototype, { animate: () => undefined });

  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() =>
    root.render(
      createElement(IntegrationBeam, {
        left: [{ name: "Claude", logo: null }],
        right: [{ name: "Cursor", logo: null }],
        center: { name: "Vespin", logo: null },
      }),
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  Reflect.deleteProperty(SVGElement.prototype, "getTotalLength");
  Reflect.deleteProperty(SVGElement.prototype, "getPointAtLength");
  Reflect.deleteProperty(HTMLElement.prototype, "animate");
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function tool(name: string): HTMLButtonElement | null {
  return document.querySelector(`button[aria-label^="${name}"]`);
}

function wait(ms: number): void {
  act(() => vi.advanceTimersByTime(ms));
}

test("a press pauses one tool, says so, and the next press reconnects it", () => {
  act(() => tool("Claude")?.click());
  expect(tool("Claude")?.getAttribute("aria-pressed")).toBe("false");
  expect(tool("Cursor")?.getAttribute("aria-pressed")).toBe("true");
  expect(document.querySelector("[aria-live]")?.textContent).toBe(
    "Claude paused. 1 of 2 connected.",
  );

  act(() => tool("Claude")?.click());
  expect(tool("Claude")?.getAttribute("aria-pressed")).toBe("true");
  expect(document.querySelector("[aria-live]")?.textContent).toBe(
    "Claude connected. 2 of 2 connected.",
  );
});

test("the beams sync only while the scene is on screen", () => {
  wait(CYCLE_START_MS + TRAVEL_MS + 100);
  expect(document.body.textContent).not.toContain("Syncing…");

  see(true);
  wait(CYCLE_START_MS + TRAVEL_MS + 100);
  expect(document.body.textContent).toContain("Syncing…");

  see(false);
  expect(document.body.textContent).toContain("2 connected");
});
