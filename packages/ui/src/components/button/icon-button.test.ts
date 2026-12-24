// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { IconButton } from "./button.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function drawn(element: ReturnType<typeof createElement>): HTMLButtonElement {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(element));
  const button = host.querySelector("button");

  if (button === null) throw new Error("no button was drawn");

  return button;
}

test("a busy icon button says what it is doing and takes no press", () => {
  const onClick = vi.fn();

  const button = drawn(
    createElement(IconButton, {
      icon: "+",
      label: "Pin",
      busy: true,
      busyLabel: "Pinning",
      onClick,
    }),
  );

  act(() => button.click());

  expect(button.getAttribute("aria-label")).toBe("Pinning");
  expect(button.getAttribute("aria-busy")).toBe("true");
  expect(onClick).not.toHaveBeenCalled();
});

test("a disabled icon button that keeps focus tells why instead of pressing", () => {
  const onClick = vi.fn();
  const onRefused = vi.fn();

  const button = drawn(
    createElement(IconButton, {
      icon: "+",
      label: "Pin",
      disabled: true,
      focusableWhenDisabled: true,
      onClick,
      onRefused,
    }),
  );

  button.focus();
  act(() => button.click());

  expect(document.activeElement).toBe(button);
  expect(onRefused).toHaveBeenCalledOnce();
  expect(onClick).not.toHaveBeenCalled();
});
