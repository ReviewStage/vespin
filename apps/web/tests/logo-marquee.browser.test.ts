import "../src/styles.css";
import { LogoMarquee } from "@repo/ui";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";

Object.assign(document.documentElement.dataset, { uiProfile: "web", uiTheme: "dark" });

const LOGOS = ["Fern", "Moss", "Reed"].map((name) => ({ name }));

function drawn(): { strip: HTMLElement; row: HTMLElement; left: () => number } {
  const frame = document.body.appendChild(document.createElement("div"));
  frame.style.width = "800px";
  frame.style.marginTop = "200px";
  const root = createRoot(frame);

  onTestFinished(() => {
    act(() => root.unmount());
    frame.remove();
  });
  act(() => root.render(h(LogoMarquee, { logos: LOGOS, labels: "beside", label: "Plants" })));

  const strip = frame.querySelector<HTMLElement>('section[aria-label="Plants"]');
  const track = frame.querySelector("ul")?.parentElement;
  const row = track?.parentElement;

  if (!strip || !track || !row) throw new Error("No strip drawn");

  return { strip, row, left: () => track.getBoundingClientRect().left };
}

function point(on: HTMLElement, type: string, x: number): void {
  on.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      pointerId: 1,
      pointerType: "mouse",
      button: 0,
      clientX: x,
    }),
  );
}

async function speed(left: () => number): Promise<number> {
  const from = left();
  await new Promise((resolve) => setTimeout(resolve, 200));

  return Math.abs(left() - from);
}

test("the strip travels, and rests while the pointer is over it", async () => {
  const { strip, left } = drawn();

  await expect.poll(() => speed(left)).toBeGreaterThan(1);
  point(strip, "pointerover", 10);
  await expect.poll(() => speed(left), { timeout: 5000 }).toBeLessThan(0.1);
  point(strip, "pointerout", 10);
  await expect.poll(() => speed(left)).toBeGreaterThan(1);
});

test("a press that leaves the strip before it drags lets the strip travel again", async () => {
  const { row, left } = drawn();

  await expect.poll(() => speed(left)).toBeGreaterThan(1);
  point(row, "pointerdown", 10);
  await expect.poll(() => speed(left)).toBe(0);
  point(row, "pointerout", 12);
  await expect.poll(() => speed(left)).toBeGreaterThan(1);
});

test("the arrow keys move a strip that holds no links", async () => {
  const { strip, left } = drawn();

  await expect.poll(() => speed(left)).toBeGreaterThan(1);
  strip.focus();
  strip.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  await expect.poll(() => speed(left)).toBeGreaterThan(40);
});
