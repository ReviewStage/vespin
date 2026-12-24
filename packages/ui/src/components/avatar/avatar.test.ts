// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { Avatar } from "./avatar.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function drawAvatar() {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(createElement(Avatar, { name: "Ada Lovelace", src: "/ada.png" })));
  const img = container.querySelector("img");

  if (img === null) throw new Error("The avatar drew no picture");

  return { container, img };
}

test("a picture fades in over the letter, which leaves once the fade ends", () => {
  const { container, img } = drawAvatar();
  expect(img.dataset).toMatchObject({ loaded: "false" });
  expect(container.textContent).toBe("A");

  act(() => img.dispatchEvent(new Event("load")));
  expect(img.dataset).toMatchObject({ loaded: "true", arriving: "" });
  expect(container.textContent).toBe("A");

  act(() => img.dispatchEvent(new Event("webkitAnimationEnd", { bubbles: true })));
  expect(img.dataset).not.toHaveProperty("arriving");
  expect(container.textContent).toBe("");
});

test("a picture the browser already holds is drawn at once, with no letter and no fade", () => {
  vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
  vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(40);
  const { container, img } = drawAvatar();
  act(() => img.dispatchEvent(new Event("load")));

  expect(img.dataset).toMatchObject({ loaded: "true" });
  expect(img.dataset).not.toHaveProperty("arriving");
  expect(container.textContent).toBe("");
});
