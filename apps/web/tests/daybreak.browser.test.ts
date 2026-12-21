import { daybreakPainter } from "@repo/ui/daybreak";
import { expect, test } from "vitest";

test("Daybreak holds the amber mark over the curve, then lands on the sign-in mark", (t) => {
  const canvas = document.body.appendChild(document.createElement("canvas"));
  t.onTestFinished(() => canvas.remove());
  canvas.style.width = "1440px";
  canvas.style.height = "900px";
  const target = { x: 640, y: 340, size: 52, ink: "#ededed" };
  let opacity = 1;

  const paint = daybreakPainter(canvas, target, (value) => {
    opacity = value;
  });

  const context = canvas.getContext("2d");

  if (!context || !paint) throw new Error("Canvas unavailable");

  const scale = canvas.width / 1440;

  const pixel = (x: number, y: number) =>
    Array.from(context.getImageData(x * scale, y * scale, 1, 1).data);

  const amber = [255, 153, 0, 255];
  paint(1.6);
  expect(pixel(720, 400)).not.toEqual(amber);
  paint(1.98);
  expect(pixel(720, 550)).toEqual(amber);
  expect(pixel(720, 590)).toEqual([0, 0, 0, 255]);
  expect(pixel(120, 590)[3]).toBeLessThan(255);

  paint(2.7);
  const hold = canvas.toDataURL();

  for (const time of [3.2, 3.75]) {
    paint(time);
    expect(canvas.toDataURL()).toBe(hold);
  }

  expect(pixel(720, 400)).toEqual(amber);
  expect(opacity).toBe(1);
  expect(paint(4.34)).toBe(true);
  expect(pixel(640, 330)).toEqual([237, 237, 237, 255]);
  expect(opacity).toBe(0);
  expect(paint(4.35)).toBe(false);
});
