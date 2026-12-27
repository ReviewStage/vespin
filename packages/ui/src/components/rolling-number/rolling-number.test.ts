// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { REPLAY_LEFT_OUT } from "../../session-replay-marks.js";
import { RollingNumber } from "./rolling-number.js";

const ROLL_MS = 900;

const rounded = (digits: readonly number[]) =>
  digits.map((digit) => Math.round(digit * 1000) / 1000);

function mountRolling(t: { onTestFinished: (done: () => void) => void }) {
  vi.useFakeTimers();
  const container = document.body.appendChild(document.createElement("div"));
  container.style.setProperty("--ui-duration-roll", `${ROLL_MS}ms`);
  const root = createRoot(container);

  t.onTestFinished(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
  });

  return {
    container,
    show: (value: number, text: string, countsIn?: boolean) =>
      act(() => root.render(createElement(RollingNumber, { value, text, countsIn }))),
    wait: (ms: number) => act(() => vi.advanceTimersByTime(ms)),
    drawn: () =>
      Array.from(container.querySelectorAll<HTMLElement>(".ui-rolling-number-stack"), (stack) => {
        const [, percent] = /translateY\((-?[\d.e-]+)%\)/u.exec(stack.style.transform) ?? [];

        return (Math.abs(Number(percent)) * 11) / 100;
      }),
  };
}

test("a figure counts in from zero, then each digit rolls the way the value moved", (t) => {
  const { show, wait, drawn } = mountRolling(t);
  const settled = () => rounded(drawn());

  show(18, "$18");
  expect(drawn()).toEqual([0, 0]);
  wait(ROLL_MS + 50);
  expect(settled()).toEqual([1, 8]);

  show(21, "$21");
  wait(100);
  expect(drawn()[1]).toBeGreaterThan(8);
  wait(ROLL_MS);
  expect(settled()).toEqual([2, 1]);

  show(18, "$18");
  wait(32);
  expect(drawn()[1]).toBeLessThan(1);
  wait(ROLL_MS);
  expect(settled()).toEqual([1, 8]);

  show(1_029.5, "$1,029.50");
  wait(ROLL_MS + 50);
  expect(settled()).toEqual([1, 0, 2, 9, 5, 0]);
});

test("a figure that does not count in stands at its value, and rolls only once it moves", (t) => {
  const { show, wait, drawn } = mountRolling(t);

  show(18, "18", false);
  expect(rounded(drawn())).toEqual([1, 8]);
  wait(100);
  expect(rounded(drawn())).toEqual([1, 8]);

  show(19, "19", false);
  wait(100);
  expect(drawn()[0]).toBeCloseTo(1);
  expect(drawn()[1]).toBeGreaterThan(8);
  expect(drawn()[1]).toBeLessThan(9);
});

test("a figure reads as its text alone, and session replay never records its digits", (t) => {
  const { container, show } = mountRolling(t);

  show(1_029.5, "$1,029.50");

  const drawn = container.querySelector('[aria-hidden="true"]');
  expect(drawn?.classList.contains(REPLAY_LEFT_OUT)).toBe(true);
  drawn?.remove();
  expect(container.textContent).toBe("$1,029.50");
});
