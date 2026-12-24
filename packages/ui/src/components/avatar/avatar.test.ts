// @vitest-environment jsdom

import { act, type ComponentProps, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { AVATAR_SIZE, AVATAR_STATUS, Avatar } from "./avatar.js";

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

function drawAvatar(props: Partial<ComponentProps<typeof Avatar>> = {}) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(createElement(Avatar, { name: "Ada Lovelace", src: "/ada.png", ...props })),
  );
  const img = container.querySelector("img");

  if (img === null) throw new Error("The avatar drew no picture");

  return { container, img };
}

test("a picture fades in as the initials and their tint leave", () => {
  const { container, img } = drawAvatar();
  const disc = container.querySelector<HTMLElement>("[data-slot=avatar]");
  expect(img.dataset).toMatchObject({ loaded: "false" });
  expect(container.textContent).toBe("AL");
  expect(disc?.dataset).toHaveProperty("hue");

  act(() => img.dispatchEvent(new Event("load")));
  expect(img.dataset).toMatchObject({ loaded: "true" });
  expect(container.textContent).toBe("");
  expect(disc?.dataset).not.toHaveProperty("hue");
});

test("a picture that fails leaves the initials", () => {
  const { container, img } = drawAvatar();
  act(() => img.dispatchEvent(new Event("error")));

  expect(container.querySelector("img")).toBeNull();
  expect(container.textContent).toBe("AL");
});

test("a disc the size of a line of text holds one letter", () => {
  const { container } = drawAvatar({ size: AVATAR_SIZE.INLINE });

  expect(container.textContent).toBe("A");
});

test("a status is read out after the name", () => {
  const { container } = drawAvatar({ status: AVATAR_STATUS.AWAY });

  expect(container.querySelector("[role=img]")?.getAttribute("aria-label")).toBe(
    "Ada Lovelace, away",
  );
});

test("a picture the browser already holds is drawn at once, with no initials", () => {
  vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
  vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(40);
  const { container, img } = drawAvatar();

  expect(img.dataset).toMatchObject({ loaded: "true" });
  expect(container.textContent).toBe("");
});
