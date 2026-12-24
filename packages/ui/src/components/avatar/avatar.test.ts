// @vitest-environment jsdom

import { act, type ComponentProps, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { AVATAR_SIZE, AVATAR_STATUS, Avatar, AvatarGroup } from "./avatar.js";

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

  const draw = (next: Partial<ComponentProps<typeof Avatar>>) =>
    act(() =>
      root.render(createElement(Avatar, { name: "Ada Lovelace", src: "/ada.png", ...next })),
    );

  draw(props);
  const img = container.querySelector("img");

  if (img === null) throw new Error("The avatar drew no picture");

  return { container, img, draw };
}

test("a picture shows once it has loaded, and a new one starts over", () => {
  const { container, img, draw } = drawAvatar();
  const disc = container.querySelector<HTMLElement>("[data-slot=avatar]");
  expect(disc?.dataset).not.toHaveProperty("ready");
  expect(container.textContent).toBe("AL");

  act(() => img.dispatchEvent(new Event("load")));
  expect(disc?.dataset).toHaveProperty("ready");

  draw({ src: "/ada-2.png" });
  expect(disc?.dataset).not.toHaveProperty("ready");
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

test("a picture the browser already holds is drawn at once", () => {
  vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
  vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(40);
  const { container } = drawAvatar();

  expect(container.querySelector<HTMLElement>("[data-slot=avatar]")?.dataset).toHaveProperty(
    "ready",
  );
});

test("a group counts everyone past its limit, those it was not handed included", () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(
      createElement(
        AvatarGroup,
        { max: 2, total: 9 },
        ["Ada", "Grace", "Hedy"].map((name) => createElement(Avatar, { key: name, name })),
      ),
    ),
  );

  expect(container.textContent).toBe("AG+7");
});
