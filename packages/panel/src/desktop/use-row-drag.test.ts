// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type DropWrite, useRowDrag } from "./use-row-drag.js";

const ROW_HEIGHT = 20;

let root: Root | undefined;

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    const at = this.tagName === "LI" ? [...(this.parentElement?.children ?? [])].indexOf(this) : 0;

    return new DOMRect(0, at * ROW_HEIGHT, 100, ROW_HEIGHT);
  });
  HTMLElement.prototype.setPointerCapture = () => undefined;
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function drawnList(sent: Promise<void>) {
  const place = document.body.appendChild(document.createElement("div"));
  const onMove = vi.fn((): DropWrite => sent);

  function List({ names }: { names: readonly string[] }): React.JSX.Element {
    const onPointerDown = useRowDrag(onMove);

    return createElement(
      "ul",
      { onPointerDown },
      names.map((name) => createElement("li", { key: name }, name)),
    );
  }

  const made = createRoot(place);
  root = made;

  const draw = (names: readonly string[]) =>
    act(async () => made.render(createElement(List, { names })));

  const rows = () => [...place.querySelectorAll("li")];

  return {
    draw,
    onMove,
    names: () => rows().map((row) => row.textContent),
    aside: () => rows().map((row) => row.style.transform !== ""),
    carried: () => document.querySelector("[data-carried]") !== null,
  };
}

const pointer = (type: string, clientY: number) =>
  new MouseEvent(type, { bubbles: true, button: 0, clientX: 5, clientY });

async function dragFirstPast(place: number): Promise<void> {
  const row = document.querySelector("li");
  await act(async () => {
    row?.dispatchEvent(pointer("pointerdown", 5));
    window.dispatchEvent(pointer("pointermove", place * ROW_HEIGHT + 5));
    window.dispatchEvent(pointer("pointerup", place * ROW_HEIGHT + 5));
  });
}

test("a dropped row stands where it was dropped until its list is drawn in the new order", async () => {
  const answer = Promise.withResolvers<void>();
  const list = drawnList(answer.promise);
  await list.draw(["a", "b", "c"]);
  await dragFirstPast(1);

  expect(list.onMove).toHaveBeenCalledWith(0, 1);
  expect([list.names(), list.aside(), list.carried()]).toEqual([
    ["a", "b", "c"],
    [true, true, false],
    true,
  ]);

  await list.draw(["b", "a", "c"]);
  expect([list.names(), list.aside(), list.carried()]).toEqual([
    ["b", "a", "c"],
    [false, false, false],
    false,
  ]);
});

test("a dropped row whose move is refused goes back once the refusal is heard", async () => {
  const answer = Promise.withResolvers<void>();
  const list = drawnList(answer.promise);
  await list.draw(["a", "b", "c"]);
  await dragFirstPast(1);
  expect(list.aside()).toEqual([true, true, false]);

  await act(async () => answer.reject(new Error("refused")));
  expect([list.names(), list.aside(), list.carried()]).toEqual([
    ["a", "b", "c"],
    [false, false, false],
    false,
  ]);
});
