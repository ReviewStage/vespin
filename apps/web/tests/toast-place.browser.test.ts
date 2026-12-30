import "../src/app/app.css";
import { createToastManager, STATUS_TONE, Toast, ToastStack } from "@repo/ui";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";

const BAR_HEIGHT = 50;
const STRIP_HEIGHT = 30;

Object.assign(document.documentElement.dataset, { uiProfile: "web", uiDensity: "compact" });

async function stacked(room: "narrow" | "wide"): Promise<{ front: DOMRect; behind: DOMRect }> {
  const page = document.documentElement;
  page.dataset.uiRoom = room;
  page.style.setProperty("--ui-toolbar-height", `${BAR_HEIGHT}px`);
  page.style.setProperty("--top-strip-height", `${STRIP_HEIGHT}px`);
  const manager = createToastManager<object>();
  const root = createRoot(document.body.appendChild(document.createElement("div")));

  onTestFinished(() => {
    act(() => root.unmount());
    delete page.dataset.uiRoom;
    page.style.removeProperty("--ui-toolbar-height");
    page.style.removeProperty("--top-strip-height");
  });

  act(() =>
    root.render(
      h(ToastStack, {
        manager,
        label: "Notifications",
        children: (toast) =>
          h(Toast, {
            key: toast.id,
            toast,
            tone: STATUS_TONE.COMPLETE,
            words: "Link copied",
            actions: null,
          }),
      }),
    ),
  );
  act(() => {
    manager.add({ id: "behind", timeout: 0 });
    manager.add({ id: "front", timeout: 0 });
  });
  await expect.poll(() => document.querySelectorAll(".ui-toast").length).toBe(2);
  await expect
    .poll(() => document.querySelectorAll(".ui-toast[data-starting-style]").length)
    .toBe(0);
  await Promise.all(document.getAnimations().map((animation) => animation.finished));

  const [front, behind] = [...document.querySelectorAll(".ui-toast")].map((toast) =>
    toast.getBoundingClientRect(),
  );

  if (front === undefined || behind === undefined) throw new Error("The stack drew no toasts");

  return { front, behind };
}

test("a phone's toasts stand under the top bar and stack down the page", async () => {
  const { front, behind } = await stacked("narrow");

  expect(front.top).toBeGreaterThanOrEqual(STRIP_HEIGHT + BAR_HEIGHT);
  expect(front.bottom).toBeLessThan(window.innerHeight / 2);
  expect(behind.bottom).toBeGreaterThan(front.bottom);
});

test("a wide window's toasts stand at its foot and stack up the page", async () => {
  const { front, behind } = await stacked("wide");

  expect(front.top).toBeGreaterThan(window.innerHeight / 2);
  expect(front.bottom).toBeLessThan(window.innerHeight);
  expect(behind.top).toBeLessThan(front.top);
});
