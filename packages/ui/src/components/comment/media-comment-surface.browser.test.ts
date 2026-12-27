import type {} from "@vitest/browser-playwright";
import { createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { cdp } from "vitest/browser";
import { DIALOG_SIZE, DIALOG_VEIL, Dialog } from "../dialog/dialog.js";
import "./media-comment-surface.css";
import { MediaCommentSurface, type MediaRegionBox } from "./media-comment-surface.js";

const IMAGE = { left: 100, top: 80, width: 200, height: 100 };

const PICTURE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"/>',
)}`;

type Point = readonly [x: number, y: number];

function Viewer({
  onPick,
  onDismiss,
}: {
  onPick: (region: MediaRegionBox) => void;
  onDismiss: () => void;
}) {
  const [media, setMedia] = useState<HTMLImageElement | null>(null);
  const [picking, setPicking] = useState(true);

  return createElement(
    Dialog,
    { open: true, size: DIALOG_SIZE.WINDOW, labelledBy: "name", onDismiss, children: undefined },
    createElement(
      "div",
      {
        ...DIALOG_VEIL,
        style: { position: "fixed", inset: "0 auto auto 0", width: 400, height: 260 },
      },
      createElement("img", {
        ref: setMedia,
        src: PICTURE,
        alt: "",
        style: { position: "absolute", ...IMAGE },
      }),
      createElement(MediaCommentSurface, {
        media,
        picking,
        regions: [],
        onPick: (region) => {
          setPicking(false);
          onPick(region);
        },
        onRegionPress: () => undefined,
      }),
    ),
  );
}

function onScreen([x, y]: Point) {
  const frame = window.frameElement?.getBoundingClientRect();
  const scale = (frame?.width ?? innerWidth) / innerWidth;

  return { x: (frame?.left ?? 0) + x * scale, y: (frame?.top ?? 0) + y * scale };
}

async function touch(type: "touchStart" | "touchMove" | "touchEnd", at?: Point): Promise<void> {
  await cdp().send("Input.dispatchTouchEvent", {
    type,
    touchPoints: at === undefined ? [] : [onScreen(at)],
  });
}

async function mouse(
  type: "mouseMoved" | "mousePressed" | "mouseReleased",
  at: Point,
  buttons: number,
): Promise<void> {
  await cdp().send("Input.dispatchMouseEvent", {
    type,
    ...onScreen(at),
    button: "left",
    buttons,
    clickCount: 1,
  });
}

test.each<{ name: string; from: Point; to: Point; picks: MediaRegionBox[]; dismissals: number }>([
  {
    name: "a drag from outside into the image picks a region from its edge",
    from: [40, 100],
    to: [200, 130],
    picks: [{ x: 0, y: 0.2, width: 0.5, height: 0.3 }],
    dismissals: 0,
  },
  {
    name: "a drag from corner to corner outside the image picks all of it",
    from: [40, 40],
    to: [360, 220],
    picks: [{ x: 0, y: 0, width: 1, height: 1 }],
    dismissals: 0,
  },
  {
    name: "a drag that never reaches the image picks nothing",
    from: [40, 40],
    to: [60, 220],
    picks: [],
    dismissals: 0,
  },
  {
    name: "a click outside the image dismisses",
    from: [40, 100],
    to: [40, 100],
    picks: [],
    dismissals: 1,
  },
  {
    name: "a click on the image picks a point",
    from: [150, 130],
    to: [150, 130],
    picks: [{ x: 0.25, y: 0.5, width: 0, height: 0 }],
    dismissals: 0,
  },
  {
    name: "a drag inside the image picks a region",
    from: [120, 90],
    to: [200, 130],
    picks: [{ x: 0.1, y: 0.1, width: 0.4, height: 0.4 }],
    dismissals: 0,
  },
])("$name", async ({ from, to, picks, dismissals }) => {
  const picked: MediaRegionBox[] = [];
  let dismissed = 0;
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);

  root.render(
    createElement(Viewer, {
      onPick: (region) => picked.push(region),
      onDismiss: () => {
        dismissed += 1;
      },
    }),
  );
  await expect.poll(() => document.querySelector(".ui-media-comment-capture")).not.toBeNull();

  const clicked = new Promise((resolve) =>
    window.addEventListener("click", resolve, { capture: true, once: true }),
  );

  await mouse("mouseMoved", from, 0);
  await mouse("mousePressed", from, 1);

  if (to !== from) await mouse("mouseMoved", to, 1);
  await mouse("mouseReleased", to, 0);
  await Promise.race([clicked, new Promise((resolve) => setTimeout(resolve, 200))]);

  root.unmount();
  box.remove();
  expect({ picked, dismissed }).toEqual({ picked: picks, dismissed: dismissals });
});

test("a touch drag from outside into the image picks a region from its edge", async () => {
  const picked: MediaRegionBox[] = [];
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);

  root.render(
    createElement(Viewer, {
      onPick: (region) => picked.push(region),
      onDismiss: () => undefined,
    }),
  );
  await expect.poll(() => document.querySelector(".ui-media-comment-capture")).not.toBeNull();

  await touch("touchStart", [40, 100]);

  for (let step = 1; step <= 8; step += 1)
    await touch("touchMove", [40 + step * 20, 100 + step * 5]);
  await touch("touchEnd");

  root.unmount();
  box.remove();
  expect(picked).toEqual([{ x: 0, y: 0.2, width: 0.5, height: 0.4 }]);
});
