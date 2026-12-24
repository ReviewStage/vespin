// @vitest-environment jsdom

import { act, createElement, createRef, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { relayout } from "../../testing/resize-observer.js";
import { ScrollArea } from "./scroll-area.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  document.body.replaceChildren();
});

function draw(children: ReactNode) {
  const scroller = createRef<HTMLDivElement>();
  const container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  act(() =>
    root?.render(createElement(ScrollArea, { ref: scroller, role: "log", fade: true, children })),
  );
  const box = scroller.current;
  const bar = container.querySelector('[data-axis="y"]');
  const thumb = bar?.firstElementChild;

  if (box === null || !(bar instanceof HTMLElement) || !(thumb instanceof HTMLElement)) {
    throw new Error("the scroll area drew no scroller or bar");
  }

  const grow = (content: number) => {
    Object.defineProperty(box, "clientHeight", { configurable: true, value: 100 });
    Object.defineProperty(box, "scrollHeight", { configurable: true, value: content });
    Object.defineProperty(bar, "clientHeight", { configurable: true, value: 100 });
    act(() => relayout());
  };

  return { box, bar, thumb, grow };
}

test("a scroll area sizes and moves its thumb and fades only the edges that hide content", () => {
  const { box, thumb, grow } = draw(createElement("p", null, "Rows"));

  const drawn = () => ({
    above: box.style.getPropertyValue("--ui-sa-y-start"),
    below: box.style.getPropertyValue("--ui-sa-y-end"),
    thumb: [thumb.style.height, thumb.style.transform],
  });

  const scrollTo = (top: number) => {
    box.scrollTop = top;
    act(() => void box.dispatchEvent(new Event("scroll")));
  };

  expect(box.getAttribute("role")).toBe("log");
  grow(100);
  expect(drawn()).toMatchObject({ above: "0px", below: "0px" });
  grow(200);
  expect(drawn()).toEqual({
    above: "0px",
    below: "28px",
    thumb: ["50px", "translate3d(0, 0px, 0)"],
  });
  scrollTo(90);
  expect(drawn()).toEqual({
    above: "28px",
    below: "10px",
    thumb: ["50px", "translate3d(0, 45px, 0)"],
  });
  grow(100);
  expect(drawn()).toMatchObject({ above: "0px", below: "0px" });
});

test("a scroll area is a tab stop only while it overflows and holds nothing to focus", () => {
  const words = draw(createElement("p", null, "Rows"));
  words.grow(100);
  expect(words.box.tabIndex).toBe(-1);
  words.grow(300);
  expect(words.box.tabIndex).toBe(0);
  act(() => root?.unmount());

  const buttons = draw(createElement("button", { type: "button" }, "Row"));
  buttons.grow(300);
  expect(buttons.box.tabIndex).toBe(-1);
});

test("a press or a wheel on the bar scrolls the area and reaches its scroller as the reader's own", () => {
  const { box, bar, thumb, grow } = draw(createElement("p", null, "Rows"));
  grow(300);
  const heard: string[] = [];
  box.addEventListener("pointerdown", (event) => heard.push(event.type));
  box.addEventListener("wheel", (event) => heard.push(event.type));
  const scrollBy = vi.fn<(by?: ScrollToOptions | number) => void>();
  box.scrollBy = scrollBy;
  thumb.getBoundingClientRect = () => new DOMRect(0, 40, 10, 20);

  const press = (clientY: number) =>
    bar.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, clientY }));

  press(10);
  press(90);
  bar.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 30 }));
  expect(scrollBy.mock.calls).toEqual([
    [{ top: -90, behavior: "smooth" }],
    [{ top: 90, behavior: "smooth" }],
    [{ left: 0, top: 30, behavior: "instant" }],
  ]);
  expect(heard).toEqual(["pointerdown", "pointerdown", "wheel"]);
});
