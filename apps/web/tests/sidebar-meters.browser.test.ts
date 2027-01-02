import "../src/app/app.css";
import { PROGRESS_TONE, type SidebarMeterLine, SidebarMeters } from "@repo/ui";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";

const SIDEBAR_INSET = 24;

const SIDEBAR = { MIN: 200, DEFAULT: 264, MAX: 400 } as const;

Object.assign(document.documentElement.dataset, { uiProfile: "web", uiDensity: "compact" });

const mark = h("svg", { viewBox: "0 0 16 16" });

const meter = (key: string, percent: number, marked: boolean) => ({
  key,
  ...(marked ? { mark } : undefined),
  percent,
  tone: PROGRESS_TONE.WORKING,
  words: `${String(percent)}%`,
  unit: "5h",
});

const oneLine = (count: number): readonly SidebarMeterLine[] => [
  {
    key: "all",
    meters: [38, 100, 72].slice(0, count).map((percent, at) => meter(String(at), percent, true)),
  },
];

const TWO_LINES: readonly SidebarMeterLine[] = [
  { key: "first", mark, meters: [meter("a", 5, false), meter("b", 100, false)] },
  { key: "second", mark, meters: [meter("c", 38, false), meter("d", 61, false)] },
];

const NAMED: readonly SidebarMeterLine[] = [
  {
    key: "models",
    mark,
    meters: [
      { ...meter("other", 100, false), unit: "Other models 5h" },
      meter("own", 38, false),
      { ...meter("long", 100, false), unit: "A model with a very long name of its own wk" },
    ],
  },
];

function drawn(lines: readonly SidebarMeterLine[], sidebar: number) {
  const column = document.body.appendChild(document.createElement("div"));
  column.style.width = `${String(sidebar - SIDEBAR_INSET)}px`;
  const root = createRoot(column);

  onTestFinished(() => {
    act(() => root.unmount());
    column.remove();
  });
  act(() =>
    root.render(
      h(SidebarMeters, { label: "Usage", lines, expanded: false, onClick: () => undefined }),
    ),
  );

  const bars = [...column.querySelectorAll("[data-meter-bar]")].flatMap((bar) => {
    const { width } = bar.getBoundingClientRect();

    return width === 0 ? [] : [Math.round(width)];
  });

  const button = column.querySelector("button");
  const edge = column.querySelector("[data-meter-line]")?.getBoundingClientRect().right ?? 0;

  const past = Math.max(
    ...[...column.querySelectorAll("[data-meter-line] > span")].map((part) =>
      Math.floor(part.getBoundingClientRect().right - edge),
    ),
  );

  return {
    bars,
    height: button?.clientHeight ?? 0,
    over: (button?.scrollWidth ?? 0) - column.clientWidth,
    past,
    cut: [...column.querySelectorAll<HTMLElement>(".ui-one-line")].filter(
      (words) => words.scrollWidth > words.clientWidth + 1,
    ).length,
  };
}

test.each([
  ["two pins at the default width", oneLine(2), SIDEBAR.DEFAULT, 2],
  ["two pins in a narrow sidebar", oneLine(2), SIDEBAR.MIN, 0],
  ["three pins at the default width", oneLine(3), SIDEBAR.DEFAULT, 0],
  ["three pins in a wide sidebar", oneLine(3), SIDEBAR.MAX, 3],
  ["two lines at the default width", TWO_LINES, SIDEBAR.DEFAULT, 4],
  ["two lines in a narrow sidebar", TWO_LINES, SIDEBAR.MIN, 0],
])("%s draws equal inline bars only where they fit", (_, lines, sidebar, count) => {
  const { bars, height, over, cut } = drawn(lines, sidebar);
  const line = drawn(oneLine(1), SIDEBAR.DEFAULT).height;

  expect(bars).toHaveLength(count);
  expect(new Set(bars).size).toBeLessThanOrEqual(1);
  expect(Math.min(Number.POSITIVE_INFINITY, ...bars)).toBeGreaterThanOrEqual(16);
  expect(over).toBeLessThanOrEqual(0);
  expect(cut).toBe(0);

  if (lines.length === 1) expect(height).toBe(line);
  else expect(height).toBeGreaterThan(line);
});

test.each(Object.values(SIDEBAR))(
  "limits named for a model stay inside a %i px sidebar",
  (sidebar) => {
    const { bars, over, past } = drawn(NAMED, sidebar);

    expect(bars).toEqual([]);
    expect(over).toBeLessThanOrEqual(0);
    expect(past).toBeLessThanOrEqual(0);
  },
);
