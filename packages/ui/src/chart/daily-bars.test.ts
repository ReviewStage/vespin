// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { DailyBars } from "./daily-bars.js";

const DAYS = [{ day: "2026-12-01", runs: 3 }];

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
});

test("daily bars hold their height with a skeleton until the chart's code lands", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  act(() =>
    root?.render(
      createElement(DailyBars, {
        config: { runs: { label: "Runs", color: "var(--ui-color-chart-1)" } },
        data: DAYS,
        series: [{ key: "runs", fill: "var(--ui-color-chart-1)" }],
        axis: { width: 28 },
        height: "8rem",
        radius: [0, 0, 0, 0],
        generatedAt: Date.parse("2026-12-02T00:00:00Z"),
        dayText: (day: string) => day,
      }),
    ),
  );

  const skeleton = container.querySelector(".ui-skeleton");
  expect(skeleton?.parentElement?.style.height).toBe("8rem");
  expect(container.querySelector(".ui-daily-bars")).toBeNull();

  await act(() => import("./daily-bars-drawn.js"));

  expect(container.querySelector<HTMLElement>(".ui-daily-bars")?.style.height).toBe("8rem");
  expect(container.querySelector(".ui-skeleton")).toBeNull();
});
