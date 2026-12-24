// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { REPLAY_LEFT_OUT } from "../../session-replay-marks.js";
import { RollingNumber } from "./rolling-number.js";

test("a figure reads as its text, and each digit turns the way the value moved", (t) => {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  t.onTestFinished(() => {
    act(() => root.unmount());
    container.remove();
  });

  const show = (value: number, text: string) =>
    act(() => root.render(createElement(RollingNumber, { value, text })));

  const turns = () =>
    Array.from(container.querySelectorAll<HTMLElement>(".ui-rolling-number-wheel"), (wheel) =>
      Number(wheel.style.getPropertyValue("--ui-rolling-number-turn")),
    );

  show(98.5, "$98.50");
  expect(turns()).toEqual([9, 8, 5, 0]);

  show(1_029.5, "$1,029.50");
  expect(container.textContent).toBe("$1,029.50");
  expect(turns()).toEqual([1, 0, 12, 9, 5, 0]);

  show(98.5, "$98.50");
  expect(container.textContent).toBe("$98.50");
  expect(turns()).toEqual([9, 8, 5, 0]);

  const drawn = container.querySelector('[aria-hidden="true"]');
  expect(drawn?.classList.contains(REPLAY_LEFT_OUT)).toBe(true);
  expect(drawn?.textContent).toBe("");
});
