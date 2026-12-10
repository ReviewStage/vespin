// @vitest-environment jsdom

import assert from "node:assert/strict";
import { ScrollPlacesContext, usePlaceKept } from "@repo/ui";
import { relayout } from "@repo/ui/testing/resize-observer";
import { createMemoryHistory, type RouterHistory } from "@tanstack/react-router";
import { act, createElement, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test, vi } from "vitest";
import { DocumentPlaces, PANEL_SCROLL } from "./scroll-kept.js";

const atTop = () => 0;

const noRenders = () => () => {};

class Scroller {
  top = 0;
  room = 0;

  constructor(readonly box: HTMLElement) {
    Object.defineProperty(box, "scrollTop", {
      configurable: true,
      get: () => this.top,
      set: (asked: number) => {
        this.top = Math.max(0, Math.min(asked, this.room));
      },
    });
  }

  scrollBy(reader: number): void {
    this.top = Math.max(0, Math.min(reader, this.room));
    this.box.dispatchEvent(new Event("scroll"));
  }

  grow(room: number): void {
    this.room = room;
    act(() => relayout());
  }
}

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  vi.useRealTimers();
});

function Kept({
  name,
  document,
  onBox,
}: {
  name: string;
  document: string;
  onBox: (box: HTMLElement) => void;
}): React.JSX.Element {
  const scroller = useRef<HTMLDivElement | null>(null);
  usePlaceKept(scroller, name, document);

  return createElement(
    "div",
    {
      ref: (box: HTMLDivElement | null) => {
        scroller.current = box;

        if (box !== null) onBox(box);
      },
    },
    createElement("div"),
  );
}

function drawn(history: RouterHistory) {
  const places = new DocumentPlaces(history);
  const rendered = new Set<() => void>();

  const stop = places.follow((heard) => {
    rendered.add(heard);

    return () => rendered.delete(heard);
  });

  const root = createRoot(document.createElement("div"));
  roots.push(root);
  let scroller: Scroller | undefined;

  const show = (shown: boolean) =>
    act(() =>
      root.render(
        createElement(
          ScrollPlacesContext,
          { value: places },
          shown
            ? createElement(Kept, {
                name: PANEL_SCROLL.DESCRIPTION,
                document: "task-7",
                onBox: (box) => {
                  if (scroller?.box !== box) scroller = new Scroller(box);
                },
              })
            : null,
        ),
      ),
    );

  const render = () =>
    act(() => {
      for (const heard of rendered) heard();
    });

  const shown = () => {
    assert.ok(scroller !== undefined);

    return scroller;
  };

  show(true);

  return { shown, show, render, stop };
}

test("a document opened again by Back stands where it was left on that entry, and a new entry starts at its top", () => {
  const history = createMemoryHistory({ initialEntries: ["/acme/task/7"] });
  const places = new DocumentPlaces(history);
  places.here(PANEL_SCROLL.DESCRIPTION, "task-7", atTop).top = 480;

  history.push("/acme/inbox");
  history.push("/acme/task/7");
  assert.equal(places.here(PANEL_SCROLL.DESCRIPTION, "task-7", atTop).top, 0);

  places.here(PANEL_SCROLL.DESCRIPTION, "task-7", atTop).top = 120;
  history.back();
  history.back();
  assert.equal(places.here(PANEL_SCROLL.DESCRIPTION, "task-7", atTop).top, 480);

  history.forward();
  history.forward();
  assert.equal(places.here(PANEL_SCROLL.DESCRIPTION, "task-7", atTop).top, 120);
});

test("a place kept on an entry stands when the entry is replaced", () => {
  const history = createMemoryHistory({ initialEntries: ["/acme/inbox"] });
  const places = new DocumentPlaces(history);
  const stop = places.follow(noRenders);
  places.here(PANEL_SCROLL.INBOX_FEED, undefined, atTop).top = 2843;

  history.replace("/acme/inbox/item-1");
  history.push("/acme/settings");
  history.back();
  assert.equal(places.here(PANEL_SCROLL.INBOX_FEED, undefined, atTop).top, 2843);
  stop();
});

test("a place kept on an entry stands when the entry pushed after it is replaced as it lands", () => {
  const history = createMemoryHistory({ initialEntries: ["/acme/tasks"] });

  const stamp = history.subscribe(({ action, location }) => {
    if (action.type === "PUSH") history.replace(location.href, { stamped: true });
  });

  const places = new DocumentPlaces(history);
  const stop = places.follow(noRenders);
  places.here(PANEL_SCROLL.INBOX_FEED, undefined, atTop).top = 5010;

  history.push("/acme/automations");
  assert.equal(places.here(PANEL_SCROLL.INBOX_FEED, undefined, atTop).top, 0);

  history.back();
  assert.equal(places.here(PANEL_SCROLL.INBOX_FEED, undefined, atTop).top, 5010);
  stop();
  stamp();
});

test("a place kept on the landing entry stands when the landing is replaced before places are followed", () => {
  const history = createMemoryHistory({ initialEntries: ["/acme/tasks"] });
  const places = new DocumentPlaces(history);
  places.here(PANEL_SCROLL.INBOX_FEED, undefined, atTop).top = 4010;

  history.replace("/acme/tasks", { stamped: true });
  const stop = places.follow(noRenders);
  history.push("/acme/task/201");
  history.back();
  assert.equal(places.here(PANEL_SCROLL.INBOX_FEED, undefined, atTop).top, 4010);
  stop();
});

test("a scroll the page makes as it lands on a new entry stands, rather than the entry's top", () => {
  const { shown, stop } = drawn(createMemoryHistory({ initialEntries: ["/acme/task/7"] }));
  const scroller = shown();
  scroller.room = 2000;
  scroller.scrollBy(600);
  scroller.grow(2000);

  assert.equal(scroller.top, 600);
  stop();
});

test.each([
  ["the reader's wheel", (box: HTMLElement) => box.dispatchEvent(new Event("wheel"))],
  ["the landing settling", () => vi.advanceTimersByTime(60_000)],
])(
  "a place the page can't reach yet is let go on %s, so later growth leaves the view where it is",
  (_, letGo) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { shown, show, stop } = drawn(createMemoryHistory({ initialEntries: ["/acme/task/7"] }));
    shown().grow(3000);
    shown().scrollBy(2000);
    show(false);

    show(true);
    const scroller = shown();
    scroller.grow(500);
    assert.equal(scroller.top, 500);

    letGo(scroller.box);
    scroller.grow(3000);
    assert.equal(scroller.top, 500);
    stop();
  },
);

test("a document that stays on screen across a push keeps its place on each entry", () => {
  const history = createMemoryHistory({ initialEntries: ["/acme/task/7"] });
  const { shown, render, stop } = drawn(history);
  const scroller = shown();
  scroller.grow(3000);
  scroller.scrollBy(480);

  history.push("/acme/task/7");
  render();
  scroller.grow(3000);
  scroller.scrollBy(120);

  history.back();
  render();
  scroller.grow(3000);
  assert.equal(scroller.top, 480);
  stop();
});
