// @vitest-environment jsdom

import assert from "node:assert/strict";
import { KEPT_SCROLL, type KeptScrollName, ScrollPlacesContext, usePlaceKept } from "@repo/ui";
import { relayout } from "@repo/ui/testing/resize-observer";
import { VirtualRows } from "@repo/ui/virtual-rows";
import { createMemoryHistory, type RouterHistory } from "@tanstack/react-router";
import { act, createElement, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test, vi } from "vitest";
import { DocumentPlaces } from "./scroll-kept.js";

const noRenders = () => () => {};

const ROW_HEIGHT = 40;

class Scroller {
  top = 0;
  room = 0;
  written = false;

  constructor(
    readonly box: HTMLElement,
    room = 0,
  ) {
    this.room = room;
    Object.defineProperty(box, "scrollTop", {
      configurable: true,
      get: () => this.top,
      set: (asked: number) => {
        this.write(asked);
      },
    });
    Object.defineProperty(box, "scrollTo", {
      configurable: true,
      value: (asked: ScrollToOptions) => {
        this.write(asked.top ?? this.top);
      },
    });
  }

  write(asked: number): void {
    const was = this.top;
    this.top = Math.max(0, Math.min(asked, this.room));
    this.written ||= this.top !== was;
  }

  scrollBy(reader: number): void {
    this.top = Math.max(0, Math.min(reader, this.room));
    this.box.dispatchEvent(new Event("scroll"));
  }

  heard(): void {
    if (!this.written) return;
    this.written = false;
    this.box.dispatchEvent(new Event("scroll"));
  }

  shrink(room: number): void {
    this.room = room;

    if (this.top <= room) return;
    this.top = room;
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
  rows,
  onBox,
}: {
  name: KeptScrollName;
  document: string | undefined;
  rows: readonly string[] | undefined;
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
    rows === undefined
      ? createElement("div")
      : createElement(VirtualRows, {
          scroller,
          keys: rows,
          estimate: ROW_HEIGHT,
          children: (index: number) => rows[index],
        }),
  );
}

interface Opened {
  readonly document: string | undefined;
  readonly rows?: readonly string[];
}

function drawn(history: RouterHistory, opened: Opened = { document: "task-7" }) {
  const places = new DocumentPlaces(history);
  const rendered = new Set<() => void>();

  const stop = places.follow((heard) => {
    rendered.add(heard);

    return () => rendered.delete(heard);
  });

  const root = createRoot(document.createElement("div"));
  roots.push(root);
  let scroller: Scroller | undefined;

  const show = (shown: boolean, ...asked: [string | undefined] | []) =>
    act(() =>
      root.render(
        createElement(
          ScrollPlacesContext,
          { value: places },
          shown
            ? createElement(Kept, {
                name: KEPT_SCROLL.DESCRIPTION,
                document: asked.length === 0 ? opened.document : asked[0],
                rows: opened.rows,
                onBox: (box) => {
                  if (scroller?.box !== box)
                    scroller = new Scroller(box, (opened.rows?.length ?? 0) * ROW_HEIGHT);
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
  places.here(KEPT_SCROLL.DESCRIPTION, "task-7", undefined).top = 480;

  history.push("/acme/inbox");
  history.push("/acme/task/7");
  assert.equal(places.here(KEPT_SCROLL.DESCRIPTION, "task-7", undefined).top, 0);

  places.here(KEPT_SCROLL.DESCRIPTION, "task-7", undefined).top = 120;
  history.back();
  history.back();
  assert.equal(places.here(KEPT_SCROLL.DESCRIPTION, "task-7", undefined).top, 480);

  history.forward();
  history.forward();
  assert.equal(places.here(KEPT_SCROLL.DESCRIPTION, "task-7", undefined).top, 120);
});

test("a list opened again by Back stands at its place, its rows drawn there, in the commit that draws it", () => {
  const history = createMemoryHistory({ initialEntries: ["/acme/tasks"] });
  const rows = Array.from({ length: 200 }, (_, index) => `task-${index}`);
  const { shown, show, stop } = drawn(history, { document: undefined, rows });
  shown().scrollBy(2000);
  show(false);

  history.push("/acme/inbox");
  history.back();
  show(true);

  const scroller = shown();
  assert.equal(scroller.top, 2000);
  assert.ok(scroller.box.textContent?.includes("task-50"));
  assert.ok(!scroller.box.textContent?.includes("task-0task-1"));
  stop();
});

test("a list opened again by Back takes back its place from a scroll the page makes before it lands", () => {
  const history = createMemoryHistory({ initialEntries: ["/acme/tasks"] });
  const rows = Array.from({ length: 200 }, (_, index) => `task-${index}`);
  const { shown, show, stop } = drawn(history, { document: undefined, rows });
  shown().scrollBy(2000);
  show(false);

  history.push("/acme/inbox");
  history.back();
  show(true);

  const scroller = shown();
  scroller.heard();
  scroller.box.scrollTop = 600;
  scroller.heard();
  scroller.grow(rows.length * ROW_HEIGHT);
  assert.equal(scroller.top, 2000);

  show(false);
  history.push("/acme/inbox");
  history.back();
  show(true);
  assert.equal(shown().top, 2000);
  stop();
});

test("a place kept on an entry stands when the entry is replaced", () => {
  const history = createMemoryHistory({ initialEntries: ["/acme/inbox"] });
  const places = new DocumentPlaces(history);
  const stop = places.follow(noRenders);
  places.here(KEPT_SCROLL.INBOX_FEED, undefined, undefined).top = 2843;

  history.replace("/acme/inbox/item-1");
  history.push("/acme/settings");
  history.back();
  assert.equal(places.here(KEPT_SCROLL.INBOX_FEED, undefined, undefined).top, 2843);
  stop();
});

test("a place kept on an entry stands when the entry pushed after it is replaced as it lands", () => {
  const history = createMemoryHistory({ initialEntries: ["/acme/tasks"] });

  const stamp = history.subscribe(({ action, location }) => {
    if (action.type === "PUSH") history.replace(location.href, { stamped: true });
  });

  const places = new DocumentPlaces(history);
  const stop = places.follow(noRenders);
  places.here(KEPT_SCROLL.INBOX_FEED, undefined, undefined).top = 5010;

  history.push("/acme/automations");
  assert.equal(places.here(KEPT_SCROLL.INBOX_FEED, undefined, undefined).top, 0);

  history.back();
  assert.equal(places.here(KEPT_SCROLL.INBOX_FEED, undefined, undefined).top, 5010);
  stop();
  stamp();
});

test("a place kept on the landing entry stands when the landing is replaced before places are followed", () => {
  const history = createMemoryHistory({ initialEntries: ["/acme/tasks"] });
  const places = new DocumentPlaces(history);
  places.here(KEPT_SCROLL.INBOX_FEED, undefined, undefined).top = 4010;

  history.replace("/acme/tasks", { stamped: true });
  const stop = places.follow(noRenders);
  history.push("/acme/task/201");
  history.back();
  assert.equal(places.here(KEPT_SCROLL.INBOX_FEED, undefined, undefined).top, 4010);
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

test("a document that stays on screen across pushes keeps the offset it shows on each new entry, and Back finds each entry's own", () => {
  const history = createMemoryHistory({ initialEntries: ["/acme/task/7"] });
  const { shown, render, stop } = drawn(history);
  const scroller = shown();
  scroller.grow(3000);

  history.push("/acme/task/7");
  render();
  scroller.grow(3000);
  scroller.scrollBy(480);

  history.push("/acme/task/7");
  render();
  scroller.grow(3000);
  assert.equal(scroller.top, 480);

  history.back();
  history.back();
  render();
  scroller.grow(3000);
  assert.equal(scroller.top, 0);
  stop();
});

test("a scroll the page makes as a document's second box lands stands, when the first box only landed", () => {
  const { shown, show, stop } = drawn(createMemoryHistory({ initialEntries: ["/acme/task/7"] }));
  shown().grow(3000);
  show(false);

  show(true);
  const scroller = shown();
  scroller.room = 3000;
  scroller.scrollBy(1500);
  scroller.grow(3000);
  assert.equal(scroller.top, 1500);
  stop();
});

test("a box handed another document opens it at its top, though the old offset is clamped as it lands", () => {
  const history = createMemoryHistory({ initialEntries: ["/acme/task/7"] });
  const { shown, show, stop } = drawn(history);
  const scroller = shown();
  scroller.grow(3000);
  scroller.scrollBy(2400);

  history.push("/acme/task/8");
  show(true, "task-8");
  scroller.shrink(900);
  scroller.grow(900);
  assert.equal(scroller.top, 0);
  stop();
});

test("a box's own zeroing for another document leaves its place open, so the document's next box keeps the page's landing scroll", () => {
  const history = createMemoryHistory({ initialEntries: ["/acme/task/7"] });
  const { shown, show, stop } = drawn(history);
  shown().grow(3000);
  shown().scrollBy(2400);

  history.push("/acme/task/8");
  show(true, "task-8");
  shown().heard();
  show(false);

  show(true, "task-8");
  const scroller = shown();
  scroller.room = 3000;
  scroller.scrollBy(1500);
  scroller.grow(3000);
  assert.equal(scroller.top, 1500);
  stop();
});

test("a page that gains its document as it stays on screen keeps the offset it shows", () => {
  const { shown, show, stop } = drawn(
    createMemoryHistory({ initialEntries: ["/acme/automations/new"] }),
    { document: undefined },
  );

  const scroller = shown();
  scroller.grow(3000);
  scroller.scrollBy(900);

  show(true, "automation-1");
  scroller.heard();
  scroller.grow(3000);
  assert.equal(scroller.top, 900);
  stop();
});
