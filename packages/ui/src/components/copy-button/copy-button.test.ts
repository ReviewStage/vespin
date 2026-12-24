// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { CopyButton } from "./copy-button.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function drawn(copy: () => Promise<void>): HTMLElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(createElement(CopyButton, { text: "Ship it", what: "message", copy })));

  return container;
}

function faces(container: HTMLElement): (string | undefined)[] {
  return [...container.querySelectorAll<HTMLElement>(".ui-copy-glyph-face")].map(
    (face) => face.dataset.shown,
  );
}

test("a copy crosses the copy glyph to its answer in one button, whether it landed or was refused", async () => {
  const copy = vi.fn<() => Promise<void>>().mockResolvedValueOnce(undefined);
  copy.mockRejectedValueOnce(new Error("refused"));
  const container = drawn(copy);
  const glyph = container.querySelector<HTMLElement>(".ui-copy-glyph");
  const resting = container.querySelector(".ui-copy-glyph-face");
  expect(faces(container)).toEqual(["true"]);

  await act(async () => container.querySelector("button")?.click());
  expect(glyph?.dataset.state).toBe("copied");
  expect(faces(container)).toEqual(["false", "true"]);

  await act(async () => container.querySelector("button")?.click());
  expect(glyph?.dataset.state).toBe("failed");
  expect(faces(container)).toEqual(["false", "true"]);
  expect(container.querySelector(".ui-copy-glyph-face")).toBe(resting);
});
