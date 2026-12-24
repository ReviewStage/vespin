import { CHECK_STATE, type CheckState } from "@repo/features/agent-wire";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { beforeAll, expect, test } from "vitest";
import { CheckGlyph } from "./check-glyph.js";

const SHEETS = [
  new URL("../../tokens/progress-tracker.css", import.meta.url),
  new URL("../progress-tracker/progress-tracker.css", import.meta.url),
];

beforeAll(async () => {
  await Promise.all(
    SHEETS.map(
      ({ href }) =>
        new Promise((resolve, reject) => {
          const link = document.createElement("link");
          Object.assign(link, { rel: "stylesheet", href, onload: resolve, onerror: reject });
          document.head.append(link);
        }),
    ),
  );
});

test("a check draws in only when it passes while shown, and never again when its tab is shown again", async (t) => {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);

  t.onTestFinished(() => {
    root.unmount();
    container.remove();
  });

  const stand = (state: CheckState) =>
    flushSync(() => root.render(createElement(CheckGlyph, { state })));

  const drawing = () => container.getAnimations({ subtree: true });

  const drawn = () =>
    drawing().map(({ effect }) => (effect instanceof KeyframeEffect ? effect.target : null));

  stand(CHECK_STATE.PASSED);
  expect(drawing()).toEqual([]);

  stand(CHECK_STATE.PENDING);
  stand(CHECK_STATE.PASSED);
  const tick = container.querySelector("path");

  if (tick === null) throw new Error("A passed check draws no tick");
  expect(drawn()).toContain(tick);

  for (const each of drawing()) {
    each.pause();
    each.currentTime = 240;
  }

  const left = Number.parseFloat(getComputedStyle(tick).strokeDashoffset);
  expect(left).toBeGreaterThan(0);
  expect(left).toBeLessThan(1);

  for (const each of drawing()) each.play();

  await Promise.all(drawing().map((each) => each.finished));
  await expect.poll(() => container.querySelector("[data-arrival]")).toBeNull();

  container.style.display = "none";
  expect(drawing()).toEqual([]);
  container.style.display = "";
  expect(drawing()).toEqual([]);
});
