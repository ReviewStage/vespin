import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { ModelWheel } from "./model-wheel.js";

test("the wheel turns by itself, holds under the pointer, and turns when dragged", async (t) => {
  const page = document.body.appendChild(document.createElement("div"));
  page.style.margin = "40px";
  const root = createRoot(page);
  t.onTestFinished(() => {
    root.unmount();
    page.remove();
  });
  root.render(createElement(ModelWheel, { hold: 100 }));

  const selected = () => page.querySelector("[data-active]")?.textContent;
  await expect.poll(selected).toBe("Opus 5.6");
  await expect.poll(selected).toBe("Gemini 4 Carbon");

  const wheel = page.querySelector("[role=img]");

  if (wheel === null) throw new Error("No wheel drawn");

  await userEvent.hover(wheel);
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const held = selected();
  await new Promise((resolve) => setTimeout(resolve, 1500));
  expect(selected()).toBe(held);

  await userEvent.dragAndDrop(wheel, wheel, {
    sourcePosition: { x: 100, y: 120 },
    targetPosition: { x: 100, y: 180 },
  });
  await expect.poll(selected).not.toBe(held);
});
