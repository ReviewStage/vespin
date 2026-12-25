import "../src/app/app.css";
import { DocumentPlaces } from "@repo/panel/places/scroll-kept";
import { KEPT_SCROLL, ScrollPlacesContext, usePlaceKept } from "@repo/ui";
import { VirtualRows } from "@repo/ui/virtual-rows";
import { createMemoryHistory, type RouterHistory } from "@tanstack/react-router";
import { act, createElement, useRef } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, onTestFinished, test, vi } from "vitest";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const VIEW_HEIGHT = 400;
const ROW_HEIGHT = 40;
const TASKS = Array.from({ length: 200 }, (_, index) => `task-${index}`);

interface Page {
  readonly document?: string | undefined;
  readonly room?: number;
  readonly rows?: readonly string[];
}

function Kept({ document, room = 0, rows }: Page): React.JSX.Element {
  const scroller = useRef<HTMLDivElement | null>(null);
  usePlaceKept(scroller, KEPT_SCROLL.DESCRIPTION, document);

  return createElement(
    "div",
    {
      ref: scroller,
      role: "region",
      style: { height: VIEW_HEIGHT, overflowY: "auto", overflowAnchor: "none" },
    },
    rows === undefined
      ? createElement("div", { style: { height: VIEW_HEIGHT + room } })
      : createElement(VirtualRows, {
          scroller,
          keys: rows,
          estimate: ROW_HEIGHT,
          children: (index: number) =>
            createElement("div", { style: { height: ROW_HEIGHT } }, rows[index]),
        }),
  );
}

async function painted(): Promise<void> {
  await act(async () => {
    for (let frame = 0; frame < 3; frame += 1) {
      await new Promise((next) => requestAnimationFrame(next));
    }
  });
}

function openedOn(history: RouterHistory) {
  const places = new DocumentPlaces(history);
  const rendered = new Set<() => void>();

  const stop = places.follow((heard) => {
    rendered.add(heard);

    return () => rendered.delete(heard);
  });

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);

  onTestFinished(() => {
    act(() => root.unmount());
    container.remove();
    stop();
  });

  const draw = (page: Page | undefined) =>
    act(() =>
      root.render(
        createElement(
          ScrollPlacesContext,
          { value: places },
          page === undefined ? null : createElement(Kept, page),
        ),
      ),
    );

  const box = () => {
    const standing = container.querySelector<HTMLElement>("[role='region']");

    if (standing === null) throw new Error("No page is drawn");

    return standing;
  };

  return {
    box,
    draw,
    show: async (page: Page) => {
      draw(page);
      await painted();
    },
    leave: () => draw(undefined),
    scrollTo: async (top: number) => {
      box().scrollTop = top;
      await painted();
    },
    routed: async () => {
      act(() => {
        for (const heard of rendered) heard();
      });
      await painted();
    },
  };
}

function rowInView(box: HTMLElement, words: string): boolean {
  const view = box.getBoundingClientRect();

  return [...box.querySelectorAll("[data-row-key]")].some((row) => {
    const { top, bottom } = row.getBoundingClientRect();

    return row.textContent === words && top >= view.top && bottom <= view.bottom;
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

  return () => vi.useRealTimers();
});

test("a list opened again by Back stands at its place, its rows drawn there, in the commit that draws it", async () => {
  const history = createMemoryHistory({ initialEntries: ["/acme/tasks"] });
  const { box, draw, show, leave, scrollTo } = openedOn(history);
  await show({ rows: TASKS });
  await scrollTo(2000);
  leave();

  history.push("/acme/inbox");
  history.back();
  draw({ rows: TASKS });

  expect(box().scrollTop).toBe(2000);
  expect(rowInView(box(), "task-50")).toBe(true);
  expect(rowInView(box(), "task-0")).toBe(false);
});

test("a list opened again by Back takes back its place from a scroll the page makes before it lands", async () => {
  const history = createMemoryHistory({ initialEntries: ["/acme/tasks"] });
  const { box, draw, show, leave, scrollTo } = openedOn(history);
  await show({ rows: TASKS });
  await scrollTo(2000);
  leave();

  history.push("/acme/inbox");
  history.back();
  draw({ rows: TASKS });
  await scrollTo(600);
  expect(box().scrollTop).toBe(2000);

  leave();
  history.push("/acme/inbox");
  history.back();
  draw({ rows: TASKS });
  expect(box().scrollTop).toBe(2000);
});

test("a scroll the page makes as it lands on a new entry stands, rather than the entry's top", async () => {
  const { box, draw, scrollTo } = openedOn(
    createMemoryHistory({ initialEntries: ["/acme/task/7"] }),
  );

  draw({ document: "task-7", room: 2000 });
  await scrollTo(600);

  expect(box().scrollTop).toBe(600);
});

test.each([
  ["the reader's wheel", (box: HTMLElement) => box.dispatchEvent(new WheelEvent("wheel"))],
  ["the landing settling", () => vi.advanceTimersByTime(60_000)],
])(
  "a place the page can't reach yet is let go on %s, so later growth leaves the view where it is",
  async (_, letGo) => {
    const { box, show, leave, scrollTo } = openedOn(
      createMemoryHistory({ initialEntries: ["/acme/task/7"] }),
    );

    await show({ document: "task-7", room: 3000 });
    await scrollTo(2000);
    leave();

    await show({ document: "task-7", room: 0 });
    await show({ document: "task-7", room: 500 });
    expect(box().scrollTop).toBe(500);

    letGo(box());
    await show({ document: "task-7", room: 3000 });
    expect(box().scrollTop).toBe(500);
  },
);

test("a document that stays on screen across pushes keeps the offset it shows on each new entry, and Back finds each entry's own", async () => {
  const history = createMemoryHistory({ initialEntries: ["/acme/task/7"] });
  const { box, show, scrollTo, routed } = openedOn(history);
  await show({ document: "task-7", room: 3000 });

  history.push("/acme/task/7");
  await routed();
  await scrollTo(480);

  history.push("/acme/task/7");
  await routed();
  expect(box().scrollTop).toBe(480);

  history.back();
  history.back();
  await routed();
  expect(box().scrollTop).toBe(0);
});

test("a scroll the page makes as a document's second box lands stands, when the first box only landed", async () => {
  const { box, draw, show, leave, scrollTo } = openedOn(
    createMemoryHistory({ initialEntries: ["/acme/task/7"] }),
  );

  await show({ document: "task-7", room: 3000 });
  leave();

  draw({ document: "task-7", room: 3000 });
  await scrollTo(1500);
  expect(box().scrollTop).toBe(1500);
});

test("a box handed another document opens it at its top, though the old offset is clamped as it lands", async () => {
  const history = createMemoryHistory({ initialEntries: ["/acme/task/7"] });
  const { box, show, scrollTo } = openedOn(history);
  await show({ document: "task-7", room: 3000 });
  await scrollTo(2400);

  history.push("/acme/task/8");
  await show({ document: "task-8", room: 900 });
  expect(box().scrollTop).toBe(0);
});

test("a box's own zeroing for another document leaves its place open, so the document's next box keeps the page's landing scroll", async () => {
  const history = createMemoryHistory({ initialEntries: ["/acme/task/7"] });
  const { box, draw, show, leave, scrollTo } = openedOn(history);
  await show({ document: "task-7", room: 3000 });
  await scrollTo(2400);

  history.push("/acme/task/8");
  await show({ document: "task-8", room: 3000 });
  leave();

  draw({ document: "task-8", room: 3000 });
  await scrollTo(1500);
  expect(box().scrollTop).toBe(1500);
});

test("a page that gains its document as it stays on screen keeps the offset it shows", async () => {
  const { box, show, scrollTo } = openedOn(
    createMemoryHistory({ initialEntries: ["/acme/automations/new"] }),
  );

  await show({ room: 3000 });
  await scrollTo(900);

  await show({ document: "automation-1", room: 3000 });
  expect(box().scrollTop).toBe(900);
});
