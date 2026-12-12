// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { type RemotePoint, RemoteSurface } from "./remote-surface.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function refusedPresses(driving: boolean): RemotePoint[] {
  const refused: RemotePoint[] = [];
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  act(() =>
    root.render(
      createElement(RemoteSurface, {
        label: "The page",
        width: 200,
        height: 100,
        driving,
        onPointer: () => undefined,
        onWheel: () => undefined,
        onKey: () => false,
        onPaste: () => undefined,
        onRefused: (point: RemotePoint) => refused.push(point),
      }),
    ),
  );
  const surface = host.querySelector("canvas");

  if (surface === null) throw new Error("The surface did not draw");

  act(() => {
    surface.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, button: 0, clientX: 40, clientY: 30 }),
    );
  });

  return refused;
}

test("a press on a watched surface is refused where it landed, and a driven one is not", () => {
  expect(refusedPresses(false)).toEqual([{ x: 40, y: 30 }]);
  expect(refusedPresses(true)).toEqual([]);
});
