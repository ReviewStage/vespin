// @vitest-environment jsdom

import { act, createElement, Fragment, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { RemoteNotice, type RemotePoint, RemoteSurface } from "./remote-surface.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const REFUSED = "View only. Take control to click and type.";

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function Watched({ driving }: { driving: boolean }): React.JSX.Element {
  const [refused, setRefused] = useState<RemotePoint | undefined>(undefined);

  return createElement(
    Fragment,
    null,
    createElement(RemoteSurface, {
      label: "The page",
      width: 200,
      height: 100,
      driving,
      onPointer: () => undefined,
      onWheel: () => undefined,
      onKey: () => false,
      onPaste: () => undefined,
      onRefused: setRefused,
    }),
    refused === undefined ? null : createElement(RemoteNotice, { at: refused, children: REFUSED }),
  );
}

function pressed(driving: boolean): string {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(createElement(Watched, { driving })));
  const surface = host.querySelector("canvas");

  if (surface === null) throw new Error("The surface did not draw");

  act(() => {
    surface.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, button: 0, clientX: 40, clientY: 30 }),
    );
  });

  return host.textContent ?? "";
}

test("a press on a watched surface is refused where it landed, and a driven one is not", () => {
  expect(pressed(false)).toContain(REFUSED);
  expect(pressed(true)).not.toContain(REFUSED);
});
